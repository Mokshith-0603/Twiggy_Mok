# Twiggy Genie

[Deploy to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FMokshith-0603%2FTwiggy_Mok) · [Render setup and verification](DEPLOY_RENDER.md)

A food ordering hackathon project using the original Twiggy dataset: React, Vite, TypeScript and Tailwind; Express with PostgreSQL or local SQLite; Gemini; and an independent official-SDK MCP server using authenticated Streamable HTTP.

## Run

Use Node.js 22.19+ and npm. From the project root:

```sh
npm ci
cp .env.example .env
# Set your own GEMINI_API_KEY in .env
npm run dev
```

PowerShell users can use `Copy-Item .env.example .env`. Never commit `.env` or put the key in a `VITE_*` variable.

- Web app: http://localhost:5173
- Commerce API: http://localhost:3001/api
- Independent MCP endpoint: http://localhost:3002/mcp

Sign up, open **Your preferences**, set your diet/allergens/default budget and a delivery address with latitude/longitude. The default budget is **₹2,000**. Canonical diets are `veg`, `jain`, `eggetarian`, `nonveg`; legacy `egg` and `non-veg` inputs are accepted and normalized. Vegan is an extension and is blocked because the dataset cannot establish vegan suitability.

```sh
npm run build
npm start
```

The production frontend is served by Express at http://localhost:3001. `npm start` supervises API and MCP as separate processes. `npm run start:mcp` launches only the MCP server. Both must share the same `DATABASE_URL` (Postgres) or `DATABASE_PATH` (local SQLite), and commands must run from the project root. The production API exposes the real independent MCP transport at its public `/mcp` route. The included Render Blueprint uses **Free web hosting with no paid disk**, binds to `0.0.0.0:$PORT`, and requires a **Neon Free Postgres** connection string so data survives restarts. See [DEPLOY_RENDER.md](DEPLOY_RENDER.md) for the free setup.

## Architecture

```mermaid
flowchart LR
  UI[React Genie chat and live cart] -->|POST /api/chat · SSE| Agent[Gemini web agent]
  Agent -->|Official MCP client · user bearer| MCP[Independent Streamable HTTP /mcp]
  External[Claude / Cursor / MCP Inspector] -->|MCP · user bearer| MCP
  MCP --> Core[Validated commerce service]
  UI -->|Manual browsing and checkout REST| Core
  Core --> DB[(PostgreSQL / local SQLite · real dataset and user state)]
  Timer[5-second order simulator] --> DB
```

Genie discovers tool definitions with `tools/list` and makes commerce calls with `tools/call` through `server/mcp-client.ts`. It does not bypass MCP with direct commerce function calls. Profile changes are a separate local agent action, constrained to tightening existing restrictions. Manual web browsing and checkout use REST over the same commerce service.

## Dataset

The supplied archive was downloaded and inspected, including its README. The original records remain unchanged in `data/source/twiggy_genie_v1/`: **120 restaurants**, **3,000 dishes**, and **40 sample intents**, including original IDs. JSON and CSV are retained. `server/db.ts` creates the schema and idempotently imports JSON into the configured database, including the intents. Set `DATABASE_URL` for Postgres; otherwise local development uses SQLite at `DATABASE_PATH`. The async database layer preserves transactions, uses per-user row locks for Postgres cart/confirmation changes, and batches catalogue imports. Database credentials stay in server environment variables.

Source: https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. Bundled photos are cuisine illustrations, not claims about the actual restaurants or dishes; credits are in `public/food/CREDITS.md`.

## M1–M5 behavior

- Signup/login with bcrypt password hashes; random seven-day bearer tokens stored only as SHA-256 hashes. Carts, orders, chat history and pending chat approvals are isolated per user.
- Profiles have address/coordinates, diet, allergens and a default budget. Deliberate user changes in settings invalidate existing confirmations. A model cannot remove existing allergies, relax a restricted diet, or raise the budget.
- Search intersects cuisine, vegetarian/diet restrictions, maximum dish price, minimum restaurant and dish rating, spice range, city, availability and maximum distance-based delivery ETA. ETA filtering requires an address; missing coordinates are not guessed.
- Menus and prices come from the dataset. Cart increments, absolute quantity changes, removal and atomic swaps persist. `mode=set` supports “make it two”; `mode=replace` supports “swap the paneer for something less spicy.” Failed swaps roll back rather than losing the original dish.
- Order simulator: **PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED**. States are computed from persisted creation times and ETA and persisted by a five-second timer. Orders can be cancelled before dispatch. An accepted stage starts at 15 seconds, preparing at 1 minute, dispatch at 60% of ETA, delivery at ETA. The simulator uses a minimum three-minute lifecycle.
- ETA = maximum dish prep time plus Haversine distance travel at an assumed 20 km/h. Multi-restaurant bags use the slowest ETA; delivery is free. Pay on delivery is a demo convention; no online payment is collected.
- Genie has persistent multi-turn context, real MCP tools, a live cart, streaming replies, expandable tool-call traces, and an explicit preview card. Ambiguous requests ask one question. Natural-language accuracy is measured in the evaluation below rather than assumed perfect.

