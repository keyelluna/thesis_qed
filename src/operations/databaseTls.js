const fs = require('node:fs');
const net = require('node:net');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');

// mysql2 replaces the Node/OpenSSL error code during the MySQL TLS upgrade.
// Match known failure text here, before the pool turns it into a public-safe error.
const certificateErrors = new Map([
  ['certificate has expired', 'CERT_HAS_EXPIRED'],
  ['certificate is not yet valid', 'CERT_NOT_YET_VALID'],
  ['self-signed certificate', 'DEPTH_ZERO_SELF_SIGNED_CERT'],
  ['self-signed certificate in certificate chain', 'SELF_SIGNED_CERT_IN_CHAIN'],
  ['unable to verify the first certificate', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'],
  ['unable to get local issuer certificate', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'],
  ['unable to get issuer certificate', 'UNABLE_TO_GET_ISSUER_CERT'],
]);
const protocolErrors = new Map([
  ['unsupported protocol', 'ERR_SSL_UNSUPPORTED_PROTOCOL'],
  ['wrong version number', 'ERR_SSL_WRONG_VERSION_NUMBER'],
  ['tlsv1 alert protocol version', 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION'],
  ['sslv3 alert handshake failure', 'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE'],
  ['unexpected eof while reading', 'ERR_SSL_UNEXPECTED_EOF_WHILE_READING'],
]);
// Node 24 appends this hint to some certificate-chain errors.
const systemCaHint = '; if the root CA is installed locally, try running Node.js with --use-system-ca';
const tlsCodes = new Set([
  'HANDSHAKE_SSL_ERROR',
  'HANDSHAKE_NO_SSL_SUPPORT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  ...certificateErrors.values(),
  ...protocolErrors.values(),
]);

function isDatabaseTlsErrorCode(code) {
  return tlsCodes.has(code);
}

function configurationError() {
  return Object.assign(new Error('Database TLS configuration is invalid. Check DB_HOST, DB_TLS_MODE and DB_TLS_CA_FILE.'), { code: 'DB_TLS_CONFIG' });
}

function databaseTlsOptions(env = process.env, readFile = fs.readFileSync) {
  const host = env.DB_HOST;
  const loopback = !host || /^localhost$/i.test(host) || host === '::1'
    || (net.isIP(host) === 4 && host.startsWith('127.'));
  const required = !loopback || env.NODE_ENV === 'production' || env.RENDER === 'true' || env.VERCEL === '1';
  const mode = env.DB_TLS_MODE || (required || env.DB_TLS_CA_FILE ? 'verify-full' : 'disabled');
  if (!['verify-full', 'disabled'].includes(mode) || (required && mode !== 'verify-full')) throw configurationError();
  if (mode === 'disabled') return undefined;
  // mysql2's identity check is explicit; require a DNS hostname, not an IP alias.
  if (typeof host !== 'string' || host.length > 253 || net.isIP(host) || !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) throw configurationError();
  const options = { rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2' };
  if (env.DB_TLS_CA_FILE) {
    try {
      const ca = readFile(env.DB_TLS_CA_FILE, 'utf8');
      if (/PRIVATE KEY/.test(ca)) throw configurationError();
      const certificates = String(ca).match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
      if (!certificates?.length || certificates.some(pem => !new X509Certificate(pem).ca)) throw configurationError();
      tls.createSecureContext({ ca, minVersion: options.minVersion });
      options.ca = ca;
    } catch { throw configurationError(); }
  }
  return options;
}

function sanitizedDatabaseTlsError(error) {
  if (!isDatabaseTlsErrorCode(error?.code)) return null;
  let code = error.code;
  if (code === 'HANDSHAKE_SSL_ERROR') {
    const certificateMessage = error.message?.endsWith(systemCaHint)
      ? error.message.slice(0, -systemCaHint.length)
      : error.message;
    code = certificateErrors.get(certificateMessage) || protocolErrors.get(error.reason) || code;
    if (error.message?.startsWith("Hostname/IP does not match certificate's altnames:")) {
      code = 'ERR_TLS_CERT_ALTNAME_INVALID';
    }
  }
  return Object.assign(new Error('Database TLS handshake failed.'), { code, fatal: true });
}

module.exports = { databaseTlsOptions, isDatabaseTlsErrorCode, sanitizedDatabaseTlsError };
