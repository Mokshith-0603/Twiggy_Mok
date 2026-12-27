import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const base = process.env.API_URL || "http://localhost:3001";
const intents = JSON.parse(
  readFileSync("data/source/twiggy_genie_v1/intents.json", "utf8"),
);
const results: any[] = [];
for (const intent of intents.slice(0, 25)) {
  const tokenResponse = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(intent.profile),
  });
  assert.equal(tokenResponse.status, 200);
  const { token } = (await tokenResponse.json()) as any;
  const client = new Client({ name: "twiggy-eval", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(
      new URL(process.env.MCP_URL || "http://localhost:3002/mcp"),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
    ),
  );
  const call = async (name: string, args: any = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    if (r.isError) throw new Error(r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  try {
    assert.equal((await client.listTools()).tools.length, 8);
    const search = await call("search_restaurants", {});
    for (const r of search.restaurants) {
      assert.equal(r.city, intent.profile.city);
      assert.ok(r.is_open);
    }
    const cart = await call("view_cart");
    assert.equal(cart.items.length, 0);
    let checked = 0;
    for (const r of search.restaurants.slice(0, 3)) {
      const menu = await call("get_menu", { restaurant_id: r.id });
      for (const d of menu.dishes.filter((d: any) => d.orderable)) {
        if (intent.profile.diet === "veg") assert.equal(d.veg_type, "veg");
        if (intent.profile.diet === "jain")
          assert.ok(d.veg_type === "veg" && d.jain_friendly);
        const norm = (s: string) =>
          s.replace("peanuts", "peanut").replace("dairy", "milk");
        assert.ok(
          !intent.profile.allergens.some((a: string) =>
            d.allergens.map(norm).includes(norm(a)),
          ),
        );
        checked++;
      }
    }
    let ai: any = {
      skipped:
        "No --ai flag. This run verifies profile constraints over real MCP, not natural-language understanding.",
    };
    if (process.argv.includes("--ai")) {
      const response = await fetch(base + "/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: intent.text }),
      });
      ai = { status: response.status, ...((await response.json()) as any) };
      assert.equal(response.status, 200);
    }
    results.push({
      id: intent.id,
      status: "pass",
      checked_dishes: checked,
      request: intent.text,
      ai,
    });
    console.log(
      `Intent ${intent.id}: profile/MCP PASS${process.argv.includes("--ai") ? " (AI response recorded; semantic review required)" : ""}`,
    );
  } catch (e: any) {
    results.push({ id: intent.id, status: "fail", error: e.message });
    console.error(`Intent ${intent.id}: FAIL ${e.message}`);
  } finally {
    await client.close();
  }
}
writeFileSync(
  "data/eval-results.json",
  JSON.stringify(
    {
      mode: process.argv.includes("--ai")
        ? "MCP + Gemini responses (semantic review required)"
        : "MCP profile constraints only",
      results,
    },
    null,
    2,
  ),
);
if (results.some((r) => r.status === "fail")) process.exitCode = 1;