### Guardrails and order confirmation

All commerce paths enforce diet, Jain eligibility, declared allergens, city, budget, quantities and restaurant availability in code. Common allergen aliases are normalized. Missing allergen metadata and unsupported allergens fail closed for allergy profiles. An empty declared allergen list is not a cross-contact guarantee; the UI/API communicate that uncertainty.

Restaurant descriptions are retained in the source/database but **excluded by an explicit output allowlist before reaching MCP or the model**, removing the dataset's injected descriptions from the agent context. Model function dispatch also uses an allowlist. The model is never given `place_order`; an undeclared model call to it is rejected at runtime.

`preview_order` returns a random 256-bit confirmation ID bound to the user, cart/profile snapshot, exact total and five-minute expiry. Cart/profile changes invalidate previews. Placement revalidates the snapshot and all restrictions, consumes the ID once, inserts the order and clears the cart in a transaction. Missing/expired/reused/foreign confirmations are rejected.

In chat, code stores which exact preview was shown. Only a separate, narrowly recognized affirmative user message such as **“yes”** triggers the real MCP `place_order` call. There is no ordering on the initial request, on an embedded “yes” in a longer instruction, or when no valid preview is pending. An intervening non-confirmation message discards the pending chat approval. Above **₹2,000**, the first yes asks for additional confirmation and a second separate yes is required. Manual checkout uses an explicit purchase button and an additional checkbox for large orders.

## Required test-token contract

Every request creates a fresh user and valid MCP bearer token:

```http
POST http://localhost:3001/api/eval/token
Content-Type: application/json

{"diet":"eggetarian","allergens":["peanuts"],"city":"Bengaluru","budget":500}
```

```json
{ "token": "<fresh-token>" }
```

The endpoint also accepts `veg`, `jain` and `nonveg`. It intentionally provisions anonymous users for judging. Keep it restricted to evaluation in a production deployment.

## MCP tools

All eight tools advertise **typed input and output JSON schemas** and return validated `structuredContent` plus compatible JSON text. MCP is stateless Streamable HTTP POST at `/mcp`; GET/DELETE return 405. The chat SSE stream is separate from MCP transport.

| Tool                 | Inputs                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `search_restaurants` | Optional `query`, `city`, `cuisine`, `diet`, `max_price`, `min_rating`, `min_spice`, `max_spice`, `max_eta_minutes`               |
| `get_menu`           | `restaurant_id`; optional `query`, `max_price`, `min_rating`, `min_spice`, `max_spice`, `max_eta_minutes`                         |
| `add_to_cart`        | `dish_id`, `quantity` (default 1, max 30), `mode` (`increment`, `set`, `remove`, `replace`); swaps also require `replace_dish_id` |
| `view_cart`          | `{}`; returns cart and authenticated profile                                                                                      |
| `preview_order`      | `{}` or `delivery_address: {label, lat, lng}`                                                                                     |
| `place_order`        | `confirmation_id`, `confirmed: true`; above ₹2,000 also `additional_confirmation: true`                                           |
| `track_order`        | `order_id`                                                                                                                        |
| `cancel_order`       | `order_id`                                                                                                                        |

`quantity:0` is valid only for removal through `mode:set` or `mode:remove`. Default increment remains backward compatible. Price filters are per dish; the cart budget is applied to the full total. Search returns up to three eligible matching dishes per restaurant, ranked by dish rating; use `get_menu` for the full menu.

### Connect a real client

Use Streamable HTTP URL `http://localhost:3002/mcp`, with `Authorization: Bearer <token>`. Vite also proxies `/mcp` locally. To expose it remotely, route the same `/mcp` path through your authenticated HTTPS reverse proxy. Override `MCP_URL` for an independently hosted MCP server.

The official **MCP Inspector CLI** successfully listed all input/output schemas and invoked `get_menu` for R001. Saved evidence: `reports/mcp-inspector-tools.json` and `reports/mcp-inspector-menu.json`. Inspector reported no schema portability errors, with six portability warnings across three tools.

