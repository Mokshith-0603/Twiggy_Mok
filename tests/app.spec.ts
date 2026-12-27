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
      .getByRole("heading", { name: "confirmed", exact: true }),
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
      .getByRole("heading", { name: "cancelled", exact: true }),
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
