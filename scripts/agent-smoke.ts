import "dotenv/config";
import assert from "node:assert/strict";
const base = process.env.API_URL || "http://127.0.0.1:3001";
async function request(
  path: string,
  token: string | undefined,
  body?: any,
  method?: string,
) {
  const r = await fetch(base + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(200000),
  });
  const data = await r.json();
  assert.ok(r.ok, data.error);
  return data;
}
const { token } = await request("/api/eval/token", undefined, {
  diet: "veg",
  allergens: ["peanuts"],
  city: "Bengaluru",
  budget: 1800,
});
await request(
  "/api/me",
  token,
  {
    address: {
      label: "Multi-turn agent test, Bengaluru",
      lat: 12.9716,
      lng: 77.5946,
    },
  },
  "PATCH",
);
await request("/api/tools/add_to_cart", token, { dish_id: "D0001" });
const quantity = await request("/api/chat", token, { message: "make it two" });
assert.equal(quantity.preview.items[0].quantity, 2);
const swap = await request("/api/chat", token, {
  message:
    "Swap the Mysore Masala Dosa for a less spicy vegetarian dish from the same restaurant. Keep the quantity two and preview it; do not order yet.",
});
assert.ok(
  swap.actions.some(
    (a: any) =>
      a.tool === "add_to_cart" && a.args.mode === "replace" && !a.error,
  ),
);
assert.ok(swap.preview);
assert.ok(
  swap.preview.items.every(
    (d: any) => d.veg_type === "veg" && d.spice_level < 4 && d.quantity === 2,
  ),
);
assert.equal((await request("/api/orders", token)).length, 0);
const placed = await request("/api/chat", token, { message: "yes" });
assert.equal(placed.order.status, "PLACED");
assert.equal((await request("/api/orders", token)).length, 1);
console.log(
  JSON.stringify(
    {
      pass: true,
      quantity: quantity.text,
      swap: swap.text,
      order: placed.order.order_id,
      mcp_tools: swap.actions.map((a: any) => a.tool),
    },
    null,
    2,
  ),
);