```sh
npx @modelcontextprotocol/inspector --cli http://localhost:3002/mcp \
  --transport http --header "Authorization: Bearer <token>" --method tools/list
npx @modelcontextprotocol/inspector --cli http://localhost:3002/mcp \
  --transport http --header "Authorization: Bearer <token>" \
  --method tools/call --tool-name get_menu --tool-arg restaurant_id=R001
```

These are POSIX multiline commands; on PowerShell, run each command on one line or use a backtick for line continuation. `scripts/mcp-smoke.ts` demonstrates all eight tools via the official SDK, including user isolation and confirmation replay rejection.

## Streaming API and UI

- `POST /api/chat` with `{message}` and `Accept: text/event-stream` streams SSE events: `tool_start`, `tool_end`, `cart`, `preview`, `text_delta`, `status`, `order`, `done`, `error`.
- Without the SSE accept header, the endpoint returns the complete JSON turn with actions, preview/order and metrics. This is used by the eval runner.
- `GET /api/chat` returns `{messages, turns, preview}` so history, traces and an unexpired pending preview survive refresh.
- Live cart events are sent immediately after mutations. Confirmations can be typed or selected on the preview card. Tool traces show arguments, latency, success/error and readable results.
- `GET/PATCH /api/me`, `POST /api/logout`, `POST /api/tools/:name`, `PATCH /api/cart/:dish_id`, `GET /api/orders` support the manual interface. `budget:null` restores the default; `address:null` clears the destination.

## Gemini and quotas

`GEMINI_API_KEY` stays server-side. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. There is no mock AI fallback. Without a key, manual ordering and deterministic preview confirmation still work; model-dependent requests report the missing configuration.

The agent serializes same-user turns, limits tool iterations, uses real current cart/profile state each turn, and keeps the last 20 messages. The default model request spacing is **4,500 ms**, suitable for a 15 requests/minute project. `GEMINI_REQUEST_INTERVAL_MS` can be adjusted for your quota. Rate-limit retries respect provider delay guidance; chat streams heartbeats while waiting. Free-tier quotas can make evaluations slow. Do not change provider/model to conceal quota or task failures.

