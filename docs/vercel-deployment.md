# Backend Deployment

[Back to README](../README.md) · [Local setup](SETUP.md) · [Verification](TESTING.md)

The repository supports a long-running Node.js process and an Express app hosted as a Vercel function. This guide describes the checked-in configurations. Confirm the active environment before documenting a live URL or changing the frontend's target.

## Runtime modes

| Setting | Long-running Node.js / Render | Vercel Express |
| --- | --- | --- |
| Entry point | `npm start` starts the HTTP listener and Socket.IO. | Vercel imports the Express app from `server.js`. |
| Port | `PORT` is supplied by the host or defaults to `7400`. | The platform supplies the listener. |
| Database initialization | Startup attempts to ensure selected audit and student movement tables. | Startup table creation in the HTTP listener path is skipped. |
| Notifications | Persistent HTTP reads and optional Socket.IO delivery. | Persistent HTTP reads with frontend polling. |

[Server entry](../server.js) · [Vercel configuration](../vercel.json) · [Notification service](../src/modules/notification/notification.service.js)

## Configure a Vercel backend

1. Configure a separate Express project rooted at the backend repository, with Node.js 24.x and `npm ci`. There is no backend compilation step.
2. Set `NODE_ENV=production`, the database connection settings, and `JWT_SECRET` through the platform's private environment configuration. Verified TLS is the default. Set `DB_TLS_CA_FILE` if the database uses a trusted private CA. For a temporary demonstration with synthetic data, `DB_TLS_MODE=disabled` enables an unencrypted connection.
3. Configure EmailJS, workbook storage, and learning providers only when the deployment uses those features. Keep mock password recovery disabled in production environments serving real accounts. [Environment reference](SETUP.md)
4. Initialize and migrate the intended database through the approved schema process. The Vercel entry point does not run the long-running server's startup tasks. The [function config](../vercel.json) sets a 60-second duration, includes SQL and assets, and selects `sin1`. The MySQL pool limit applies per pool instance. [Pool implementation](../config/db.js)

## Frontend routing and notifications

Production browser requests use relative `/api/*` paths. The current companion frontend configuration forwards these paths to Render. A Vercel backend cutover requires a coordinated update to the frontend rewrite destination and its polling configuration. `VITE_API_BASE_URL` is used for local development in the checked-out frontend. Set `VITE_NOTIFICATION_TRANSPORT=polling` for the function-based deployment, and check that the frontend origin is covered by the [backend origin policy](../src/security/originPolicy.js).

## Verify and roll back

- Check `/health` and `/health/database` on the target API before switching the frontend. Database health should return `200` and report `connected`.
- Use a controlled test environment to check login, scoped student reads, grade and attendance writes, reports, workbook export, and notification refresh. If using uploads, verify that representative workbook sizes fit the deployed host's request limits as well as the application's limit.
- If the new target fails validation, restore the previous frontend rewrite and notification transport. Keep the previously verified backend available during cutover.
