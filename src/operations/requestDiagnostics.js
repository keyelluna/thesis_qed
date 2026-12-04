const { AsyncLocalStorage } = require('node:async_hooks');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { isDatabaseTlsErrorCode } = require('./databaseTls');
const context = new AsyncLocalStorage();
const knownCodes = new Set(['DB_ACQUIRE_TIMEOUT','DB_HEALTH_TIMEOUT','DB_TLS_CONFIG','ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE','PROTOCOL_CONNECTION_LOST','ER_CON_COUNT_ERROR','POOL_CLOSED']);
const databaseLogCodes = new Set(['DB_CONFIG', 'DB_TCP_CLOSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE', 'ER_TABLEACCESS_DENIED_ERROR', 'ER_BAD_FIELD_ERROR']);
function isUnavailable(code) { return knownCodes.has(code) || isDatabaseTlsErrorCode(code); }
function failureCode(error) {
  const code = error?.code;
  return isUnavailable(code) || databaseLogCodes.has(code) ? code : 'INTERNAL_ERROR';
}
function diagnostic(event, error, log = console.warn, details) {
  log(JSON.stringify({ ...details, event, requestId: context.getStore()?.requestId, code: failureCode(error) }));
}
function requestDiagnostics({ log = console.log, id = randomUUID, now = () => performance.now() } = {}) {
  return (req, res, next) => {
    const requestId = id();
    const started = now();
    res.setHeader('X-Request-ID', requestId);
    context.run({ requestId }, () => {
      let recorded = false;
      const record = () => {
        if (recorded) return;
        recorded = true;
        log(JSON.stringify({ event: 'http_request', requestId,
          method: ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method) ? req.method : 'OTHER',
          route: typeof req.route?.path === 'string' ? req.route.path : 'unmatched',
          status: res.statusCode, durationMs: Math.max(0, Math.round(now() - started)), completed: res.writableFinished === true }));
      };
      res.once('finish', record);
      res.once('close', record);
      next();
    });
  };
}
function notFound(req, res) { res.status(404).json({ success: false, message: 'No matching route.' }); }
function operationalError(error, req, res, next) {
  diagnostic('http_error', error);
  if (res.headersSent) { res.destroy(); return; }
  const unavailable = isUnavailable(error?.code);
  const status = unavailable ? 503 : Number.isInteger(error?.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
  const messages = {400:'Invalid request.',401:'Authentication required.',403:'Access denied.',404:'Not found.',413:'Request is too large.',429:'Too many requests.'};
  res.status(status).json({ success: false, code: unavailable ? 'SERVICE_UNAVAILABLE' : status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_REJECTED',
    message: unavailable ? 'Service temporarily unavailable. Please retry.' : messages[status] || (status >= 500 ? 'Internal server error.' : 'Request rejected.') });
}
module.exports = { requestDiagnostics, operationalError, notFound, diagnostic, failureCode };
