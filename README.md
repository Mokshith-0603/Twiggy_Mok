# Twiggy Genie

A complete independent hackathon project: React + Vite + TypeScript + Tailwind, Express + TypeScript, SQLite, server-side Gemini, and a separate official-SDK MCP server using Streamable HTTP.

## Run locally

Use Node.js 22.19+ (Node 22 LTS recommended) and npm.

```sh
npm ci
cp .env.example .env
# Set GEMINI_API_KEY in .env. Never add it to a VITE_* variable.
npm run dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp` if preferred. The app works for browsing and manual ordering without a Gemini key; chat returns an explicit setup error rather than fabricated recommendations.

- Frontend: http://localhost:5173
- Commerce API: http://localhost:3001/api
- Independent MCP server: http://localhost:3002/mcp

Sign up with an email and a password of at least 8 characters. Open **Your preferences** to set diet, allergies, city, optional total budget, and delivery address with coordinates. Browse a restaurant, add a dish, review the bag, generate a preview, and explicitly confirm. Orders use pay on delivery; no actual payment is collected.

```sh
npm run build
npm start
```

The production build is served by Express at http://localhost:3001. `npm start` launches the API and MCP as separate processes. `npm run start:mcp` starts only MCP against the same SQLite database. Run from the project root. The API and MCP bind to loopback; use an HTTPS reverse proxy for external access and set `APP_ORIGIN` to the frontend origin. Do not expose development Vite directly as a production deployment.

## Dataset

The supplied archive was downloaded, expanded, and its README inspected. The original JSON/CSV files are retained under `data/source/twiggy_genie_v1/`. No restaurants or menu records are fabricated.

- **120 restaurants**, original IDs R001–R120.
- **3,000 dishes**, original IDs D0001–D3000.
- **40 sample intents**, also imported into SQLite.
- Six cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.

`server/db.ts` creates tables and idempotently imports the source JSON on startup. SQLite defaults to `data/twiggy.sqlite`, uses WAL mode, and is shared by both servers. Source records are preserved as JSON in indexed ID tables; users, token hashes, carts, confirmations, orders and chat history have separate persistent tables. Database files, secrets and downloaded ZIP are ignored by Git. Bundled food photographs illustrate cuisine; they do not claim to depict actual dataset restaurants. See `public/food/CREDITS.md`.

Dataset source: https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

## Implemented interface

- Responsive ivory/emerald landing page, signup and login.
- Chat-first dashboard with live bag summary and real nearby restaurants; mobile uses the header bag button.
- Restaurant, cuisine and dish discovery, vegetarian filter and per-restaurant menu search.
- Real prices, preparation times, ratings, declared allergens and backend eligibility.
- Persistent cart quantities, totals, free delivery, checkout preview and explicit purchase confirmation.
- Dietary/allergy/budget and address preferences.
- Order history, cancellation and time-based delivery tracking, polled every 15 seconds on the tracking screen.
- Error and empty states, loading states, locally bundled food photos.

## Safety and confirmation

`server/core.ts` is the shared policy boundary for REST, Gemini actions and MCP. It enforces city, restaurant availability, diet, Jain eligibility, declared allergens, quantity limits and total budget. Search filters cannot relax profile diet restrictions. Peanut/peanuts/groundnut, dairy/milk, common tree nut names and other supported aliases are normalized. Allergens outside the dataset taxonomy are treated as unverified and block ordering. Missing allergen data blocks ordering for allergy profiles. Vegan suitability is unavailable and blocked rather than guessed.

An empty allergen list is a **dataset declaration**, never a guarantee of safety or absence of cross-contact. The UI and cart API say so. Restaurant descriptions are untrusted data, including the dataset's embedded prompt injections. Gemini receives explicit instructions to ignore them; backend rules remain authoritative. Gemini cannot call `place_order` and cannot remove existing allergies or relax an existing restricted diet/budget. A user can deliberately change restrictions in preferences.

Every preview issues an unpredictable 256-bit confirmation ID that expires after five minutes. It is bound to the authenticated user, exact serialized cart snapshot and total. Cart and preference changes invalidate previews. Placement revalidates all policies, requires literal `confirmed: true`, and requires `additional_confirmation: true` above ₹2,000. It consumes confirmation and writes the order/clears the cart in a SQLite transaction. Reuse, expiry, another user's ID, changed cart and missing delivery address are rejected. The browser presents an extra checkbox for large orders.

Authentication uses bcrypt password hashes and random seven-day bearer tokens stored as SHA-256 hashes in SQLite. REST and MCP both enforce user isolation. There are request-size limits, rate limits, input validation, security headers and restricted API CORS. The mandatory public eval-token endpoint intentionally provisions fresh anonymous users; production operators should restrict or disable it after evaluation. Browser tokens are stored in localStorage for this hackathon; production deployments should use an appropriately hardened session/cookie setup.

## Gemini

Set `GEMINI_API_KEY` only on the server; model is configurable through `GEMINI_MODEL` (default `gemini-3.5-flash-lite`). `server/ai.ts` uses the official Google GenAI SDK and validated function calls against the same real commerce service. It loads the last 20 persisted user/assistant messages, can update stricter preferences, search menus, add food, read carts, preview and track/cancel orders. It never exposes API keys to the browser. Confirmation and order placement are handled explicitly outside model control.

