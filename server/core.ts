import { randomBytes, randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { db, restaurants, dishes } from "./db.js";
export const profileSchema = z.object({
  diet: z.enum(["veg", "nonveg", "egg", "jain", "vegan"]).default("nonveg"),
  allergens: z.array(z.string().min(1).max(50)).max(20).default([]),
  city: z
    .enum(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"])
    .default("Bengaluru"),
  budget: z.number().positive().max(100000).optional(),
  address: z
    .object({
      label: z.string().min(5).max(500),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .optional(),
});
export function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
export function profile(uid: string) {
  const u = db.prepare("SELECT profile FROM users WHERE id=?").get(uid) as any;
  if (!u) fail("User not found", 401);
  return JSON.parse(u.profile);
}
export function createUser(p: unknown, email?: string, password?: string) {
  const id = randomUUID();
  db.prepare("INSERT INTO users VALUES(?,?,?,?)").run(
    id,
    email || null,
    password || null,
    JSON.stringify(profileSchema.parse(p)),
  );
  return { id, token: issueToken(id) };
}
export function issueToken(id: string) {
  const token = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO tokens VALUES(?,?,?)").run(
    createHash("sha256").update(token).digest("hex"),
    id,
    Date.now() + 7 * 86400000,
  );
  return token;
}
export function authenticate(token: string) {
  const r = db
    .prepare("SELECT user_id FROM tokens WHERE token=? AND expires>?")
    .get(createHash("sha256").update(token).digest("hex"), Date.now()) as any;
  if (!r) fail("Invalid or expired bearer token", 401);
  return r.user_id as string;
}
const norm = (s: string) => {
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
};
export function safety(d: any, p: any) {
  if (p.diet === "veg" && d.veg_type !== "veg") return "Vegetarian restriction";
  if (p.diet === "egg" && d.veg_type === "nonveg")
    return "Egg vegetarian restriction";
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
export const schemas = {
  search_restaurants: z.object({
    query: z.string().max(100).optional(),
    city: z.string().max(50).optional(),
    diet: z.enum(["veg", "jain", "egg", "nonveg", "vegan"]).optional(),
    max_price: z.number().positive().optional(),
    min_spice: z.number().int().min(1).max(5).optional(),
  }),
  get_menu: z.object({
    restaurant_id: z.string(),
    query: z.string().max(100).optional(),
    max_price: z.number().positive().optional(),
    min_spice: z.number().int().min(1).max(5).optional(),
  }),
  add_to_cart: z.object({
    dish_id: z.string(),
    quantity: z.number().int().min(1).max(30).default(1),
  }),
  view_cart: z.object({}),
  preview_order: z.object({
    delivery_address: profileSchema.shape.address.optional(),
  }),
  place_order: z.object({
    confirmation_id: z.string(),
    confirmed: z.literal(true),
    additional_confirmation: z.boolean().optional(),
  }),
  track_order: z.object({ order_id: z.string() }),
  cancel_order: z.object({ order_id: z.string() }),
};
export type ToolName = keyof typeof schemas;
export function cart(uid: string) {
  const items = (
    db
      .prepare(
        "SELECT dish_id,quantity FROM carts WHERE user_id=? ORDER BY dish_id",
      )
      .all(uid) as any[]
  ).map((r) => ({
    ...dishes().find((d) => d.id === r.dish_id),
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
  };
}
export function invalidate(uid: string) {
  db.prepare("DELETE FROM confirmations WHERE user_id=?").run(uid);
}
export function validateCart(uid: string) {
  const c = cart(uid),
    p = profile(uid);
  if (!c.items.length) fail("Your cart is empty");
  for (const d of c.items) {
    const r = restaurants().find((r) => r.id === d.restaurant_id);
    if (!r?.is_open) fail("Restaurant is closed");
    if (r.city !== p.city) fail("Restaurant is outside your delivery city");
    const reason = safety(d, p);
    if (reason) fail(`${d.name}: ${reason}`);
  }
  if (p.budget && c.total > p.budget)
    fail(`Cart exceeds your ₹${p.budget} budget`);
  return c;
}
function eta(uid: string, items: any[]) {
  const p = profile(uid);
  if (!p.address) return null;
  return Math.max(
    ...items.map((d) => {
      const r = restaurants().find((r) => r.id === d.restaurant_id);
      const rad = (v: number) => (v * Math.PI) / 180;
      const a =
        Math.sin(rad(r.lat - p.address.lat) / 2) ** 2 +
        Math.cos(rad(r.lat)) *
          Math.cos(rad(p.address.lat)) *
          Math.sin(rad(r.lng - p.address.lng) / 2) ** 2;
      return (
        d.prep_minutes +
        Math.ceil(
          ((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))) / 20) * 60,
        )
      );
    }),
  );
}
export function execute(uid: string, name: ToolName, input: unknown): any {
  const a: any = schemas[name].parse(input);
  const p = profile(uid);
  if (name === "search_restaurants") {
    const eligible = dishes().filter(
      (d) =>
        !safety(d, p) &&
        !safety(d, { ...p, diet: a.diet || p.diet }) &&
        (!a.max_price || d.price <= a.max_price) &&
        (!p.budget || d.price <= p.budget) &&
        (!a.min_spice || d.spice_level >= a.min_spice),
    );
    return {
      restaurants: restaurants().filter(
        (r) =>
          r.city === (a.city || p.city) &&
          r.is_open &&
          eligible.some((d) => d.restaurant_id === r.id) &&
          (!a.query ||
            `${r.name} ${r.cuisine}`
              .toLowerCase()
              .includes(a.query.toLowerCase()) ||
            eligible.some(
              (d) =>
                d.restaurant_id === r.id &&
                d.name.toLowerCase().includes(a.query.toLowerCase()),
            )),
      ),
      allergen_notice: cart(uid).allergen_notice,
    };
  }
  if (name === "get_menu") {
    const r = restaurants().find((r) => r.id === a.restaurant_id);
    if (!r) fail("Restaurant not found", 404);
    return {
      restaurant: r,
      dishes: dishes()
        .filter(
          (d) =>
            d.restaurant_id === r.id &&
            (!a.query ||
              d.name.toLowerCase().includes(a.query.toLowerCase())) &&
            (!a.max_price || d.price <= a.max_price) &&
            (!a.min_spice || d.spice_level >= a.min_spice),
        )
        .map((d) => ({
          ...d,
          restriction: safety(d, p),
          orderable: r.is_open && r.city === p.city && !safety(d, p),
        })),
    };
  }
  if (name === "view_cart") return cart(uid);
  if (name === "add_to_cart")
    return db.transaction(() => {
      const d = dishes().find((d) => d.id === a.dish_id);
      if (!d) fail("Dish not found", 404);
      const r = restaurants().find((r) => r.id === d.restaurant_id);
      if (!r.is_open) fail("Restaurant is closed");
      if (r.city !== p.city) fail("Restaurant is outside your delivery city");
      const reason = safety(d, p);
      if (reason) fail(reason);
      const old = db
        .prepare("SELECT quantity FROM carts WHERE user_id=? AND dish_id=?")
        .get(uid, d.id) as any;
      const quantity = (old?.quantity || 0) + a.quantity;
      if (quantity > 30) fail("Maximum quantity is 30");
      db.prepare(
        "INSERT INTO carts VALUES(?,?,?) ON CONFLICT(user_id,dish_id) DO UPDATE SET quantity=excluded.quantity",
      ).run(uid, d.id, quantity);
      invalidate(uid);
      validateCart(uid);
      return cart(uid);
    })();
  if (name === "preview_order")
    return db.transaction(() => {
      if (a.delivery_address) {
        p.address = a.delivery_address;
        db.prepare("UPDATE users SET profile=? WHERE id=?").run(
          JSON.stringify(p),
          uid,
        );
      }
      const c = validateCart(uid);
      invalidate(uid);
      const id = randomBytes(32).toString("hex"),
        expires = Date.now() + 5 * 60000;
      db.prepare(
        "INSERT INTO confirmations(id,user_id,snapshot,total,expires) VALUES(?,?,?,?,?)",
      ).run(id, uid, JSON.stringify(c), c.total, expires);
      return {
        ...c,
        confirmation_id: id,
        expires_at: new Date(expires).toISOString(),
        requires_additional_confirmation: c.total > 2000,
        eta_minutes: eta(uid, c.items),
        address_required: !p.address,
      };
    })();
  if (name === "place_order")
    return db.transaction(() => {
      const c = validateCart(uid);
      const conf = db
        .prepare("SELECT * FROM confirmations WHERE id=? AND user_id=?")
        .get(a.confirmation_id, uid) as any;
      if (
        !conf ||
        conf.used ||
        conf.expires < Date.now() ||
        conf.snapshot !== JSON.stringify(c) ||
        conf.total !== c.total
      )
        fail("Confirmation is invalid, expired, used, or the cart changed");
      if (c.total > 2000 && a.additional_confirmation !== true)
        fail("Orders above ₹2,000 require additional explicit confirmation");
      if (!p.address)
        fail("Set a delivery address and coordinates before ordering");
      const id = `TG-${randomUUID().slice(0, 8).toUpperCase()}`,
        data = { ...c, address: p.address, eta_minutes: eta(uid, c.items) };
      db.prepare("INSERT INTO orders VALUES(?,?,?,?,?)").run(
        id,
        uid,
        JSON.stringify(data),
        Date.now(),
        "confirmed",
      );
      db.prepare("UPDATE confirmations SET used=1 WHERE id=?").run(conf.id);
      db.prepare("DELETE FROM carts WHERE user_id=?").run(uid);
      return { order_id: id, ...data, status: "confirmed" };
    })();
  const o = db
    .prepare("SELECT * FROM orders WHERE id=? AND user_id=?")
    .get(a.order_id, uid) as any;
  if (!o) fail("Order not found", 404);
  const data = JSON.parse(o.data);
  const elapsed = (Date.now() - o.created) / 60000;
  const status =
    o.status === "cancelled"
      ? "cancelled"
      : elapsed >= data.eta_minutes
        ? "delivered"
        : elapsed >= data.eta_minutes * 0.6
          ? "out_for_delivery"
          : elapsed >= 1
            ? "preparing"
            : "confirmed";
  if (name === "cancel_order") {
    if (!["confirmed", "preparing"].includes(status))
      fail("Order can no longer be cancelled");
    db.prepare(
      "UPDATE orders SET status='cancelled' WHERE id=? AND user_id=?",
    ).run(o.id, uid);
    return { order_id: o.id, status: "cancelled" };
  }
  return {
    order_id: o.id,
    ...data,
    status,
    created_at: new Date(o.created).toISOString(),
    tracking_mode:
      "Time-based hackathon simulation; no live courier integration",
  };
}
