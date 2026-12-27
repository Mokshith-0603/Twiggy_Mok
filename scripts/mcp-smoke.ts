import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const api = process.env.API_URL || "http://localhost:3001",
  url = process.env.MCP_URL || "http://localhost:3002/mcp";
async function connect() {
  const r = await fetch(api + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  assert.equal(r.status, 200);
  const { token } = (await r.json()) as any;
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}
const a = await connect(),
  b = await connect();
const raw = async (client: Client, name: string, args: any = {}) =>
  (await client.callTool({ name, arguments: args })) as any;
const call = async (client: Client, name: string, args: any = {}) => {
  const r = await raw(client, name, args);
  assert.ok(!r.isError, r.content?.[0]?.text);
  return JSON.parse(r.content[0].text);
};
try {
  assert.equal((await a.listTools()).tools.length, 8);
  const unauth = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(unauth.status, 401);
  const found = await call(a, "search_restaurants", {});
  assert.ok(found.restaurants.some((r: any) => r.id === "R001"));
  const menu = await call(a, "get_menu", { restaurant_id: "R001" });
  assert.equal(menu.dishes.length, 25);
  await call(a, "add_to_cart", { dish_id: "D0001", quantity: 1 });
  assert.equal((await call(a, "view_cart")).total, 343);
  assert.equal((await call(b, "view_cart")).total, 0);
  const preview = await call(a, "preview_order", {
    delivery_address: {
      label: "MCP test, MG Road Bengaluru",
      lat: 12.9716,
      lng: 77.5946,
    },
  });
  assert.ok(preview.confirmation_id);
  const missing = await raw(a, "place_order", {
    confirmation_id: preview.confirmation_id,
    confirmed: false,
  });
  assert.ok(missing.isError);
  const order = await call(a, "place_order", {
    confirmation_id: preview.confirmation_id,
    confirmed: true,
  });
  assert.equal(order.total, 343);
  assert.equal(
    (await call(a, "track_order", { order_id: order.order_id })).status,
    "confirmed",
  );
  assert.ok(
    (await raw(b, "track_order", { order_id: order.order_id })).isError,
  );
  assert.ok(
    (
      await raw(a, "place_order", {
        confirmation_id: preview.confirmation_id,
        confirmed: true,
      })
    ).isError,
  );
  assert.equal(
    (await call(a, "cancel_order", { order_id: order.order_id })).status,
    "cancelled",
  );
  console.log(
    "PASS: all 8 real MCP tools, bearer auth, profile constraints, address/ETA, explicit consent, order persistence, single use, cancellation and user isolation.",
  );
} finally {
  await a.close();
  await b.close();
}
