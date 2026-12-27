# Free deployment: Render Free + Neon Free

[Deploy on Render Free](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FMokshith-0603%2FTwiggy_Mok)

The Blueprint explicitly uses `plan: free`. It contains **no paid services and no paid disk**. Persistent users, carts and orders are stored in a separate Neon **Free** Postgres database. Select the Free plan on both accounts and stay within their published free quotas. No resources have been created by this repository or by opening the deployment link.

## 1. Create the free persistent database

1. Open [Neon Console](https://console.neon.tech) and sign up or sign in.
2. Choose **Free**, create a project named `twiggy-genie`, and choose Singapore if available to match the Render region.
3. Open **Connect** in your project. Select the database/role and copy the PostgreSQL connection string. A pooled connection string is supported.
4. Keep it private. You will paste the string into Render as the value of `DATABASE_URL`. Paste only the `postgresql://...` URL, not a `psql` command or the `DATABASE_URL=` label.

For optional local verification, put `DATABASE_URL=your_connection_string` in the project's ignored `.env` file. Without that variable, local development continues to use the existing SQLite file. Nothing uploads or deletes your local SQLite user data; the hosted database initially starts with fresh user accounts and the original catalogue is seeded automatically.

[Neon's Free plan](https://neon.com/pricing) is $0 with no credit card required and has storage, compute and transfer allowances. Do not select Launch or Scale for this deployment.

## 2. Deploy the app on Render Free

1. Open the [deployment link](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FMokshith-0603%2FTwiggy_Mok) and sign in to Render.
2. Connect GitHub if asked and review the repository's `main` Blueprint.
3. Confirm that the web service plan is **Free** and that **no disk or paid database** is being added.
4. Fill in the two secret prompts:
   - `DATABASE_URL`: your Neon Free PostgreSQL connection string.
   - `GEMINI_API_KEY`: your existing Gemini key. Keep Gemini on its free quota if you do not want model charges; Render billing does not control Google API billing.
5. Deploy the Blueprint and wait for the service to show **Live**.
6. Open the actual `https://<assigned-service>.onrender.com` URL shown in the dashboard. Render assigns the hostname; this guide does not assume a particular hostname is available.

The build/start settings are already in `render.yaml`:

| Setting     | Value                                   |
| ----------- | --------------------------------------- |
| Runtime     | Node 22                                 |
| Compute     | **Free**                                |
| Region      | Singapore                               |
| Build       | `npm ci --include=dev && npm run build` |
| Start       | `node scripts/start-production.mjs`     |
| Health      | `/api/health`                           |
| Public bind | `0.0.0.0:$PORT`                         |
| Database    | external Neon Free Postgres             |
| Disk        | **none**                                |

`REQUIRE_DATABASE_URL=true` prevents the hosted app from silently falling back to disposable SQLite storage when the Postgres secret is missing. `RENDER_EXTERNAL_URL` supplies the production CORS origin; no frontend API URL or API key is baked into the Vite bundle.

## Persistence and free-plan limits

Render Free services can sleep when idle and use an ephemeral filesystem. Users and orders survive those sleeps/redeploys here because they are stored in Neon, not the Render filesystem. The initial catalogue import is batched and idempotent. Both independent processes share the same Postgres URL; cart changes and confirmations use transactions and per-user row locks.

Free Render can take about a minute to wake. Free usage limits still apply on Render and Neon. This does not add a paid plan, a paid disk, an uptime-pinging workaround or a paid database. See [Render Free](https://render.com/docs/free) and [Neon Free](https://neon.com/pricing) for current limits.

## Architecture and endpoints

One free Render service supervises two independent processes: the web/API process on the public port, and the official-SDK MCP server on loopback port 3002. A streaming HTTP proxy exposes the real MCP protocol at the public `/mcp` path, retaining bearer authentication. It does not translate tools into REST.

| Purpose                           | Path on your assigned hostname                |
| --------------------------------- | --------------------------------------------- |
| Website                           | `/`                                           |
| Readiness                         | `/api/health`                                 |
| Fresh evaluation token            | `POST /api/eval/token`                        |
| Authenticated Streamable HTTP MCP | `/mcp`                                        |
| Genie SSE chat                    | `POST /api/chat`, `Accept: text/event-stream` |

The health response should show `ok: true`, `mcp_ready: true`, `database: "postgresql"`, `restaurants: 120`, and `dishes: 3000`. For an external assistant, obtain a token from your hosted `/api/eval/token` and use it as `Authorization: Bearer <token>` when connecting to the hosted `/mcp` URL.

## Checks performed

The built production app was tested with SQLite and with a real temporary PostgreSQL 17 server. Both passed frontend/image serving, readiness, bearer authentication, all eight MCP tools through the public HTTP port, SSE chat, explicit purchase confirmation, and persistent user tokens/orders across a complete process restart. Postgres also passed concurrent cart additions, confirmation reuse races, profile merges, high-value confirmation, cancellation races and nested rollback checks. No model calls or paid cloud resources are used by these deployment checks.

To repeat locally:

```sh
npm run build
npx tsx scripts/deployment-smoke.ts
# Optional: set TEST_DATABASE_URL to a dedicated test Postgres database, then:
npx tsx scripts/postgres-regression.ts
npx tsx scripts/deployment-smoke.ts
```

Cloud deployment and Neon credentials can be verified only after you complete the account setup. The local Postgres tests do not claim that your not-yet-created Render service is already live.

## Troubleshooting

- **Missing database URL:** add `DATABASE_URL` in Render Environment, then redeploy. Keep `REQUIRE_DATABASE_URL=true` to preserve the persistence guarantee.
- **Database authentication/connection error:** copy the actual connection URL again from Neon Connect. Check the selected database/role and ensure the Free project's compute is available.
- **Gemini key/model/quota error:** set the key in Render Environment, retain `gemini-3.5-flash-lite`, and allow the provider's retry delay. Do not enable paid Google billing merely to resolve a free-quota limit.
- **No open port:** retain `HOST=0.0.0.0`, `PORT=10000`, and the provided start command.
- **Old build:** deploy the latest `main` commit from Render's Manual Deploy menu.
- **Payment prompt for compute/disk:** cancel that selection and verify **Free** and **no disk**. The checked-in Blueprint does not request a paid resource.
