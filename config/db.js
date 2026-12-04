const hosted = process.env.RENDER === "true" || process.env.VERCEL === "1";
if (!hosted) {
  require("dotenv").config({
    path: require("node:path").join(__dirname, "../.env"),
    quiet: true,
  });
}

const { isIPv4 } = require("node:net");
const mysql = require("mysql2");
const { boundPoolAcquisition, ipv4DatabaseStream } = require("../src/operations/databaseReliability");
const { diagnostic, failureCode } = require("../src/operations/requestDiagnostics");
const { databaseTlsOptions, isDnsHostname, sanitizedDatabaseTlsError } = require("../src/operations/databaseTls");

// Two connections per process leave room for an overlapping Render deploy
// and one diagnostic connection on a five-connection database.
const POOL_CONNECTION_LIMIT = 2;

const DEAD_CONNECTION_CODES = new Set([
  "ECONNRESET",
  "PROTOCOL_CONNECTION_LOST",
  "EPIPE",
]);

function isSelectQuery(firstArg) {
  const sql =
    typeof firstArg === "string"
      ? firstArg
      : firstArg?.sql;

  return typeof sql === "string" &&
    /^\s*select\b/i.test(sql);
}

function invalidDatabaseConfig(field, message) {
  const error = Object.assign(new Error(message), { code: "DB_CONFIG" });
  diagnostic("db_configuration_failed", error, undefined, { field });
  return error;
}

function createPool() {
  const env = process.env;
  const host = env.DB_HOST ?? (hosted || env.NODE_ENV === "production" ? "" : "localhost");
  const port = env.DB_PORT || (hosted ? "" : "3306");
  const databasePort = Number(port);
  const ipv4 = isIPv4(host);

  if (!ipv4 && !isDnsHostname(host)) {
    throw invalidDatabaseConfig("DB_HOST", "DB_HOST must be a hostname or IPv4 address.");
  }
  if (hosted && (/(^|\.)localhost$/i.test(host) || (ipv4 && (host.startsWith("127.") || host === "0.0.0.0")))) {
    throw invalidDatabaseConfig("DB_HOST", "DB_HOST must point to the remote database in hosted environments.");
  }
  if (!/^\d+$/.test(port) || databasePort < 1 || databasePort > 65535) {
    throw invalidDatabaseConfig("DB_PORT", "DB_PORT must be a valid TCP port.");
  }
  if (hosted) {
    for (const field of ["DB_NAME", "DB_USER", "DB_PASSWORD"]) {
      if (!env[field]) throw invalidDatabaseConfig(field, `${field} must be set in the hosted environment.`);
    }
  }

  let ssl;
  try {
    ssl = databaseTlsOptions({ ...env, DB_HOST: host });
  } catch (error) {
    diagnostic("db_tls_configuration_failed", error);
    throw error;
  }
  const target = { host, port: databasePort, tlsMode: ssl ? "verify-full" : "disabled" };
  console.log(JSON.stringify({ event: "db_connection_target", ...target }));

  if (!ssl) {
    console.warn(JSON.stringify({
      event: "db_tls_disabled",
      message: "MySQL traffic is unencrypted. Use this mode only with synthetic demonstration data.",
    }));
  }

  let reportTcp = (result, error) => {
    console.log(JSON.stringify({
      event: "db_tcp_probe", ...target, result, code: error ? failureCode(error) : undefined,
    }));
  };
  const rawPool = mysql.createPool({
    host,
    port: databasePort,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ...(ssl ? { ssl } : {}),
    stream: options => {
      const report = reportTcp;
      reportTcp = undefined;
      return ipv4DatabaseStream(options, undefined, report);
    },

    timezone: "+08:00",
    dateStrings: true,
    charset: "utf8mb4",

    waitForConnections: true,
    connectionLimit: POOL_CONNECTION_LIMIT,
    maxIdle: 1,
    idleTimeout: 10000,
    queueLimit: 0,

    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    connectTimeout: 30000,
  });

  if (process.env.VERCEL === '1') {
    require('@vercel/functions').attachDatabasePool(rawPool);
  }

  rawPool.on("connection", (conn) => {
    console.log("MySQL pool: new connection opened.");

    conn.query("SET time_zone = '+08:00'", (err) => {
      if (err) {
        diagnostic("db_timezone_failed", err);
      }
    });
  });

  const acquire = rawPool.getConnection.bind(rawPool);
  rawPool.getConnection = callback => acquire((error, connection) => {
    const safeError = sanitizedDatabaseTlsError(error);
    if (error) {
      diagnostic(safeError ? "db_tls_failed" : "db_connection_failed", safeError || error, undefined, target);
    }
    callback(safeError || error, connection);
  });
  boundPoolAcquisition(rawPool);
  const pool = rawPool.promise();

  // Dashboard reads use execute(); recover disconnected SELECTs on both APIs.
  // Retry once only, and never replay writes.
  for (const method of ["query", "execute"]) {
    const rawMethod = pool[method].bind(pool);
    pool[method] = async (...args) => {
      try {
        return await rawMethod(...args);
      } catch (err) {
        if (!DEAD_CONNECTION_CODES.has(err.code) || !isSelectQuery(args[0])) {
          throw err;
        }
        console.warn(`MySQL ${err.code}: retrying SELECT once...`);
        return rawMethod(...args);
      }
    };
  }
  return pool;
}

if (!global.__mysqlPool) {
  global.__mysqlPool = createPool();
}

const connection = global.__mysqlPool;

let isClosing = false;

async function closePool(signal) {
  if (isClosing) return;
  isClosing = true;

  console.log(`Received ${signal}, closing MySQL pool...`);

  try {
    await Promise.race([
      connection.end(),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);

    console.log("MySQL pool closed.");
  } catch (err) {
    diagnostic("db_shutdown_failed", err);
  }

  delete global.__mysqlPool;

  if (signal === "SIGUSR2") {
    process.kill(process.pid, "SIGUSR2");
  } else {
    process.exit(0);
  }
}

if (!global.__mysqlShutdownHooksAttached) {
  global.__mysqlShutdownHooksAttached = true;

  process.on("SIGINT", () => closePool("SIGINT"));
  process.on("SIGTERM", () => closePool("SIGTERM"));
  process.on("SIGUSR2", () => closePool("SIGUSR2"));
}

module.exports = connection;
