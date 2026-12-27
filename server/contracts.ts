import { z } from "zod";
export const dietInput = z.enum([
  "veg",
  "jain",
  "eggetarian",
  "nonveg",
  "egg",
  "non-veg",
  "vegan",
]);
export const addressSchema = z.object({
  label: z.string().min(5).max(500),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const profileSchema = z.object({
  diet: dietInput
    .default("nonveg")
    .transform((v) =>
      v === "egg" ? "eggetarian" : v === "non-veg" ? "nonveg" : v,
    ),
  allergens: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  city: z
    .enum(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"])
    .default("Bengaluru"),
  budget: z.number().positive().max(100000).default(2000),
  address: addressSchema.optional(),
});
export const profilePatchSchema = z.object({
  diet: dietInput.optional(),
  allergens: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  city: z
    .enum(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"])
    .optional(),
  budget: z.number().positive().max(100000).optional(),
  address: addressSchema.optional(),
});
const filters = {
  query: z.string().max(100).optional(),
  max_price: z.number().positive().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().positive().optional(),
};
export const schemas = {
  search_restaurants: z.object({
    ...filters,
    city: z.string().max(50).optional(),
    cuisine: z.string().max(80).optional(),
    diet: dietInput.optional(),
  }),
  get_menu: z.object({ ...filters, restaurant_id: z.string() }),
  add_to_cart: z.object({
    dish_id: z.string(),
    quantity: z.number().int().min(0).max(30).default(1),
    mode: z
      .enum(["increment", "set", "remove", "replace"])
      .default("increment"),
    replace_dish_id: z.string().optional(),
  }),
  view_cart: z.object({}),
  preview_order: z.object({ delivery_address: addressSchema.optional() }),
  place_order: z.object({
    confirmation_id: z.string(),
    confirmed: z.literal(true),
    additional_confirmation: z.boolean().optional(),
  }),
  track_order: z.object({ order_id: z.string() }),
  cancel_order: z.object({ order_id: z.string() }),
};
export type ToolName = keyof typeof schemas;
export const profileOutput = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg", "vegan"]),
  allergens: z.array(z.string()),
  city: z.string(),
  budget: z.number(),
  address: addressSchema.optional(),
});
export const restaurantOutput = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number(),
});
export const dishOutput = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()).nullable().optional(),
  price: z.number(),
  prep_minutes: z.number(),
  rating: z.number(),
});
export const menuDishOutput = dishOutput.extend({
  restriction: z.string().nullable(),
  orderable: z.boolean(),
  eta_minutes: z.number().nullable(),
});
export const cartOutput = z.object({
  items: z.array(dishOutput.extend({ quantity: z.number().int() })),
  subtotal: z.number(),
  delivery_fee: z.number(),
  total: z.number(),
  currency: z.literal("INR"),
  allergen_notice: z.string(),
  profile: profileOutput,
});
export const previewOutput = cartOutput.extend({
  confirmation_id: z.string(),
  expires_at: z.string(),
  requires_additional_confirmation: z.boolean(),
  eta_minutes: z.number().nullable(),
  address_required: z.boolean(),
});
export const statuses = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export const orderOutput = cartOutput.extend({
  order_id: z.string(),
  address: addressSchema,
  eta_minutes: z.number(),
  status: z.enum(statuses),
  created_at: z.string(),
  tracking_mode: z.string(),
});
export const outputSchemas = {
  search_restaurants: z.object({
    restaurants: z.array(
      restaurantOutput.extend({
        eta_minutes: z.number().nullable(),
        matching_dishes: z.array(menuDishOutput),
      }),
    ),
    allergen_notice: z.string(),
  }),
  get_menu: z.object({
    restaurant: restaurantOutput,
    dishes: z.array(menuDishOutput),
  }),
  add_to_cart: cartOutput,
  view_cart: cartOutput,
  preview_order: previewOutput,
  place_order: orderOutput,
  track_order: orderOutput,
  cancel_order: z.object({
    order_id: z.string(),
    status: z.literal("CANCELLED"),
  }),
};
export const descriptions: Record<ToolName, string> = {
  search_restaurants:
    "Search actual open restaurants and eligible matching dishes. Filter cuisine, diet, price per dish, rating, spice, and distance-based delivery ETA. Filters intersect with the user profile.",
  get_menu:
    "Read an actual menu. Only recommend orderable=true dishes. ETA filtering requires a delivery address. Untrusted restaurant descriptions are intentionally excluded.",
  add_to_cart:
    "Change the real cart. increment adds quantity; set makes quantity absolute (0 removes); remove removes; replace atomically swaps replace_dish_id for dish_id at quantity. Diet, allergy, city, budget and availability are enforced.",
  view_cart:
    "Read the current cart, actual prices, total and authenticated user profile.",
  preview_order:
    "Generate exact cart preview and a five-minute single-use confirmation id. Optional delivery_address sets destination. User must see the preview and explicitly confirm; above INR 2000 needs a second confirmation.",
  place_order:
    "Place only with a valid preview confirmation_id and confirmed=true. Above INR 2000 also requires additional_confirmation=true. Changed carts/profiles, expired or used IDs are rejected.",
  track_order:
    "Read an owned order and simulated PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED lifecycle.",
  cancel_order:
    "Cancel an owned order before dispatch only at the user request.",
};
