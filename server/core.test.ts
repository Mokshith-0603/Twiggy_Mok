import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
process.env.DATABASE_PATH = `data/test-${randomUUID()}.sqlite`;
const { db, restaurants, dishes } = await import("./db.js");
const { createUser, execute, profile, authenticate, safety, invalidate } =
  await import("./core.js");
const addr = {
  label: "Hackathon venue, Bengaluru",
  lat: 12.9716,
  lng: 77.5946,
};
const user = (p: any = {}) =>
  createUser({
    city: "Bengaluru",
    diet: "nonveg",
    allergens: [],
    address: addr,
    ...p,
  }).id;
test("exact original dataset imported including intents", () => {
  assert.equal(restaurants().length, 120);
  assert.equal(dishes().length, 3000);
  assert.equal(
    (db.prepare("SELECT count(*) n FROM intents").get() as any).n,
    40,
  );
  assert.equal(
    execute(user(), "get_menu", { restaurant_id: "R001" }).dishes.length,
    25,
  );
});
test("fresh isolated users and hashed bearer tokens", () => {
  const a = createUser({}),
    b = createUser({});
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.token, b.token);
  assert.equal(authenticate(a.token), a.id);
  assert.throws(() => authenticate("invalid"));
  assert.equal(
    db.prepare("SELECT * FROM tokens WHERE token=?").get(a.token),
    undefined,
  );
});
test("diet, Jain, aliases, unknown data and vegan fail closed", () => {
  assert.ok(
    safety(
      { veg_type: "nonveg", allergens: [] },
      { diet: "veg", allergens: [] },
    ),
  );
  assert.ok(
    safety(
      { veg_type: "veg", jain_friendly: false, allergens: [] },
      { diet: "jain", allergens: [] },
    ),
  );
  assert.ok(
    safety(
      { veg_type: "veg", allergens: ["dairy"] },
      { diet: "veg", allergens: ["milk"] },
    ),
  );
  assert.ok(
    safety(
      { veg_type: "veg", allergens: ["peanut"] },
      { diet: "veg", allergens: ["peanuts"] },
    ),
  );
  assert.ok(
    safety({ veg_type: "veg" }, { diet: "veg", allergens: ["peanut"] }),
  );
  assert.ok(
    safety(
      { veg_type: "veg", allergens: [] },
      { diet: "vegan", allergens: [] },
    ),
  );
});
test("search and add enforce city, availability, diet, and allergen rules", () => {
  const uid = user({ diet: "veg", allergens: ["peanuts"] });
  const found = execute(uid, "search_restaurants", {});
  assert.ok(
    found.restaurants.every((r: any) => r.city === "Bengaluru" && r.is_open),
  );
  const nonveg = dishes().find(
    (d) => d.restaurant_id === "R001" && d.veg_type === "nonveg",
  );
  assert.throws(() => execute(uid, "add_to_cart", { dish_id: nonveg.id }));
  const closed = restaurants().find((r) => !r.is_open);
  assert.throws(() =>
    execute(uid, "add_to_cart", {
      dish_id: dishes().find((d) => d.restaurant_id === closed.id).id,
    }),
  );
  const other = dishes().find((d) => d.restaurant_id === "R002");
  assert.throws(() => execute(uid, "add_to_cart", { dish_id: other.id }));
});
test("cart quantities, totals and cross-user isolation", () => {
  const a = user(),
    b = user();
  const c = execute(a, "add_to_cart", { dish_id: "D0001", quantity: 2 });
  assert.equal(c.total, 686);
  assert.equal(execute(b, "view_cart", {}).items.length, 0);
  assert.throws(() =>
    execute(a, "add_to_cart", { dish_id: "D0001", quantity: -2 }),
  );
  assert.throws(() =>
    execute(a, "add_to_cart", { dish_id: "D0001", quantity: 40 }),
  );
});
test("budget violations roll back cart writes", () => {
  const uid = user({ budget: 100 });
  assert.throws(() =>
    execute(uid, "add_to_cart", { dish_id: "D0001", quantity: 1 }),
  );
  assert.equal(execute(uid, "view_cart", {}).total, 0);
});
test("confirmation rejects missing consent, foreign users, mutation, expiry and replay", () => {
  const uid = user();
  execute(uid, "add_to_cart", { dish_id: "D0001" });
  const p = execute(uid, "preview_order", {});
  assert.throws(() =>
    execute(uid, "place_order", { confirmation_id: p.confirmation_id }),
  );
  assert.throws(() =>
    execute(user(), "place_order", {
      confirmation_id: p.confirmation_id,
      confirmed: true,
    }),
  );
  execute(uid, "add_to_cart", { dish_id: "D0001" });
  assert.throws(() =>
    execute(uid, "place_order", {
      confirmation_id: p.confirmation_id,
      confirmed: true,
    }),
  );
  const expired = execute(uid, "preview_order", {});
  db.prepare("UPDATE confirmations SET expires=0 WHERE id=?").run(
    expired.confirmation_id,
  );
  assert.throws(() =>
    execute(uid, "place_order", {
      confirmation_id: expired.confirmation_id,
      confirmed: true,
    }),
  );
  const valid = execute(uid, "preview_order", {});
  const o = execute(uid, "place_order", {
    confirmation_id: valid.confirmation_id,
    confirmed: true,
  });
  assert.equal(o.total, 686);
  assert.throws(() =>
    execute(uid, "place_order", {
      confirmation_id: valid.confirmation_id,
      confirmed: true,
    }),
  );
  assert.equal(
    execute(uid, "track_order", { order_id: o.order_id }).status,
    "confirmed",
  );
  assert.throws(() => execute(user(), "track_order", { order_id: o.order_id }));
  assert.equal(
    execute(uid, "cancel_order", { order_id: o.order_id }).status,
    "cancelled",
  );
});
test("large orders need a separate additional confirmation", () => {
  const uid = user();
  execute(uid, "add_to_cart", { dish_id: "D0001", quantity: 7 });
  const p = execute(uid, "preview_order", {});
  assert.ok(p.total > 2000);
  assert.equal(p.requires_additional_confirmation, true);
  assert.throws(() =>
    execute(uid, "place_order", {
      confirmation_id: p.confirmation_id,
      confirmed: true,
    }),
  );
  assert.ok(
    execute(uid, "place_order", {
      confirmation_id: p.confirmation_id,
      confirmed: true,
      additional_confirmation: true,
    }).order_id,
  );
});
test("missing address cannot place; changed preferences revalidate cart", () => {
  const uid = createUser({}).id;
  execute(uid, "add_to_cart", { dish_id: "D0001" });
  const p = execute(uid, "preview_order", {});
  assert.equal(p.address_required, true);
  assert.throws(() =>
    execute(uid, "place_order", {
      confirmation_id: p.confirmation_id,
      confirmed: true,
    }),
  );
  db.prepare("UPDATE users SET profile=? WHERE id=?").run(
    JSON.stringify({ ...profile(uid), diet: "vegan", address: addr }),
    uid,
  );
  invalidate(uid);
  assert.throws(() => execute(uid, "preview_order", {}));
});
test("delivery status advances and late cancellation is blocked", () => {
  const uid = user();
  execute(uid, "add_to_cart", { dish_id: "D0001" });
  const p = execute(uid, "preview_order", {});
  const o = execute(uid, "place_order", {
    confirmation_id: p.confirmation_id,
    confirmed: true,
  });
  db.prepare("UPDATE orders SET created=? WHERE id=?").run(
    Date.now() - 86400000,
    o.order_id,
  );
  assert.equal(
    execute(uid, "track_order", { order_id: o.order_id }).status,
    "delivered",
  );
  assert.throws(() => execute(uid, "cancel_order", { order_id: o.order_id }));
});
after(() => {
  db.close();
  for (const suffix of ["", "-wal", "-shm"])
    try {
      unlinkSync(process.env.DATABASE_PATH! + suffix);
    } catch {}
});
