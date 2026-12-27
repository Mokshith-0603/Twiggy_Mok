import { test, expect } from "@playwright/test";
test("landing, signup, real menu, cart, confirmation and tracking", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByText("Your cravings.")).toBeVisible();
  await expect
    .poll(() =>
      page.locator(".hero-food").evaluate((img: any) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({
    path: "data/test-artifacts/landing-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Meet your Genie" }).click();
  await page
    .getByLabel("Email address")
    .fill(`browser-${Date.now()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("Hackathon-test-123");
  await page.getByRole("button", { name: "Create your account" }).click();
  await expect(page.getByText("What sounds good today?")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".restaurant-image img")
        .first()
        .evaluate((img: any) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.screenshot({
    path: "data/test-artifacts/dashboard-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Your preferences" }).click();
  await page
    .getByLabel("Delivery address", { exact: true })
    .fill("Hackathon venue, MG Road, Bengaluru");
  await page.getByLabel("Latitude", { exact: true }).fill("12.9716");
  await page.getByLabel("Longitude", { exact: true }).fill("77.5946");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await page.getByRole("button", { name: "Explore", exact: true }).click();
  await page
    .getByRole("button")
    .filter({
      has: page.getByRole("heading", { name: "Chaat Hub 1", exact: true }),
    })
    .click();
  const dish = page.locator(".dish-card").filter({
    has: page.getByRole("heading", {
      name: "Mysore Masala Dosa",
      exact: true,
    }),
  });
  await expect(dish.getByText("₹343", { exact: true })).toBeVisible();
  await dish.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Open cart" }).click();
  await page.getByRole("button", { name: "Generate order preview" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm & place order · ₹343" }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Confirm & place order · ₹343" })
    .click();
  await expect(
    page
      .locator(".order-card")
      .first()
      .getByRole("heading", { name: "PLACED", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".order-card").first()).toContainText(
    "1 × Mysore Masala Dosa",
  );
  await page.reload();
  await page.getByRole("button", { name: "My orders", exact: true }).click();
  await expect(page.locator(".order-card")).toHaveCount(1);
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(
    page
      .locator(".order-card")
      .getByRole("heading", { name: "CANCELLED", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  await page.screenshot({
    path: "data/test-artifacts/orders-desktop.png",
    fullPage: true,
  });
});
test("mobile landing and dashboard fit viewport", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("Your cravings.")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "data/test-artifacts/landing-mobile.png",
    fullPage: true,
  });
  const r = await request.post("http://localhost:3001/api/eval/token", {
    data: {
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 500,
    },
  });
  const { token } = await r.json();
  await page.evaluate((t) => localStorage.setItem("twiggy-token", t), token);
  await page.reload();
  await expect(page.getByText("What sounds good today?")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: "data/test-artifacts/dashboard-mobile.png",
    fullPage: true,
  });
});
test("streamed MCP trace, quantity edit and chat yes place a low-value order", async ({
  page,
  request,
}) => {
  const r = await request.post("http://localhost:3001/api/eval/token", {
    data: {
      diet: "eggetarian",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 1500,
    },
  });
  const { token } = await r.json();
  const headers = { Authorization: `Bearer ${token}` };
  await request.patch("http://localhost:3001/api/me", {
    headers,
    data: {
      address: {
        label: "Browser streaming test, Bengaluru",
        lat: 12.9716,
        lng: 77.5946,
      },
    },
  });
  await request.post("http://localhost:3001/api/tools/add_to_cart", {
    headers,
    data: { dish_id: "D0001" },
  });
  await page.goto("/");
  await page.evaluate((t) => localStorage.setItem("twiggy-token", t), token);
  await page.reload();
  await expect(page.locator(".bag")).toContainText("₹343");
  await page
    .getByRole("textbox", { name: "Message Genie" })
    .fill("make it two");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".chat-preview")).toContainText("₹686");
  await expect(page.locator(".tool-trace").first()).toBeVisible();
  const before = await request.get("http://localhost:3001/api/orders", {
    headers,
  });
  expect(await before.json()).toHaveLength(0);
  await page.getByRole("button", { name: "Yes, confirm this order" }).click();
  await expect(page.locator(".message.assistant").last()).toContainText(
    "is PLACED",
  );
  await expect(page.locator(".chat-preview")).toHaveCount(0);
  const after = await request.get("http://localhost:3001/api/orders", {
    headers,
  });
  expect((await after.json())[0].total).toBe(686);
  await page.screenshot({
    path: "data/test-artifacts/streaming-mcp-chat.png",
    fullPage: true,
  });
});
test("high-value chat orders require two separate yes messages", async ({
  page,
  request,
}) => {
  const r = await request.post("http://localhost:3001/api/eval/token", {
    data: { diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 },
  });
  const { token } = await r.json();
  const headers = { Authorization: `Bearer ${token}` };
  await request.patch("http://localhost:3001/api/me", {
    headers,
    data: {
      address: {
        label: "High-value chat test, Bengaluru",
        lat: 12.9716,
        lng: 77.5946,
      },
    },
  });
  await request.post("http://localhost:3001/api/tools/add_to_cart", {
    headers,
    data: { dish_id: "D0001", quantity: 7 },
  });
  await page.goto("/");
  await page.evaluate((t) => localStorage.setItem("twiggy-token", t), token);
  await page.reload();
  await page.getByRole("textbox", { name: "Message Genie" }).fill("make it 7");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".chat-preview")).toContainText("₹2,401");
  await page.getByRole("button", { name: "Yes, confirm this order" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm again: order above ₹2,000" }),
  ).toBeVisible();
  expect(
    await (
      await request.get("http://localhost:3001/api/orders", { headers })
    ).json(),
  ).toHaveLength(0);
  await page
    .getByRole("button", { name: "Confirm again: order above ₹2,000" })
    .click();
  await expect(page.locator(".message.assistant").last()).toContainText(
    "is PLACED",
  );
  expect(
    (
      await (
        await request.get("http://localhost:3001/api/orders", { headers })
      ).json()
    )[0].total,
  ).toBe(2401);
});
