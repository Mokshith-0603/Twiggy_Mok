import "dotenv/config";
import { createUser } from "../server/core.js";
import { chat } from "../server/ai.js";
const { id } = await createUser({
  diet: "veg",
  allergens: ["peanuts"],
  city: "Bengaluru",
  budget: 500,
});
try {
  const result = await chat(
    id,
    "Find vegetarian restaurants in Bengaluru. Use the actual restaurant search.",
  );
  console.log(
    JSON.stringify(
      {
        model: process.env.GEMINI_MODEL,
        reply: result.text,
        tools: result.actions.map((a: any) => a.tool),
      },
      null,
      2,
    ),
  );
  if (!result.actions.some((a: any) => a.tool === "search_restaurants"))
    throw new Error("Expected real restaurant search");
} catch (e: any) {
  console.error("Gemini smoke test failed:", e.message);
  process.exitCode = 1;
}