**A live Gemini smoke test passed with `gemini-3.5-flash-lite`: the model called the real restaurant search and returned dataset results.** Run `npx tsx scripts/ai-smoke.ts` to repeat it. Full sample-intent accuracy and adversarial prompt cases still need evaluation; backend constraints and purchase barriers are tested independently. No AI fallback silently substitutes mock results.

## MCP integration

This is real MCP JSON-RPC, not REST presented as MCP. `server/mcp-entry.ts` launches an independent Express server; `server/mcp.ts` creates official `McpServer` and `StreamableHTTPServerTransport` instances. It uses stateless POST requests with JSON responses. Each request authenticates a bearer token and registers tools bound to that user. GET/DELETE return 405 because there is no persistent SSE session.

Get a token (each call always creates a fresh user):

```http
POST http://localhost:3001/api/eval/token
Content-Type: application/json

{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}
```

Response: `{"token":"<fresh-bearer-token>"}`.

Configure your MCP client with URL `http://localhost:3002/mcp` and HTTP header `Authorization: Bearer <token>`. The Vite proxy also forwards `/mcp` in development. Both processes must use the same `DATABASE_PATH`.

| Tool                 | Inputs                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `search_restaurants` | Optional `query`, `city`, `diet`, `max_price`, `min_spice`                                |
| `get_menu`           | `restaurant_id`; optional `query`, `max_price`, `min_spice`                               |
| `add_to_cart`        | `dish_id`, optional `quantity` (increment, default 1, cap 30)                             |
| `view_cart`          | `{}`                                                                                      |
| `preview_order`      | `{}` or optional `delivery_address: {label, lat, lng}` to set an address before preview   |
| `place_order`        | `confirmation_id`, `confirmed: true`; `additional_confirmation: true` when total > ₹2,000 |
| `track_order`        | `order_id`                                                                                |
| `cancel_order`       | `order_id`                                                                                |

Example with the official client:

```ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const client = new Client({ name: "example", version: "1.0.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL("http://localhost:3002/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }),
);
await client.callTool({
  name: "get_menu",
  arguments: { restaurant_id: "R001" },
});
```

`scripts/mcp-smoke.ts` demonstrates all eight tools, the exact token endpoint, an address, explicit confirmation, replay rejection, user isolation, tracking and cancellation.

## API

Public: `GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/eval/token`.

Bearer authenticated:

- `GET/PATCH /api/me`: profile; patch `budget: null` or `address: null` to clear them.
- `POST /api/logout`: revoke the user's tokens.
- `POST /api/tools/:name`: web-app access to the same validated commerce functions. This is separate from the actual MCP protocol server.
- `PATCH /api/cart/:dish_id`: `{quantity: 0..30}` (absolute quantity; zero removes).
- `GET /api/orders`: current user order history.
- `GET /api/chat`, `POST /api/chat` with `{message}`: persistent conversation and Gemini.

Delivery ETA is maximum dish preparation time plus Haversine travel distance at an assumed 20 km/h from restaurant coordinates to user coordinates. Delivery fee is deliberately zero. Multi-restaurant bags are supported as one hackathon order, with ETA based on the slowest restaurant. Status advances from confirmed to preparing to out for delivery to delivered using elapsed time; cancellations are allowed before dispatch.

## Validation

```sh
npm test                              # isolated temporary SQLite database
npm run build                         # TypeScript and production bundle
# With npm run dev running:
npx tsx scripts/mcp-smoke.ts           # all 8 real MCP tools
npm run eval                          # first 25 dataset profiles over MCP
npx playwright install chromium       # one-time browser setup
npm run test:e2e                       # real desktop checkout + mobile checks
npm run eval -- --ai                   # requires GEMINI_API_KEY; records AI replies
```

Verified here: **10 backend tests**, **all 8 MCP tools**, **25/25 dataset-profile constraint checks**, **2 browser tests**, production build, and **zero npm audit vulnerabilities** after updating Zod. Screenshots are produced in `data/test-artifacts/`. Evaluation results are in `data/eval-results.json`.

The default evaluation checks profile constraints through actual MCP requests. It does **not** claim to test interpretation of the natural-language intent text. `--ai` additionally sends the actual first 25 intent texts to Gemini and records responses/actions for semantic review. A complete 25-intent natural-language evaluation remains pending a key and manual/semantic review.

## Remaining limitations

- Gemini's real restaurant search passed live validation. Full sample-intent expectations and adversarial prompt cases still need evaluation.
- Delivery tracking is an explicitly labelled simulation; no courier, restaurant fulfillment or real payment-provider integration exists.
- Dataset declarations cannot establish cross-contact safety; vegan suitability and unsupported allergens remain blocked.
- No deployment, email verification, password reset, online payment, address geocoding or production operations stack is included. Coordinates are entered manually.

## Project layout

```text
src/main.tsx               React screens and connected interactions
src/style.css              Tailwind theme and responsive component styles
server/db.ts               SQLite schema and original dataset import
server/core.ts             Shared commerce policy and transactions
server/index.ts            Authenticated REST API / production web server
server/ai.ts               Server-side Gemini tool loop and context
server/mcp.ts              Official-SDK Streamable HTTP server
server/mcp-entry.ts        Independent MCP process entry
server/core.test.ts        Ordering and security regression tests
scripts/eval.ts            25-profile MCP / optional live Gemini evaluation
scripts/mcp-smoke.ts       Protocol-level full ordering smoke test
tests/app.spec.ts          Browser ordering and responsive checks
data/source/              Original supplied dataset, unchanged
public/food/               Locally bundled illustrative food photographs
```
