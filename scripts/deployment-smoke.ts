import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const database = resolve(`data/render-smoke-${randomUUID()}.sqlite`);
const base = "http://127.0.0.1:4101";
const env = {
  ...process.env,
  NODE_ENV: "production",
  HOST: "0.0.0.0",
  PORT: "4101",
  MCP_PORT: "4102",
  DATABASE_PATH: database,
  DATABASE_URL: process.env.TEST_DATABASE_URL || "",
  REQUIRE_DATABASE_URL: process.env.TEST_DATABASE_URL ? "true" : "false",
  TRUST_PROXY_HOPS: "1",
  MCP_URL: base + "/mcp",
  GEMINI_API_KEY: "",
};
let supervisor: ReturnType<typeof spawn> | undefined;
async function boot() {
  supervisor = spawn(process.execPath, ["scripts/start-production.mjs"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  supervisor.stderr?.on("data", (data) => process.stderr.write(data));
  const until = Date.now() + 35000;
  while (Date.now() < until) {
    if (supervisor.exitCode !== null)
      throw new Error("Production supervisor exited before readiness");
    try {
      const response = await fetch(base + "/api/health", {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) {
        const h = (await response.json()) as any;
        assert.ok(h.mcp_ready);
        assert.equal(
          h.database,
          process.env.TEST_DATABASE_URL ? "postgresql" : "sqlite",
        );
        assert.equal(h.restaurants, 120);
        assert.equal(h.dishes, 3000);
        return;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("Production health check timed out");
}
async function stop() {
  if (supervisor && supervisor.exitCode === null) {
    supervisor.kill("SIGTERM");
    await Promise.race([
      once(supervisor, "exit"),
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error("Supervisor failed to stop")),
          8000,
        ).unref(),
      ),
    ]);
  }
}
async function json(path: string, token?: string, body?: any, method?: string) {
  const r = await fetch(base + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  assert.ok(r.ok, JSON.stringify(data));
  return data;
}
try {
  await boot();
  assert.match(await (await fetch(base)).text(), /Twiggy Genie/);
  assert.equal((await fetch(base + "/food/meal-0.jpg")).status, 200);
  assert.equal(
    (
      await fetch(base + "/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    401,
  );
  const smoke = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/mcp-smoke.ts"],
    { env: { ...env, API_URL: base }, stdio: "inherit" },
  );
  const [exit] = await once(smoke, "exit");
  assert.equal(
    exit,
    0,
    "All eight tools must work through the production public-port MCP proxy",
  );
  const { token } = await json("/api/eval/token", undefined, {
    diet: "eggetarian",
    allergens: ["peanuts"],
    city: "Bengaluru",
    budget: 1200,
  });
  await json(
    "/api/me",
    token,
    {
      address: {
        label: "Production deployment test, Bengaluru",
        lat: 12.9716,
        lng: 77.5946,
      },
    },
    "PATCH",
  );
  await json("/api/tools/add_to_cart", token, { dish_id: "D0001" });
  const streamed = await fetch(base + "/api/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({ message: "make it two" }),
  });
  assert.equal(streamed.status, 200);
  assert.match(
    streamed.headers.get("content-type") || "",
    /text\/event-stream/,
  );
  const text = await streamed.text();
  for (const type of [
    "tool_start",
    "tool_end",
    "cart",
    "preview",
    "text_delta",
    "done",
  ])
    assert.ok(text.includes(`"type":"${type}"`), `Missing SSE ${type}`);
  const placed = await json("/api/chat", token, { message: "yes" });
  assert.equal(placed.order.total, 686);
  const id = placed.order.order_id;
  await stop();
  await boot();
  const orders = await json("/api/orders", token);
  assert.ok(
    orders.some((o: any) => o.order_id === id && o.total === 686),
    "User token and order must persist across process restarts",
  );
  const client = new Client({
    name: "render-deployment-check",
    version: "1.0.0",
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  assert.equal((await client.listTools()).tools.length, 8);
  await client.close();
  console.log(
    `PASS: production frontend, local photos, readiness, public /mcp authentication and all 8 tools, SSE chat/confirmation, and ${process.env.TEST_DATABASE_URL ? "PostgreSQL" : "SQLite"} user/order persistence across a full restart.`,
  );
} finally {
  await stop();
  for (const suffix of ["", "-wal", "-shm"])
    try {
      rmSync(database + suffix);
    } catch {}
}
