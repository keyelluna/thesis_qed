# Local Setup

[Back to README](../README.md) · [Database design](DATABASE.md)

Use Node.js 24.x, npm, and a local or disposable MySQL database initialized with the QED application schema. The vendored SheetJS archive is included in the lockfile-based installation.

```bash
npm ci
```

## Environment

Create a private `.env` in the backend root. Replace the placeholders locally. Development mode admits the configured localhost frontend origin.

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
| Database TLS | `DB_TLS_MODE`, `DB_TLS_CA_FILE` |
| Email | `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` |
| Workbook storage | `TEMPLATE_STORAGE_ENDPOINT`, `TEMPLATE_STORAGE_BUCKET`, `TEMPLATE_STORAGE_REGION`, `TEMPLATE_STORAGE_ACCESS_KEY_ID`, `TEMPLATE_STORAGE_SECRET_ACCESS_KEY` |
| Learning providers | `GROQ_API_KEY`, `GROQ_API_KEY_QUIZ`, `GROQ_FALLBACK_MODELS`, `YOUTUBE_API_KEY` |

Feature configuration is needed when using the corresponding external service. See the [template storage example](../.env.storage.example) and [deployment guide](vercel-deployment.md) for additional context.

## Database initialization

Obtain the application baseline schema, migration sequence, and initial admin setup from the maintainer before starting with a fresh database. The dated SQL files assume an existing schema. The [disposable MySQL test fixture](LOCAL-MYSQL-RELEASE-TESTS.md) covers selected tables and workflows.

## Start and verify

```bash
npm start
curl http://localhost:7400/health
curl http://localhost:7400/health/database
```

The long-running server defaults to port `7400`. Run the companion frontend at `http://localhost:5173` and set its development `VITE_API_BASE_URL` to `http://localhost:7400`. Run backend checks separately with [`npm test`](TESTING.md).
