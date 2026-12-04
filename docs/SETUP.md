# Local Setup

[Back to README](../README.md) · [Database design](DATABASE.md)

Use Node.js 24.x, npm, and a local or disposable MySQL database initialized with the QED application schema. The vendored SheetJS archive is included in the lockfile-based installation.

```bash
npm ci
```

## Environment

Copy [`.env.example`](../.env.example) to a private `.env` in the backend root and replace the placeholders locally. Shell and hosting environment variables take precedence over `.env`. Development mode admits the configured localhost frontend origin.

```dotenv
NODE_ENV=development
PORT=7400
DB_HOST=localhost
DB_PORT=3306
DB_NAME=qed_local
DB_USER=REPLACE_WITH_LOCAL_DB_USER
DB_PASSWORD=REPLACE_WITH_LOCAL_DB_PASSWORD
JWT_SECRET=REPLACE_WITH_RANDOM_LOCAL_SECRET
```

| Configuration | Variable names |
| --- | --- |
| Email | `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` |
| Workbook storage | `TEMPLATE_STORAGE_ENDPOINT`, `TEMPLATE_STORAGE_BUCKET`, `TEMPLATE_STORAGE_REGION`, `TEMPLATE_STORAGE_ACCESS_KEY_ID`, `TEMPLATE_STORAGE_SECRET_ACCESS_KEY` |
| Learning providers | `GROQ_API_KEY`, `GROQ_API_KEY_QUIZ`, `GROQ_FALLBACK_MODELS`, `YOUTUBE_API_KEY` |

Feature configuration is needed when using the corresponding external service. See the [template storage example](../.env.storage.example) and [deployment guide](vercel-deployment.md) for additional context.

## Clever Cloud MySQL on Render

