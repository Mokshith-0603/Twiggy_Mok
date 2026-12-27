import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { db } from "./db.js";
import {
  authenticate,
  createUser,
  execute,
  issueToken,
  profile,
  profileSchema,
  invalidate,
  cart,
  fail,
  ToolName,
  tickOrders,
} from "./core.js";
import { chat, pendingPreview } from "./ai.js";
import { proxyMcp } from "./mcp-proxy.js";
const app = express();
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS || 0));
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "https://images.unsplash.com", "data:"],
        "script-src": ["'self'"],
        "style-src": ["'self'", "'unsafe-inline'"],
      },
    },
  }),
);
app.use(
  cors({
    origin:
      process.env.APP_ORIGIN ||
      process.env.RENDER_EXTERNAL_URL ||
      "http://localhost:5173",
  }),
);
app.all("/mcp", proxyMcp);
app.use(express.json({ limit: "64kb" }));
app.use("/api", rateLimit({ windowMs: 60000, limit: 150 }));
app.get("/api/health", async (_req, res) => {
  let mcpReady = false;
  try {
    mcpReady = (
      await fetch(`http://127.0.0.1:${process.env.MCP_PORT || 3002}/health`, {
        signal: AbortSignal.timeout(1500),
      })
    ).ok;
  } catch {}
  res.status(mcpReady ? 200 : 503).json({
    ok: mcpReady,
    database: db.postgres ? "postgresql" : "sqlite",
    mcp_ready: mcpReady,
    gemini_configured: !!process.env.GEMINI_API_KEY,
    restaurants: (
      (await db.prepare("SELECT count(*) n FROM restaurants").get()) as any
    ).n,
    dishes: ((await db.prepare("SELECT count(*) n FROM dishes").get()) as any)
      .n,
  });
});
app.post("/api/eval/token", async (req, res) =>
  res.json({ token: (await createUser(profileSchema.parse(req.body))).token }),
);
const authSchema = z.object({
  email: z
    .string()
    .email()
    .max(200)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(100),
  profile: profileSchema.optional(),
});
app.post(
  "/api/auth/:mode",
  rateLimit({ windowMs: 60000, limit: 15 }),
  async (req, res) => {
    const a = authSchema.parse(req.body);
    if (req.params.mode === "signup") {
      const hash = await bcrypt.hash(a.password, 12);
      if (await db.prepare("SELECT id FROM users WHERE email=?").get(a.email))
        fail("Email is already registered", 409);
      const u = await createUser(a.profile || {}, a.email, hash);
      res.json({ token: u.token });
    } else if (req.params.mode === "login") {
      const u = (await db
        .prepare("SELECT * FROM users WHERE email=?")
        .get(a.email)) as any;
      if (!u || !(await bcrypt.compare(a.password, u.password)))
        fail("Invalid email or password", 401);
      res.json({ token: await issueToken(u.id) });
    } else fail("Not found", 404);
  },
);
app.use("/api", async (req, res, next) => {
  try {
    res.locals.uid = await authenticate(
      (req.headers.authorization || "").replace(/^Bearer /i, ""),
    );
    next();
  } catch (e) {
    next(e);
  }
});
app.get("/api/me", async (_req, res) =>
  res.json(await profile(res.locals.uid)),
);
app.patch("/api/me", async (req, res) => {
  const p = await db.transaction(async () => {
    await db.lockUser(res.locals.uid);
    const merged = { ...(await profile(res.locals.uid)), ...req.body };
    if (merged.budget === null) delete merged.budget;
    if (merged.address === null) delete merged.address;
    const p = profileSchema.parse(merged);
    await db
      .prepare("UPDATE users SET profile=? WHERE id=?")
      .run(JSON.stringify(p), res.locals.uid);
    await invalidate(res.locals.uid);
    return p;
  })();
  res.json(p);
});
app.post("/api/logout", async (req, res) => {
  await db.prepare("DELETE FROM tokens WHERE user_id=?").run(res.locals.uid);
  res.json({ ok: true });
});
app.post("/api/tools/:name", async (req, res) => {
  if (
    ![
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ].includes(req.params.name)
  )
    fail("Unknown tool", 404);
  res.json(
    await execute(res.locals.uid, req.params.name as ToolName, req.body),
  );
});
app.patch("/api/cart/:id", async (req, res) => {
  const { quantity } = z
    .object({ quantity: z.number().int().min(0).max(30) })
    .parse(req.body);
  await db.transaction(async () => {
    await db.lockUser(res.locals.uid);
    if (quantity === 0)
      await db
        .prepare("DELETE FROM carts WHERE user_id=? AND dish_id=?")
        .run(res.locals.uid, req.params.id);
    else {
      const old = (await db
        .prepare("SELECT quantity FROM carts WHERE user_id=? AND dish_id=?")
        .get(res.locals.uid, req.params.id)) as any;
      if (!old) fail("Cart item not found", 404);
      if (quantity > old.quantity)
        await execute(res.locals.uid, "add_to_cart", {
          dish_id: req.params.id,
          quantity: quantity - old.quantity,
        });
      else
        await db
          .prepare("UPDATE carts SET quantity=? WHERE user_id=? AND dish_id=?")
          .run(quantity, res.locals.uid, req.params.id);
    }
    await invalidate(res.locals.uid);
  })();
  res.json(await cart(res.locals.uid));
});
app.get("/api/orders", async (_req, res) =>
  res.json(
    await Promise.all(
      (
        (await db
          .prepare(
            "SELECT id FROM orders WHERE user_id=? ORDER BY created DESC",
          )
          .all(res.locals.uid)) as any[]
      ).map(
        async (o) =>
          await execute(res.locals.uid, "track_order", { order_id: o.id }),
      ),
    ),
  ),
);
app.get("/api/chat", async (_req, res) =>
  res.json({
    messages: await db
      .prepare(
        "SELECT role,text FROM messages WHERE user_id=? ORDER BY id LIMIT 200",
      )
      .all(res.locals.uid),
    turns: (
      (await db
        .prepare(
          "SELECT data FROM chat_turns WHERE user_id=? ORDER BY created DESC LIMIT 20",
        )
        .all(res.locals.uid)) as any[]
    )
      .reverse()
      .map((t) => JSON.parse(t.data)),
    preview: await pendingPreview(res.locals.uid),
  }),
);
app.post(
  "/api/chat",
  rateLimit({
    windowMs: 60000,
    limit: 15,
    keyGenerator: (_req, res) => res.locals.uid,
  }),
  async (req, res) => {
    const { message } = z
      .object({ message: z.string().trim().min(1).max(2000) })
      .parse(req.body);
    const token = (req.headers.authorization || "").replace(/^Bearer /i, "");
    if (req.headers.accept?.includes("text/event-stream")) {
      res.status(200).set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();
      const controller = new AbortController();
      res.on("close", () => controller.abort());
      const emit = (event: any) => {
        if (!res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
      };
      const heartbeat = setInterval(() => {
        if (!res.destroyed) res.write(": heartbeat\n\n");
      }, 10000);
      try {
        await chat(res.locals.uid, message, {
          token,
          emit,
          signal: controller.signal,
        });
      } catch (e: any) {
        emit({ type: "error", message: e.message });
      } finally {
        clearInterval(heartbeat);
        res.end();
      }
    } else res.json(await chat(res.locals.uid, message, { token }));
  },
);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
if (existsSync("dist")) {
  app.use(express.static(resolve("dist")));
  app.get("/{*path}", (_req, res) => res.sendFile(resolve("dist/index.html")));
}
app.use(
  (
    err: any,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (err instanceof z.ZodError)
      res.status(400).json({
        error: err.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      });
    else {
      console.error(err.message);
      res.status(err.status || 500).json({
        error: err.status
          ? err.message
          : "The request could not be completed. Please try again.",
      });
    }
  },
);
app.listen(
  Number(process.env.PORT || 3001),
  process.env.HOST || "127.0.0.1",
  () =>
    console.log("Twiggy API on http://localhost:" + (process.env.PORT || 3001)),
);
const simulator = setInterval(
  () =>
    void tickOrders().catch(() =>
      console.error(
        "Order simulator will retry after a database connection error.",
      ),
    ),
  5000,
);
simulator.unref();
void tickOrders().catch(() =>
  console.error(
    "Order simulator will retry after a database connection error.",
  ),
);
