const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const tls = require('node:tls');
const { databaseTlsOptions, sanitizedDatabaseTlsError } = require('../src/operations/databaseTls');
const { diagnostic, operationalError } = require('../src/operations/requestDiagnostics');
const production = { NODE_ENV: 'production', DB_HOST: 'database.example.invalid' };
const renderDemo = {
  ...production, RENDER: 'true', DB_TLS_MODE: 'disabled', DB_PORT: '3306',
  DB_NAME: 'synthetic_db', DB_USER: 'synthetic_user', DB_PASSWORD: 'synthetic_password',
};
test('local development defaults to verified TLS', () => {
  const env = { NODE_ENV: 'development', DB_HOST: 'localhost' };
  assert.equal(databaseTlsOptions(env).verifyIdentity, true);
});
test('unset environment uses verified TLS with the driver default hostname', () => assert.equal(databaseTlsOptions({}).verifyIdentity, true));
test('explicit disabled mode works for local and hosted targets and ignores CA files', () => {
  for (const env of [renderDemo, { ...renderDemo, RENDER: undefined, VERCEL: '1' },
    { DB_HOST: '127.0.0.1', DB_TLS_MODE: 'disabled' }]) {
    assert.equal(databaseTlsOptions({ ...env, DB_TLS_CA_FILE: 'unused' }, () => assert.fail('CA read in disabled mode')), undefined);
  }
});
test('a remote database in development defaults to verified TLS', () => assert.equal(databaseTlsOptions({ DB_HOST: production.DB_HOST }).verifyIdentity, true));
for (const env of [production, { ...production, DB_TLS_MODE: 'verify-full' }, { ...production, NODE_ENV: 'development', RENDER: 'true' }]) {
  test('production/Render uses chain and hostname verification by default: '+JSON.stringify(env), () => assert.deepEqual(databaseTlsOptions(env), { rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2' }));
}
test('local development can explicitly verify TLS', () => assert.equal(databaseTlsOptions({ DB_HOST: 'localhost', DB_TLS_MODE: 'verify-full' }).verifyIdentity, true));
for (const mode of ['required','false','true','verify-ca','typo']) test('unknown/weaker TLS mode fails closed: '+mode, () => assert.throws(() => databaseTlsOptions({ ...production, DB_TLS_MODE: mode }), { code: 'DB_TLS_CONFIG' }));
for (const host of [undefined,'127.0.0.1','::1',' database.example.invalid','bad..example.invalid','https://database.example.invalid']) test('TLS requires a valid DNS hostname: '+String(host), () => assert.throws(() => databaseTlsOptions({ ...production, DB_HOST: host }), { code: 'DB_TLS_CONFIG' }));
test('trusted CA file supports runtime-supplied public CA without private material', () => {
  let requested;
  const options = databaseTlsOptions({ ...production, DB_TLS_CA_FILE: 'runtime-ca-file' }, file => { requested=file;return tls.rootCertificates[0]; });
  assert.equal(requested,'runtime-ca-file');assert.equal(options.ca,tls.rootCertificates[0]);assert.equal(options.rejectUnauthorized,true);assert.equal(options.verifyIdentity,true);
});
test('unreadable CA yields sanitized configuration failure', () => {
  assert.throws(() => databaseTlsOptions({ ...production, DB_TLS_CA_FILE: 'private-location' }, () => { throw Error('password and private-location'); }), e => e.code==='DB_TLS_CONFIG'&&!/private-location|password/.test(e.message));
});
for (const contents of ['not a certificate','-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----','-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----']) test('invalid/private CA material fails closed: '+contents.slice(0,20), () => assert.throws(() => databaseTlsOptions({ ...production, DB_TLS_CA_FILE:'runtime-ca-file' }, () => contents), {code:'DB_TLS_CONFIG'}));
test('installed mysql2 retains explicitly enabled chain and hostname verification', () => {
  const Config=require('../node_modules/mysql2/lib/connection_config');const c=new Config({host:production.DB_HOST,ssl:databaseTlsOptions(production)});assert.equal(c.ssl.rejectUnauthorized,true);assert.equal(c.ssl.verifyIdentity,true);assert.equal(c.ssl.minVersion,'TLSv1.2');
});
test('hostname verification accepts the intended DNS SAN', () => assert.equal(tls.checkServerIdentity('database.example.invalid',{subjectaltname:'DNS:database.example.invalid'}),undefined));
test('hostname verification rejects another DNS SAN', () => assert.equal(tls.checkServerIdentity('database.example.invalid',{subjectaltname:'DNS:other.example.invalid'}).code,'ERR_TLS_CERT_ALTNAME_INVALID'));
for (const code of ['HANDSHAKE_SSL_ERROR','HANDSHAKE_NO_SSL_SUPPORT','ERR_TLS_CERT_ALTNAME_INVALID','CERT_HAS_EXPIRED','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY']) test('TLS diagnostic is safe and recognizable: '+code, () => {
  const original=Object.assign(Error('password secret certificate details'),{code,sql:'private SQL'}),safe=sanitizedDatabaseTlsError(original);assert.equal(safe.code,code);assert.equal(safe.fatal,true);assert.equal(safe.sql,undefined);const logs=[];diagnostic('db_tls_failed',safe,s=>logs.push(s));assert.ok(logs[0].includes(code));assert.ok(!JSON.stringify(safe).includes('secret'));assert.ok(!safe.message.includes('password'));
  const response={status(n){this.statusCode=n;return this;},json(body){this.body=body;}};const warn=console.warn;console.warn=()=>{};try{operationalError(safe,{},response,()=>assert.fail());}finally{console.warn=warn;}assert.equal(response.statusCode,503);assert.equal(response.body.code,'SERVICE_UNAVAILABLE');
});
test('non-TLS errors are left for existing transaction/recovery handling', () => assert.equal(sanitizedDatabaseTlsError(Object.assign(Error('fixture'),{code:'ECONNRESET'})),null));
for (const [message, reason, expected] of [
  ['unable to get local issuer certificate', undefined, 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'],
  ['self-signed certificate in certificate chain', undefined, 'SELF_SIGNED_CERT_IN_CHAIN'],
  ['unable to verify the first certificate; if the root CA is installed locally, try running Node.js with --use-system-ca', undefined, 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'],
  ["Hostname/IP does not match certificate's altnames: private host", undefined, 'ERR_TLS_CERT_ALTNAME_INVALID'],
  ['secret protocol diagnostic', 'tlsv1 alert protocol version', 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION'],
  ['unknown secret message', 'unknown secret reason', 'HANDSHAKE_SSL_ERROR'],
]) {
  test('wrapped TLS failures report only the safe code ' + expected, () => {
    const error = Object.assign(new Error(message), { code: 'HANDSHAKE_SSL_ERROR', reason, cert: {} });
    const safe = sanitizedDatabaseTlsError(error);
    const logs = [];
    diagnostic('db_tls_failed', safe, line => logs.push(JSON.parse(line)));
    assert.deepEqual(logs, [{ event: 'db_tls_failed', code: expected }]);
    assert.deepEqual(Object.keys(safe), ['code', 'fatal']);
    assert.doesNotMatch(safe.message, /secret|private/);
  });
}

function actualPool(env, failure, localEnv = {}) {
  let options, calls = 0, dotenvLoads = 0;
  const logs = [];
  const raw = {
    on() {},
    getConnection(callback) { calls++; callback(failure, { release() {} }); },
    promise() {
      return {
        query: () => new Promise((resolve, reject) => raw.getConnection(error => error ? reject(error) : resolve([[]]))),
        execute: () => Promise.resolve([[]]),
      };
    },
  };
  const processEnv = { ...env };
  const context = {
    __dirname: path.join(__dirname, '../config'), module: { exports: {} }, global: {},
    process: { env: processEnv, on() {} },
    console: { log: line => logs.push(line), warn: line => logs.push(line) },
    require(id) {
      if (id === 'dotenv') return { config() {
        dotenvLoads++;
        for (const [key, value] of Object.entries(localEnv)) processEnv[key] ??= value;
      } };
      if (id === 'mysql2') return { createPool(value) { options = value; return raw; } };
      if (id === '../src/operations/requestDiagnostics') {
        const real = require(id);
        return { ...real, diagnostic: (event, error, _log, details) => real.diagnostic(event, error, line => logs.push(line), details) };
      }
      return require(id);
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../config/db.js'),'utf8'),context);
  return { options, db: context.module.exports, logs, dotenvLoads, calls: () => calls };
}
test('actual pool initialization uses verified TLS and bounds connections in production', () => {const f=actualPool(production);assert.equal(f.options.ssl.rejectUnauthorized,true);assert.equal(f.options.ssl.verifyIdentity,true);assert.equal(f.options.connectTimeout,30000);assert.equal(f.options.connectionLimit,2);assert.equal(typeof f.options.stream,'function');assert.equal(f.options.host,production.DB_HOST);});
test('actual pool initialization also enables TLS in development', () => assert.equal(actualPool({NODE_ENV:'development'}).options.ssl.verifyIdentity,true));
test('a Render pool uses its runtime target, omits SSL in demo mode, and retains its connection cap', () => {
  const { options, logs, dotenvLoads } = actualPool({ ...renderDemo, DB_PORT: '3307' }, undefined, { DB_HOST: 'localhost', DB_PORT: '3306' });
  assert.equal(dotenvLoads, 0);
  assert.equal(Object.hasOwn(options, 'ssl'), false);
  assert.equal(options.host, production.DB_HOST);
  assert.equal(options.port, 3307);
  assert.equal(options.connectionLimit, 2);
  assert.deepEqual(logs.map(line => JSON.parse(line).event), ['db_connection_target', 'db_tls_disabled']);
  assert.ok(logs.every(line => !/synthetic_(?:user|password|db)/.test(line)));
});
test('Render fails before opening a pool when the target is missing or a loopback fixture', () => {
  for (const override of [
    { DB_HOST: undefined }, { DB_HOST: 'localhost' }, { DB_HOST: '127.0.0.1' },
    { DB_HOST: 'mysql://user:password@example.invalid' }, { DB_PORT: undefined },
    { DB_PORT: '10000x' }, { DB_PASSWORD: undefined },
  ]) {
    assert.throws(() => actualPool({ ...renderDemo, ...override }, undefined, { DB_HOST: 'localhost', DB_PORT: '3307' }), { code: 'DB_CONFIG' });
  }
});
test('local dotenv settings load before pool creation and preserve runtime overrides', () => {
  const { options, dotenvLoads } = actualPool({ DB_HOST: production.DB_HOST }, undefined, { DB_HOST: 'localhost', DB_PORT: '3307' });
  assert.equal(dotenvLoads, 1);
  assert.equal(options.host, production.DB_HOST);
  assert.equal(options.port, 3307);
});
test('pool connection failures log an allowlisted code with the effective target', async () => {
  const error = Object.assign(new Error('sensitive connection details'), { code: 'ECONNREFUSED' });
  const { db, logs } = actualPool(renderDemo, error);
  await assert.rejects(db.query('SELECT 1'), { code: 'ECONNREFUSED' });
  assert.deepEqual(JSON.parse(logs.at(-1)), {
    event: 'db_connection_failed', host: production.DB_HOST, port: 3306, tlsMode: 'disabled', code: 'ECONNREFUSED',
  });
});
test('actual pool sanitizes TLS acquisition errors and never retries the SELECT', async () => {const f=actualPool(production,Object.assign(Error('private certificate and credentials'),{code:'HANDSHAKE_SSL_ERROR'}));await assert.rejects(f.db.query('SELECT 1'),e=>e.code==='HANDSHAKE_SSL_ERROR'&&!e.message.includes('private'));assert.equal(f.calls(),1);assert.ok(f.logs.some(s=>s.includes('db_tls_failed')));assert.ok(f.logs.every(s=>!s.includes('credentials')));});