Open the Clever Cloud MySQL add-on and copy its connection settings into the Render web service’s **Environment** tab. Use the hostname from the standard add-on settings. A direct endpoint uses a separate hostname and port that can change on migration. Use a direct endpoint only if Clever Cloud confirms that its certificate covers that hostname. [Clever Cloud MySQL documentation](https://www.clever.cloud/developers/doc/deploy/databases/mysql)

| Render variable | Value |
| --- | --- |
| `DB_HOST` | Clever Cloud’s `MYSQL_ADDON_HOST`. Use the DNS hostname alone. |
| `DB_PORT` | `MYSQL_ADDON_PORT`, as listed for the same endpoint. Set this explicitly even when it is `3306`. |
| `DB_NAME` | `MYSQL_ADDON_DB` |
| `DB_USER` | `MYSQL_ADDON_USER` |
| `DB_PASSWORD` | `MYSQL_ADDON_PASSWORD` |
| `DB_TLS_MODE` | Leave unset or set `verify-full` for certificate-chain and hostname verification. Set `disabled` for a temporary synthetic-data demonstration. |
| `DB_TLS_CA_FILE` | In verified mode, leave unset to use Node's default trust store. Set it only for a trusted private CA. The application ignores this setting in disabled mode. |

The backend reads the `DB_*` variables on Render. Replace any Layerbase or Hostinger values, including old CA files and old provider entries in `NODE_EXTRA_CA_CERTS`. Remove any TLS verification bypass settings. Keep the existing `JWT_SECRET` and other application settings. Render provides `NODE_ENV=production` and `PORT` for native Node web services. [Clever Cloud variable reference](https://www.clever.cloud/developers/doc/reference/reference-environment-variables/#mysql) · [Render environment variables and secret files](https://render.com/docs/configure-environment-variables) · [Render runtime variables](https://render.com/docs/environment-variables)

Set the five database variables on the Render web service. The hosted pool reads the process environment and requires an explicit remote host and port. It skips local dotenv files and rejects loopback targets. The HTTP `PORT` remains separate from the MySQL `DB_PORT`.

The application pool defaults to TLS 1.2 or newer with certificate-chain and DNS hostname verification. For a local server using verified TLS, use a certificate valid for its local DNS name and supply the local CA when needed. [mysql2 SSL options](https://sidorares.github.io/node-mysql2/docs/documentation/ssl)

For a synthetic-data demonstration on Render, set `DB_TLS_MODE=disabled`. The pool uses unencrypted MySQL and logs `db_tls_disabled` at startup. Keep real user and student data on a verified TLS connection. To restore verification, remove `DB_TLS_MODE` or set it to `verify-full`, use an endpoint whose certificate covers `DB_HOST`, and redeploy.

The pool caps connections at two per backend process. With a five-connection add-on limit, a single active Render instance and one overlapping replacement can use four connections. Count shells, diagnostics, other clients, and all replicas toward the same limit.

An explicit `DB_TLS_CA_FILE` replaces Node's default trust store for this MySQL connection. A CA file carried over from a previous provider can therefore cause a trust failure even when Node would normally trust the new endpoint. In Render Shell, test with Node's default trust store for one process by running `DB_TLS_CA_FILE= node scripts/test-qed-pool.js`. This keeps both TLS checks active. If the test reports `verifiedTls: true`, remove the stale `DB_TLS_CA_FILE` from the service's environment. [Node TLS options](https://nodejs.org/docs/latest-v24.x/api/tls.html)

If default trust still yields `SELF_SIGNED_CERT_IN_CHAIN`, ask Clever Cloud Support whether the add-on offers a MySQL hostname and port with a publicly trusted certificate. MySQL's autogenerated server certificates typically omit the endpoint hostname. This requires a corrected server certificate or a verified alternative endpoint even when the CA is available. For an endpoint whose certificate covers its DNS name and uses a private CA, obtain the CA bundle through Clever Cloud Support or the add-on console, upload it as the Render secret file `mysql-ca.pem`, and set `DB_TLS_CA_FILE=/etc/secrets/mysql-ca.pem`. [MySQL server identity verification](https://dev.mysql.com/doc/refman/8.0/en/connection-options.html) · [Clever Cloud MySQL documentation](https://www.clever.cloud/developers/doc/deploy/databases/mysql) · [Render environment variables and secret files](https://render.com/docs/configure-environment-variables)

Use **Save and deploy** in Render for an environment-only change. For a code update, use **Manual Deploy → Deploy latest commit** or allow the configured auto-deploy to run. If applying both, save the environment first and rebuild from the updated commit. Keep the service’s build and start commands aligned with `npm ci` and `npm start`. [Render deployments](https://render.com/docs/deploys)

After deployment, check `/health/database` for HTTP 200, then run this command from the backend root in the Render Shell if available, or locally with the same database settings:

```bash
node scripts/test-qed-pool.js
```

The read-only check uses one connection from the application pool for `SELECT 1`, client and MySQL session TLS status, and read access to the startup and authentication tables. Expect `db_tables_readable` and `verifiedTls: true` in verified mode or `verifiedTls: false` in disabled mode. The regular server reports `db_tables_initialized` after its startup table initialization succeeds. A successful login writes login and audit records, so use a test account in a test environment for a full login check.

| Render log code | What to check |
| --- | --- |
| `DB_CONFIG` | Check the field named in `db_configuration_failed`. Hosted services require all five connection variables. |
| `ECONNREFUSED` | Compare the hostname and port in `db_connection_target` and `db_tcp_probe` with the Clever Cloud Console. A refused TCP connection occurs before MySQL authentication or TLS. If the endpoint matches, check reachability from Render and give the endpoint and timestamp to the providers. |
| `ERR_TLS_CERT_ALTNAME_INVALID` | Use the endpoint hostname covered by the certificate. |
| `SELF_SIGNED_CERT_IN_CHAIN` | The active trust store could not anchor the chain at a trusted root. Check for a stale CA file, then confirm the endpoint and trust chain with Clever Cloud. |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, or `DEPTH_ZERO_SELF_SIGNED_CERT` | Confirm the certificate chain and your trusted CA with Clever Cloud. |
| `DB_TLS_CONFIG` | Check `DB_TLS_MODE`, the hostname, and the PEM file path and contents. |
| `HANDSHAKE_NO_SSL_SUPPORT`, a protocol error, or `HANDSHAKE_SSL_ERROR` | Confirm the endpoint and port support a verified MySQL TLS upgrade. |

`db_tcp_probe` records the first pool socket's TCP result using the same IPv4 path as MySQL. A successful probe confirms that the port accepted TCP. The database health endpoint and `SELECT 1` diagnostic also check that MySQL accepted the session.

## Synthetic local development without TLS

Use the [disposable fixture](LOCAL-MYSQL-RELEASE-TESTS.md) with synthetic data. Create a private `.env.synthetic.local` in the backend root with the settings below. Use the disposable fixture password and a separate local JWT secret.

```dotenv
NODE_ENV=development
DB_HOST=127.0.0.1
DB_PORT=3307
DB_NAME=qed_release_test
DB_USER=qed_test
DB_PASSWORD=replace_with_disposable_fixture_password
DB_TLS_MODE=disabled
DB_TLS_CA_FILE=
JWT_SECRET=replace_with_separate_local_secret
```

These settings target the dedicated loopback fixture. Start the local app and check it from a second terminal with the same settings.

```bash
node --env-file=.env.synthetic.local server.js
node --env-file=.env.synthetic.local scripts/test-qed-pool.js
```

Look for `db_tables_initialized` in the app logs and `select1: true`, `verifiedTls: false`, and `db_tables_readable` in the diagnostic output. When switching back to verified TLS, remove `DB_TLS_MODE` or set `verify-full`, set `DB_HOST` to the certificate's DNS name and use the matching port and credentials. Configure `DB_TLS_CA_FILE` only for a trusted private CA, then restart the backend.

## Database initialization

Obtain the application baseline schema, migration sequence, and initial admin setup from the maintainer before starting with a fresh database. The dated SQL files assume an existing schema. The [disposable MySQL test fixture](LOCAL-MYSQL-RELEASE-TESTS.md) covers selected tables and workflows.

## Start and verify

```bash
npm start
curl http://localhost:7400/health
curl http://localhost:7400/health/database
```

The long-running server defaults to port `7400`. Run the companion frontend at `http://localhost:5173` and set its development `VITE_API_BASE_URL` to `http://localhost:7400`. Run backend checks separately with [`npm test`](TESTING.md).
