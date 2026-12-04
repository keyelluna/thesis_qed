
const { failureCode } = require("../src/operations/requestDiagnostics");

const startupTables = ["system_audit_logs", "student_transfer_ins", "student_dropout_events"];

async function testPool() {
  let pool;
  let connection;
  let stage = "pool_initialization";
  try {
    pool = require("../config/db");
    stage = "pool_acquisition";
    connection = await pool.getConnection();

    stage = "select_1";
    const [[row]] = await connection.query("SELECT 1 AS ok");
    if (row?.ok !== 1) throw new Error("Unexpected SELECT 1 result");

    stage = "session_tls";
    const [[cipher]] = await connection.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    const [[version]] = await connection.query("SHOW SESSION STATUS LIKE 'Ssl_version'");
    // Check the client socket as well so a proxied session status is distinguishable.
    const socket = connection.connection.stream;
    const verifiedTls = socket.encrypted === true && socket.authorized === true;
    if (verifiedTls !== Boolean(connection.config.ssl)) throw new Error("Unexpected client TLS state");
    console.log(JSON.stringify({
      event: "db_session_checked",
      select1: true,
      verifiedTls,
      clientTlsVersion: verifiedTls ? socket.getProtocol() : undefined,
      sessionCipher: /^[A-Z0-9_-]+$/i.test(cipher?.Value || "") ? cipher.Value : undefined,
      sessionTlsVersion: /^TLSv1\.[0-9]$/.test(version?.Value || "") ? version.Value : undefined,
    }));

    stage = "startup_tables";
    for (const table of startupTables) {
      await connection.query("SELECT 1 FROM ?? LIMIT 0", [table]);
    }
    stage = "authentication_table";
    await connection.execute("SELECT user_name FROM qed_authentication WHERE user_name = ? LIMIT 0", [""]);
    console.log(JSON.stringify({ event: "db_tables_readable", startupTables: true, authenticationTable: true }));
  } catch (error) {
    console.error(JSON.stringify({ event: "db_check_failed", stage, code: failureCode(error) }));
    process.exitCode = 1;
  } finally {
    connection?.release();
    await pool?.end();
  }
}

void testPool().catch(() => {
  console.error(JSON.stringify({ event: "db_check_failed", stage: "pool_shutdown" }));
  process.exitCode = 1;
});
