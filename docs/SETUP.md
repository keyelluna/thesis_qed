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
DB_HOST=127.0.0.1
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
| `DB_PORT` | `MYSQL_ADDON_PORT`, as listed for the add-on. The app defaults to `3306` when unset. |
| `DB_NAME` | `MYSQL_ADDON_DB` |
| `DB_USER` | `MYSQL_ADDON_USER` |
| `DB_PASSWORD` | `MYSQL_ADDON_PASSWORD` |
| `DB_TLS_MODE` | `verify-full` |
| `DB_TLS_CA_FILE` | If Clever Cloud supplies a private MySQL CA, upload its PEM bundle as the Render secret file `mysql-ca.pem` and set this to `/etc/secrets/mysql-ca.pem`. Leave the variable unset for a chain trusted by Node. |

The backend reads the `DB_*` variables on Render. Replace any Layerbase or Hostinger values, including old CA files and old provider entries in `NODE_EXTRA_CA_CERTS`. Remove any TLS verification bypass settings. Keep the existing `JWT_SECRET` and other application settings. Render provides `NODE_ENV=production` and `PORT` for native Node web services. [Clever Cloud variable reference](https://www.clever.cloud/developers/doc/reference/reference-environment-variables/#mysql) · [Render environment variables and secret files](https://render.com/docs/configure-environment-variables) · [Render runtime variables](https://render.com/docs/environment-variables)

Remote hosts and hosted environments require TLS 1.2 or newer, with certificate-chain and hostname verification. For a loopback database in development, an unset mode allows plaintext unless a CA file is configured. `DB_TLS_MODE=verify-full` also enables TLS for a loopback DNS name. If supplied, `DB_TLS_CA_FILE` must point to a readable PEM bundle of CA certificates and becomes the trust source for this connection. Clever Cloud’s public MySQL guide leaves the certificate issuer unspecified. If the logs report an untrusted issuer or a hostname mismatch, ask Clever Cloud Support for the add-on’s verified TLS hostname and CA chain. [mysql2 SSL options](https://sidorares.github.io/node-mysql2/docs/documentation/ssl) · [Node TLS options](https://nodejs.org/docs/latest-v24.x/api/tls.html)

Deploy the updated commit using **Manual Deploy → Deploy latest commit**, or allow the configured auto-deploy to run. If applying code and environment changes together, save the environment first and rebuild from the updated commit. Keep the service’s build and start commands aligned with `npm ci` and `npm start`. [Render deploys](https://render.com/docs/deploys)

After deployment, check `/health/database` for HTTP 200, then run this command from the backend root in the Render Shell if available, or locally with the same verified database settings:

```bash
node scripts/test-qed-pool.js
```

The read-only check uses one connection from the application pool for `SELECT 1`, client and MySQL session TLS status, and read access to the startup and authentication tables. For Render, expect `verifiedTls: true` and a `db_tables_readable` event. The regular server reports `db_tables_initialized` after its startup table initialization succeeds. A successful login writes login and audit records, so use a test account in a test environment for a full login check.

| Render log code | What to check |
| --- | --- |
| `ERR_TLS_CERT_ALTNAME_INVALID` | Use the endpoint hostname covered by the certificate. |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, or a self-signed certificate code | Confirm the certificate chain and your trusted CA with Clever Cloud. |
| `DB_TLS_CONFIG` | Check the hostname, mode, and PEM file path and contents. |
| `HANDSHAKE_NO_SSL_SUPPORT`, a protocol error, or `HANDSHAKE_SSL_ERROR` | Confirm the endpoint and port support a verified MySQL TLS upgrade. The greeting probe tests reachability only. |

## Database initialization

Obtain the application baseline schema, migration sequence, and initial admin setup from the maintainer before starting with a fresh database. The dated SQL files assume an existing schema. The [disposable MySQL test fixture](LOCAL-MYSQL-RELEASE-TESTS.md) covers selected tables and workflows.

## Start and verify

```bash
npm start
curl http://localhost:7400/health
curl http://localhost:7400/health/database
```

The long-running server defaults to port `7400`. Run the companion frontend at `http://localhost:5173` and set its development `VITE_API_BASE_URL` to `http://localhost:7400`. Run backend checks separately with [`npm test`](TESTING.md).
