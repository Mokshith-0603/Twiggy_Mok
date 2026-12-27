import assert from "node:assert/strict";
if (!process.env.TEST_DATABASE_URL)
  throw new Error(
    "Set TEST_DATABASE_URL to a dedicated test Postgres database. This script creates isolated test users.",
  );
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.REQUIRE_DATABASE_URL = "true";
const { db } = await import("../server/db.js");
const { createUser, execute, profile, updatePreferences, simulateOrder } =
  await import("../server/core.js");
const address = {
  label: "Postgres concurrency test, Bengaluru",
  lat: 12.9716,
  lng: 77.5946,
};
try {
  assert.ok(db.postgres);
  const { id } = await createUser({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 10000,
    address,
  });
  await Promise.all(
    Array.from({ length: 3 }, () =>
      execute(id, "add_to_cart", { dish_id: "D0001", quantity: 1 }),
    ),
  );
  assert.equal(
    (await execute(id, "view_cart", {})).items[0].quantity,
    3,
    "Concurrent adds cannot overwrite each other",
  );
  const preview = await execute(id, "preview_order", {});
  const attempts = await Promise.allSettled([
    execute(id, "place_order", {
      confirmation_id: preview.confirmation_id,
      confirmed: true,
    }),
    execute(id, "place_order", {
      confirmation_id: preview.confirmation_id,
      confirmed: true,
    }),
  ]);
  assert.equal(
    attempts.filter((r) => r.status === "fulfilled").length,
    1,
    "Concurrent confirmation reuse must create only one order",
  );
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM orders WHERE user_id=?").get(id))
      .n,
    1,
  );
  await Promise.all([
    updatePreferences(id, { allergens: ["soy"] }),
    updatePreferences(id, { allergens: ["peanuts"] }),
  ]);
  assert.deepEqual((await profile(id)).allergens.sort(), ["peanuts", "soy"]);
  await execute(id, "add_to_cart", { dish_id: "D0001", quantity: 7 });
  const high = await execute(id, "preview_order", {});
  assert.ok(high.total > 2000);
  await assert.rejects(() =>
    execute(id, "place_order", {
      confirmation_id: high.confirmation_id,
      confirmed: true,
    }),
  );
  const order = await execute(id, "place_order", {
    confirmation_id: high.confirmation_id,
    confirmed: true,
    additional_confirmation: true,
  });
  const stale = await db
    .prepare("SELECT * FROM orders WHERE id=?")
    .get(order.order_id);
  await execute(id, "cancel_order", { order_id: order.order_id });
  assert.equal(
    (await simulateOrder(stale, stale.created + 120000)).status,
    "CANCELLED",
    "A stale simulator snapshot cannot revive a cancelled order",
  );
  await execute(id, "add_to_cart", { dish_id: "D0001" });
  const before = await execute(id, "view_cart", {});
  await assert.rejects(() =>
    db.transaction(async () => {
      await db.lockUser(id);
      await execute(id, "add_to_cart", { dish_id: "D0001", quantity: 30 });
    })(),
  );
  assert.equal(
    (await execute(id, "view_cart", {})).total,
    before.total,
    "Nested transaction failures must roll back",
  );
  console.log(
    "PASS: real PostgreSQL concurrent cart updates, single-use confirmation race, profile merges, high-value confirmation, cancellation race, and nested transaction rollback.",
  );
} finally {
  await db.close();
}
