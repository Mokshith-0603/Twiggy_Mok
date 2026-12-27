import { randomBytes, randomUUID, createHash } from "node:crypto";
import { db, restaurants, dishes } from "./db.js";
import {
  schemas,
  profileSchema,
  profilePatchSchema,
  restaurantOutput,
  ToolName,
} from "./contracts.js";
export { schemas, profileSchema, outputSchemas } from "./contracts.js";
export type { ToolName } from "./contracts.js";
export function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
export async function profile(uid: string) {
  const u = (await db
    .prepare("SELECT profile FROM users WHERE id=?")
    .get(uid)) as any;
  if (!u) fail("User not found", 401);
  return profileSchema.parse(JSON.parse(u.profile));
}
export async function createUser(
  p: unknown,
  email?: string,
  password?: string,
) {
  const parsed = profileSchema.parse(p),
    id = randomUUID();
  try {
    return await db.transaction(async () => {
      await db
        .prepare("INSERT INTO users VALUES(?,?,?,?)")
        .run(id, email || null, password || null, JSON.stringify(parsed));
      return { id, token: await issueToken(id) };
    })();
  } catch (error: any) {
    if (["23505", "SQLITE_CONSTRAINT_UNIQUE"].includes(error.code))
      fail("Email is already registered", 409);
    throw error;
  }
}
export async function issueToken(id: string) {
  const token = randomBytes(32).toString("hex");
  await db
    .prepare("INSERT INTO tokens VALUES(?,?,?)")
    .run(
      createHash("sha256").update(token).digest("hex"),
      id,
      Date.now() + 7 * 86400000,
    );
  return token;
}
export async function authenticate(token: string) {
  const r = (await db
    .prepare("SELECT user_id FROM tokens WHERE token=? AND expires>?")
    .get(createHash("sha256").update(token).digest("hex"), Date.now())) as any;
  if (!r) fail("Invalid or expired bearer token", 401);
  return r.user_id as string;
}
export function norm(s: string) {
  const n = s.toLowerCase().trim().replace(/[ -]/g, "_");
  return (
    (
      {
        peanuts: "peanut",
        groundnut: "peanut",
        groundnuts: "peanut",
        tree_nuts: "tree_nut",
        cashew: "tree_nut",
        cashews: "tree_nut",
        almond: "tree_nut",
        almonds: "tree_nut",
        walnut: "tree_nut",
        walnuts: "tree_nut",
        dairy: "milk",
        lactose: "milk",
        eggs: "egg",
        soya: "soy",
        wheat: "gluten",
        prawn: "shellfish",
        prawns: "shellfish",
        shrimp: "shellfish",
      } as Record<string, string>
    )[n] || n
  );
}
export function safety(d: any, p: any) {
  if (p.diet === "veg" && d.veg_type !== "veg") return "Vegetarian restriction";
  if (
    ["egg", "eggetarian"].includes(p.diet) &&
    !["egg", "veg"].includes(d.veg_type)
  )
    return "Eggetarian restriction";
  if (p.diet === "jain" && (d.veg_type !== "veg" || !d.jain_friendly))
    return "Jain restriction";
  if (p.diet === "vegan")
    return "Vegan suitability is not verified by this dataset";
  if (p.allergens.length && !Array.isArray(d.allergens))
    return "Allergen information is unknown";
  const unknown = p.allergens.find(
    (a: string) =>
      ![
        "gluten",
        "tree_nut",
        "peanut",
        "soy",
        "milk",
        "egg",
        "shellfish",
      ].includes(norm(a)),
  );
  if (unknown) return `Dataset does not verify ${unknown} allergens`;
  const conflict = p.allergens.find((a: string) =>
    (d.allergens || []).map(norm).includes(norm(a)),
  );
  return conflict ? `Contains ${conflict}` : null;
}
export async function invalidate(uid: string) {
  await db.prepare("DELETE FROM confirmations WHERE user_id=?").run(uid);
  await db.prepare("DELETE FROM chat_pending WHERE user_id=?").run(uid);
}
export async function cart(uid: string) {
  const all = await dishes();
  const items = (
    (await db
      .prepare(
        "SELECT dish_id,quantity FROM carts WHERE user_id=? ORDER BY dish_id",
      )
      .all(uid)) as any[]
  ).map((r) => ({
    ...all.find((d) => d.id === r.dish_id),
    quantity: r.quantity,
  }));
  const subtotal = items.reduce((s, d) => s + d.price * d.quantity, 0);
  return {
    items,
    subtotal,
    delivery_fee: 0,
    total: subtotal,
    currency: "INR",
    allergen_notice:
      "Dataset allergen declarations are not a cross-contact guarantee. Contact the restaurant for severe allergies.",
    profile: await profile(uid),
  };
}
export async function validateCart(uid: string) {
  const c = await cart(uid),
    p = await profile(uid);
  if (!c.items.length) fail("Your cart is empty");
  for (const d of c.items) {
    const r = (await restaurants()).find((r) => r.id === d.restaurant_id);
    if (!r?.is_open) fail("Restaurant is closed");
    if (r.city !== p.city) fail("Restaurant is outside your delivery city");
    const reason = safety(d, p);
    if (reason) fail(`${d.name}: ${reason}`);
  }
  if (c.total > p.budget)
    fail(
      `Cart exceeds your ₹${p.budget} budget. Change the budget in preferences before adding this quantity.`,
    );
  return c;
}
export function dishEta(p: any, d: any, r: any): number | null {
  if (!p.address) return null;
  const rad = (v: number) => (v * Math.PI) / 180;
  const a = Math.min(
    1,
    Math.max(
      0,
      Math.sin(rad(r.lat - p.address.lat) / 2) ** 2 +
        Math.cos(rad(r.lat)) *
          Math.cos(rad(p.address.lat)) *
          Math.sin(rad(r.lng - p.address.lng) / 2) ** 2,
    ),
  );
  return (
    d.prep_minutes +
    Math.ceil(
      ((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))) / 20) * 60,
    )
  );
}
async function eta(uid: string, items: any[]) {
  const p = await profile(uid);
  if (!p.address) return null;
  const rs = await restaurants();
  return Math.max(
    ...items.map((d) =>
      dishEta(
        p,
        d,
        rs.find((r) => r.id === d.restaurant_id),
      )!,
    ),
  );
}
function menuDish(d: any, r: any, p: any) {
  return {
    ...d,
    restriction: safety(d, p),
    orderable:
      r.is_open && r.city === p.city && !safety(d, p) && d.price <= p.budget,
    eta_minutes: dishEta(p, d, r),
  };
}
function matches(d: any, a: any, p: any, r: any) {
  return (
    (!a.max_price || d.price <= a.max_price) &&
    (a.min_spice === undefined || d.spice_level >= a.min_spice) &&
    (a.max_spice === undefined || d.spice_level <= a.max_spice) &&
    (!a.min_rating || d.rating >= a.min_rating) &&
    (!a.max_eta_minutes || dishEta(p, d, r)! <= a.max_eta_minutes)
  );
}
export async function updatePreferences(uid: string, input: any) {
  const patch = profilePatchSchema.parse(input);
  return await db.transaction(async () => {
    await db.lockUser(uid);
    const previous = await profile(uid);
    if (
      patch.diet &&
      patch.diet !== previous.diet &&
      previous.diet !== "nonveg"
    )
      fail(
        "Existing dietary restrictions can only be relaxed in user preferences.",
      );
    if (patch.budget && patch.budget > previous.budget)
      fail("Raise your budget explicitly in user preferences.");
    const p = profileSchema.parse({
      ...previous,
      ...patch,
      allergens: [
        ...new Set([...previous.allergens, ...(patch.allergens || [])]),
      ],
    });
    await db
      .prepare("UPDATE users SET profile=? WHERE id=?")
      .run(JSON.stringify(p), uid);
    await invalidate(uid);
    return p;
  })();
}
export async function simulateOrder(o: any, now = Date.now()) {
  const data = JSON.parse(o.data);
  const elapsed = (now - o.created) / 60000;
  const duration = Math.max(3, data.eta_minutes || 30);
  let status = ["CANCELLED", "cancelled"].includes(o.status)
    ? "CANCELLED"
    : elapsed >= duration
      ? "DELIVERED"
      : elapsed >= duration * 0.6
        ? "OUT_FOR_DELIVERY"
        : elapsed >= 1
          ? "PREPARING"
          : elapsed >= 0.25
            ? "ACCEPTED"
            : "PLACED";
  if (status !== o.status) {
    const updated = await db
      .prepare(
        "UPDATE orders SET status=? WHERE id=? AND status NOT IN ('CANCELLED','cancelled')",
      )
      .run(status, o.id);
    if (!updated.changes) {
      const fresh = await db
        .prepare("SELECT status FROM orders WHERE id=?")
        .get(o.id);
      if (fresh && ["CANCELLED", "cancelled"].includes(fresh.status))
        status = "CANCELLED";
    }
  }
  return {
    order_id: o.id,
    ...data,
    profile: data.profile || (await profile(o.user_id)),
    status,
    created_at: new Date(o.created).toISOString(),
    tracking_mode:
      "Time-based hackathon simulation; no live courier integration",
  };
}
let ticking = false;
export async function tickOrders() {
  if (ticking) return;
  ticking = true;
  try {
    for (const o of await db
      .prepare(
        "SELECT * FROM orders WHERE status NOT IN ('DELIVERED','CANCELLED','cancelled')",
      )
      .all())
      await simulateOrder(o);
  } finally {
    ticking = false;
  }
}
export async function execute(
  uid: string,
  name: ToolName,
  input: unknown,
): Promise<any> {
  if (!(name in schemas)) fail("Unknown commerce tool");
  const a: any = schemas[name].parse(input),
    p = await profile(uid);
  const rs = await restaurants(),
    ds = await dishes();
  if (
    ["search_restaurants", "get_menu"].includes(name) &&
    a.max_eta_minutes &&
    !p.address
  )
    fail(
      "A delivery address with latitude and longitude is required to filter delivery ETA.",
    );
  if (name === "search_restaurants") {
    const candidates = rs
      .filter(
        (r) =>
          r.city === (a.city || p.city) &&
          r.is_open &&
          (!a.cuisine ||
            r.cuisine.toLowerCase().includes(a.cuisine.toLowerCase())) &&
          (!a.min_rating || r.rating >= a.min_rating),
      )
      .map((r) => {
        const eligible = ds.filter(
          (d) =>
            d.restaurant_id === r.id &&
            !safety(d, p) &&
            !safety(d, { ...p, diet: a.diet || p.diet }) &&
            d.price <= p.budget &&
            matches(d, a, p, r),
        );
        const broad =
          !a.query ||
          `${r.name} ${r.cuisine}`
            .toLowerCase()
            .includes(a.query.toLowerCase());
        const matching = eligible.filter(
          (d) => broad || d.name.toLowerCase().includes(a.query.toLowerCase()),
        );
        return {
          ...restaurantOutput.parse(r),
          eta_minutes:
            matching.length && p.address
              ? Math.min(...matching.map((d) => dishEta(p, d, r)!))
              : null,
          matching_dishes: matching
            .sort((a, b) => b.rating - a.rating)
            .slice(0, 3)
            .map((d) => menuDish(d, r, p)),
        };
      })
      .filter((r) => r.matching_dishes.length > 0);
    return {
      restaurants: candidates,
      allergen_notice: (await cart(uid)).allergen_notice,
    };
  }
  if (name === "get_menu") {
    const r = rs.find((r) => r.id === a.restaurant_id);
    if (!r) fail("Restaurant not found", 404);
    return {
      restaurant: restaurantOutput.parse(r),
      dishes: ds
        .filter(
          (d) =>
            d.restaurant_id === r.id &&
            (!a.query ||
              d.name.toLowerCase().includes(a.query.toLowerCase())) &&
            matches(d, a, p, r),
        )
        .map((d) => menuDish(d, r, p)),
    };
  }
  if (name === "view_cart") return await cart(uid);
  if (name === "add_to_cart")
    return await db.transaction(async () => {
      await db.lockUser(uid);
      const p = await profile(uid);
      const d = ds.find((d) => d.id === a.dish_id);
      if (!d) fail("Dish not found", 404);
      const old = (await db
        .prepare("SELECT quantity FROM carts WHERE user_id=? AND dish_id=?")
        .get(uid, d.id)) as any;
      if (a.mode === "remove" || (a.mode === "set" && a.quantity === 0)) {
        await db
          .prepare("DELETE FROM carts WHERE user_id=? AND dish_id=?")
          .run(uid, d.id);
        await invalidate(uid);
        return await cart(uid);
      }
      const r = rs.find((r) => r.id === d.restaurant_id);
      if (!r.is_open) fail("Restaurant is closed");
      if (r.city !== p.city) fail("Restaurant is outside your delivery city");
      const reason = safety(d, p);
      if (reason) fail(reason);
      if (a.quantity < 1) fail("Positive quantity required");
      let quantity =
        a.mode === "increment" ? (old?.quantity || 0) + a.quantity : a.quantity;
      if (quantity > 30) fail("Maximum quantity is 30");
      if (a.mode === "replace") {
        if (!a.replace_dish_id) fail("replace_dish_id is required for a swap");
        const previous = await db
          .prepare("SELECT quantity FROM carts WHERE user_id=? AND dish_id=?")
          .get(uid, a.replace_dish_id);
        if (!previous) fail("The dish to replace is not in your cart");
        await db
          .prepare("DELETE FROM carts WHERE user_id=? AND dish_id=?")
          .run(uid, a.replace_dish_id);
        if (a.replace_dish_id !== d.id) quantity += old?.quantity || 0;
        if (quantity > 30) fail("Maximum quantity is 30");
      }
      await db
        .prepare(
          "INSERT INTO carts VALUES(?,?,?) ON CONFLICT(user_id,dish_id) DO UPDATE SET quantity=excluded.quantity",
        )
        .run(uid, d.id, quantity);
      await invalidate(uid);
      await validateCart(uid);
      return await cart(uid);
    })();
  if (name === "preview_order")
    return await db.transaction(async () => {
      await db.lockUser(uid);
      const p = await profile(uid);
      if (a.delivery_address) {
        p.address = a.delivery_address;
        await db
          .prepare("UPDATE users SET profile=? WHERE id=?")
          .run(JSON.stringify(p), uid);
      }
      const c = await validateCart(uid);
      await invalidate(uid);
      const id = randomBytes(32).toString("hex"),
        expires = Date.now() + 300000;
      await db
        .prepare(
          "INSERT INTO confirmations(id,user_id,snapshot,total,expires) VALUES(?,?,?,?,?)",
        )
        .run(id, uid, JSON.stringify(c), c.total, expires);
      return {
        ...c,
        confirmation_id: id,
        expires_at: new Date(expires).toISOString(),
        requires_additional_confirmation: c.total > 2000,
        eta_minutes: await eta(uid, c.items),
        address_required: !p.address,
      };
    })();
  if (name === "place_order")
    return await db.transaction(async () => {
      await db.lockUser(uid);
      const p = await profile(uid);
      const c = await validateCart(uid);
      const conf = (await db
        .prepare("SELECT * FROM confirmations WHERE id=? AND user_id=?")
        .get(a.confirmation_id, uid)) as any;
      if (
        !conf ||
        conf.used ||
        conf.expires <= Date.now() ||
        conf.snapshot !== JSON.stringify(c) ||
        conf.total !== c.total
      )
        fail("Confirmation is invalid, expired, used, or the cart changed");
      if (c.total > 2000 && a.additional_confirmation !== true)
        fail("Orders above ₹2,000 require additional explicit confirmation");
      if (!p.address)
        fail("Set a delivery address and coordinates before ordering");
      const id = `TG-${randomUUID().toUpperCase()}`,
        created = Date.now(),
        data = {
          ...c,
          address: p.address,
          eta_minutes: await eta(uid, c.items),
        };
      await db
        .prepare("INSERT INTO orders VALUES(?,?,?,?,?)")
        .run(id, uid, JSON.stringify(data), created, "PLACED");
      await db
        .prepare("UPDATE confirmations SET used=1 WHERE id=?")
        .run(conf.id);
      await db.prepare("DELETE FROM carts WHERE user_id=?").run(uid);
      await db.prepare("DELETE FROM chat_pending WHERE user_id=?").run(uid);
      return await simulateOrder({
        id,
        data: JSON.stringify(data),
        created,
        status: "PLACED",
      });
    })();
  const o = (await db
    .prepare("SELECT * FROM orders WHERE id=? AND user_id=?")
    .get(a.order_id, uid)) as any;
  if (!o) fail("Order not found", 404);
  const tracked = await simulateOrder(o);
  if (name === "cancel_order") {
    return await db.transaction(async () => {
      await db.lockUser(uid);
      const fresh = await db
        .prepare("SELECT * FROM orders WHERE id=? AND user_id=?")
        .get(o.id, uid);
      const tracked = await simulateOrder(fresh);
      if (!["PLACED", "ACCEPTED", "PREPARING"].includes(tracked.status))
        fail("Order can no longer be cancelled");
      await db
        .prepare(
          "UPDATE orders SET status='CANCELLED' WHERE id=? AND user_id=?",
        )
        .run(o.id, uid);
      return { order_id: o.id, status: "CANCELLED" };
    })();
  }
  return tracked;
}