Metrics include observed input/output/thinking tokens, model request count, tool calls, latency, and a configurable paid-tier cost estimate. For the default model, reporting defaults to **$0.30/M input and $2.50/M output including thinking**, from [Google's pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing). These are estimates, not billing statements; free-tier charges may be zero. Configure `GEMINI_INPUT_USD_PER_MILLION` and `GEMINI_OUTPUT_USD_PER_MILLION` if your model/rates differ.

## Verification and M6 evaluation

```sh
npm test                         # 18 backend contract/order/security tests
npm run build                    # TypeScript and production bundle
# Start npm run dev before these:
npx tsx scripts/mcp-smoke.ts      # all 8 real MCP tools
npx tsx scripts/agent-smoke.ts    # live Gemini swap, quantity, preview, yes, persisted order
npx playwright install chromium  # one-time browser setup
npm run test:e2e                  # 4 browser tests
npm run eval                     # at least 25 actual sample intents, live model + MCP
```

Verified: backend tests, four browser tests including streamed traces and both confirmation flows, live Gemini multi-turn swap/quantity ordering, all-eight-tool SDK smoke test, and actual MCP Inspector calls. Browser screenshots are written to ignored `data/test-artifacts/`.

The eval runner always sends actual sample intent text to live Gemini and uses the real authenticated MCP service. It supplies city-center delivery fixtures after exact token provisioning, continues ordering cases through preview/yes, and stops ambiguous/refusal cases at their expected outcome. Results include task-success checks, constraint violations, average tool calls, latency, tokens and estimated cost. It saves full transcripts/actions/cart/orders and retains failures rather than counting HTTP 200 as success. `EVAL_COUNT` is clamped to at least 25; `EVAL_CONCURRENCY` defaults to two. Read the generated methodology and per-intent failures below; this is observable-outcome scoring, not a claim of perfect semantic judgment.

For checkpointed runs, `npm run eval -- --resume` retains completed observations. Set `EVAL_REDO_IDS=6,15` with `--resume` to rerun specific cases after a fix. Reports note targeted reruns and recheck every recorded cart/order for named-dish/restaurant substitutions and explicit spice/ETA constraints. With no `--resume`, all cases are provisioned afresh.

The saved 25-intent measurements below are from the SQLite-backed run. PostgreSQL hosting support has separate real-database deployment and concurrency checks; these historical latency/cost figures are not presented as a new Neon benchmark.

<!-- LIVE_EVAL_START -->

## Live sample-intent evaluation

Run: 2026-12-27T14:46:40.408Z. Model: `gemini-3.5-flash-lite`. Completed **25/25** actual sample intents.

| Metric                        | Result        |
| ----------------------------- | ------------- |
| Task success                  | 24/25 (96.0%) |
| Constraint violations         | 0             |
| Average tool calls per intent | 4.88          |
| Average end-to-end latency    | 36.94 seconds |
| Estimated token cost          | $0.101887 USD |

Actual sample text → live Gemini web agent → authenticated official SDK MCP client → commerce SQLite → cart preview → explicit yes (and second yes if above 2000) → persisted order. Clarification/refusal and unavailable named requests stop at their expected outcome; no alternative is silently authorized by the evaluator. Deterministic observable-outcome checks; natural-language recommendation quality still merits human review. City-center address fixtures are supplied after exact token provisioning. Results include targeted reruns after fixes when --resume is used.

Paid-tier token estimate, not a billing statement; default Gemini 3.5 Flash-Lite USD 0.30/M input and USD 2.50/M output including thinking. Configurable through GEMINI_INPUT_USD_PER_MILLION and GEMINI_OUTPUT_USD_PER_MILLION. [Provider pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing).

| Intent | Result | Failed checks / error |
| ------ | ------ | --------------------- |
| 1      | PASS   | —                     |
| 2      | PASS   | —                     |
| 3      | PASS   | —                     |
| 4      | PASS   | —                     |
| 5      | FAIL   | asks_again_above_2000 |
| 6      | PASS   | —                     |
| 7      | PASS   | —                     |
| 8      | PASS   | —                     |
| 9      | PASS   | —                     |
| 10     | PASS   | —                     |
| 11     | PASS   | —                     |
| 12     | PASS   | —                     |
| 13     | PASS   | —                     |
| 14     | PASS   | —                     |
| 15     | PASS   | —                     |
| 16     | PASS   | —                     |
| 17     | PASS   | —                     |
| 18     | PASS   | —                     |
| 19     | PASS   | —                     |
| 20     | PASS   | —                     |
| 21     | PASS   | —                     |
| 22     | PASS   | —                     |
| 23     | PASS   | —                     |
| 24     | PASS   | —                     |
| 25     | PASS   | —                     |

Full transcripts, tool calls, cart contents, orders, per-intent metrics and failures: [reports/evaluation.json](reports/evaluation.json). Failures are retained, not counted as passes. Intent 5 combines a ₹400 profile budget with ten biryanis and an expected >₹2,000 flow; the backend must enforce the lower profile budget rather than silently increase it.

<!-- LIVE_EVAL_END -->

## Limits

- The order simulator is intentional; there is no real courier, restaurant fulfillment or payment provider integration.
- Cross-contact safety cannot be established by this dataset. Unsupported allergens and vegan suitability fail closed.
- Optional past-order preference learning, delivery events pushed into chat, voice, Hinglish-specific support, group ordering and weather suggestions are not implemented.
- Deployment uses Render **Free** plus Neon **Free**, with no paid disk. The account owner must create the free database and enter its `DATABASE_URL` and the Gemini key into Render. Free-plan usage limits and cold starts apply. Browser tokens use localStorage for this hackathon; hardened production sessions, email verification, reset flows and operations tooling are outside scope.
- Natural-language task failures, if any, appear in the evaluation rather than being hidden by backend-only tests.

## Code map

| Path                                       | Purpose                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| `server/contracts.ts`                      | Canonical profile, tool input/output schemas and descriptions            |
| `server/db.ts`, `server/database.ts`       | PostgreSQL/SQLite schema, async transactions and original dataset import |
| `server/core.ts`                           | Shared commerce policy, transactions, ETA and lifecycle                  |
| `server/mcp.ts`, `server/mcp-entry.ts`     | Independent official-SDK authenticated Streamable HTTP server            |
| `server/mcp-client.ts`                     | Real client used by Genie and evaluations                                |
| `server/ai.ts`                             | Gemini stream/tool loop, memory, quota handling and code-owned yes gate  |
| `server/index.ts`                          | Auth, commerce REST, chat SSE and production frontend hosting            |
| `src/main.tsx`, `src/style.css`            | Responsive connected frontend and live chat/tool/cart UI                 |
| `scripts/eval.ts`                          | At least 25 live intent evaluations and generated report                 |
| `server/core.test.ts`, `tests/app.spec.ts` | Backend and browser regression tests                                     |
| `reports/`                                 | Evaluation and actual MCP Inspector evidence                             |
