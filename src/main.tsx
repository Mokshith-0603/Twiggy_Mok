import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Sparkles,
  ArrowUpRight,
  ArrowRight,
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Leaf,
  Star,
  Clock,
  MapPin,
  Check,
  X,
  LogOut,
  SlidersHorizontal,
  Package,
  ChevronLeft,
} from "lucide-react";
import "./style.css";
const money = (v: number) => `₹${v.toLocaleString("en-IN")}`;
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
function photo(i: number) {
  return `/food/meal-${i % 6}.jpg`;
}
function App() {
  const conversationRef = useRef<HTMLDivElement>(null);
  const [token, setToken] = useState(
    localStorage.getItem("twiggy-token") || "",
  );
  const [page, setPage] = useState(token ? "genie" : "home");
  const [authMode, setAuthMode] = useState("signup");
  const [profile, setProfile] = useState<any>({
    city: "Bengaluru",
    diet: "nonveg",
    allergens: [],
  });
  const [restaurants, setRestaurants] = useState<any[]>([]),
    [menu, setMenu] = useState<any>(null),
    [cart, setCart] = useState<any>({ items: [], total: 0 }),
    [orders, setOrders] = useState<any[]>([]),
    [messages, setMessages] = useState<any[]>([]);
  const [query, setQuery] = useState(""),
    [cuisine, setCuisine] = useState(""),
    [rating, setRating] = useState(""),
    [maxPrice, setMaxPrice] = useState(""),
    [maxEta, setMaxEta] = useState(""),
    [dishQuery, setDishQuery] = useState(""),
    [input, setInput] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [preview, setPreview] = useState<any>(null),
    [extra, setExtra] = useState(false),
    [settings, setSettings] = useState(false),
    [veg, setVeg] = useState(false);
  async function api(path: string, body?: any, method?: string) {
    const response = await fetch("/api" + path, {
      method: method || (body ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (response.status === 401 && token) {
      localStorage.removeItem("twiggy-token");
      setToken("");
      setCart({ items: [], total: 0 });
      setMessages([]);
      setOrders([]);
      setPreview(null);
      setAuthMode("login");
      setPage("auth");
    }
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  }
  useEffect(() => {
    if (conversationRef.current)
      conversationRef.current.scrollTop = conversationRef.current.scrollHeight;
  }, [messages, busy]);
  async function action(fn: () => Promise<any>) {
    setError("");
    try {
      return await fn();
    } catch (e: any) {
      setError(e.message);
      return null;
    }
  }
  const tool = (name: string, args: any = {}) => api("/tools/" + name, args);
  async function refresh() {
    const [c, o, p] = await Promise.all([
      tool("view_cart"),
      api("/orders"),
      api("/me"),
    ]);
    setCart(c);
    setOrders(o);
    setProfile(p);
  }
  async function discover() {
    const r = await tool("search_restaurants", {
      query,
      diet: veg ? "veg" : undefined,
      cuisine: cuisine || undefined,
      min_rating: rating ? Number(rating) : undefined,
      max_price: maxPrice ? Number(maxPrice) : undefined,
      max_eta_minutes: maxEta ? Number(maxEta) : undefined,
    });
    setRestaurants(r.restaurants);
  }
  useEffect(() => {
    if (!token) return;
    void action(async () => {
      await refresh();
      const h = await api("/chat");
      setMessages(
        h.messages.map((m: any) => ({
          ...m,
          ...(m.role === "assistant"
            ? h.turns.findLast((t: any) => t.text === m.text)
            : {}),
        })),
      );
      setPreview(h.preview);
      await discover();
    });
  }, [token]);
  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => void action(discover), 250);
    return () => clearTimeout(timer);
  }, [
    query,
    veg,
    profile.city,
    profile.diet,
    cuisine,
    rating,
    maxPrice,
    maxEta,
  ]);
  useEffect(() => {
    if (page !== "orders" || !token) return;
    const timer = setInterval(
      () => void action(async () => setOrders(await api("/orders"))),
      15000,
    );
    return () => clearInterval(timer);
  }, [page, token]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(""), 3000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    await action(async () => {
      const r = await api("/auth/" + authMode, {
        email: f.get("email"),
        password: f.get("password"),
        profile: {
          city: f.get("city") || "Bengaluru",
          diet: "nonveg",
          allergens: [],
        },
      });
      localStorage.setItem("twiggy-token", r.token);
      setToken(r.token);
      setPage("genie");
    });
    setBusy(false);
  }
  async function openMenu(r: any) {
    await action(async () => {
      setMenu(await tool("get_menu", { restaurant_id: r.id }));
      setDishQuery("");
      setPage("menu");
    });
  }
  async function add(d: any) {
    await action(async () => {
      setCart(await tool("add_to_cart", { dish_id: d.id, quantity: 1 }));
      setPreview(null);
      setNotice(`${d.name} added to your bag`);
    });
  }
  async function quantity(d: any, change: number) {
    await action(async () => {
      setCart(
        await api("/cart/" + d.id, { quantity: d.quantity + change }, "PATCH"),
      );
      setPreview(null);
    });
  }
  async function send(text = input) {
    if (!text.trim() || busy) return;
    setInput("");
    const id = crypto.randomUUID();
    setMessages((m) => [
      ...m,
      { role: "user", text },
      { id, role: "assistant", text: "", actions: [] },
    ]);
    setBusy(true);
    await action(async () => {
      const update = (fn: (m: any) => any) =>
        setMessages((messages) =>
          messages.map((m) => (m.id === id ? fn(m) : m)),
        );
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: text }),
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || "Chat request failed");
      }
      if (!response.body)
        throw new Error("Streaming is unavailable in this browser.");
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "",
        completed = false;
      const receive = (event: any) => {
        if (event.type === "status") setNotice(event.message);
        if (event.type === "text_delta")
          update((m) => ({ ...m, text: m.text + event.text }));
        if (event.type === "tool_start")
          update((m) => ({
            ...m,
            actions: [
              ...m.actions,
              {
                id: event.id,
                tool: event.name,
                args: event.args,
                running: true,
              },
            ],
          }));
        if (event.type === "tool_end")
          update((m) => ({
            ...m,
            actions: m.actions.some((a: any) => a.id === event.id)
              ? m.actions.map((a: any) =>
                  a.id === event.id ? { ...event, running: false } : a,
                )
              : [...m.actions, { ...event, running: false }],
          }));
        if (event.type === "cart") setCart(event.cart);
        if (event.type === "preview") setPreview(event.preview);
        if (event.type === "order") {
          setPreview(null);
          setNotice(`Order ${event.order.order_id} placed`);
        }
        if (event.type === "error") {
          update((m) => ({ ...m, text: m.text || event.message }));
          throw new Error(event.message);
        }
        if (event.type === "done") {
          completed = true;
          update((m) => ({
            ...m,
            text: event.text,
            actions: event.actions,
            metrics: event.metrics,
          }));
          setPreview(event.preview);
        }
      };
      try {
        while (true) {
          const { value, done } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          let end;
          while ((end = buffer.indexOf("\n\n")) >= 0) {
            const frame = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = frame
              .split("\n")
              .filter((line) => line.startsWith("data: "))
              .map((line) => line.slice(6))
              .join("\n");
            if (data) receive(JSON.parse(data));
          }
          if (done) break;
        }
        if (!completed)
          throw new Error(
            "The reply was interrupted. Review your cart before retrying.",
          );
      } finally {
        reader.releaseLock();
      }
      await refresh();
    });
    setBusy(false);
  }
  async function checkout() {
    await action(async () => {
      const p = await tool("preview_order");
      setPreview(p);
      setExtra(false);
      setPage("cart");
    });
  }
  async function confirm() {
    setBusy(true);
    await action(async () => {
      await tool("place_order", {
        confirmation_id: preview.confirmation_id,
        confirmed: true,
        additional_confirmation: extra,
      });
      setPreview(null);
      await refresh();
      setPage("orders");
      setNotice("Order confirmed. Something delicious is on its way.");
    });
    setBusy(false);
  }
  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await action(async () => {
      const label = String(f.get("address") || "");
      if (label && (!f.get("lat") || !f.get("lng"))) {
        throw new Error(
          "Enter both latitude and longitude for your delivery address.",
        );
      }
      const p = await api(
        "/me",
        {
          city: f.get("city"),
          diet: f.get("diet"),
          allergens: String(f.get("allergens") || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          budget: f.get("budget") ? Number(f.get("budget")) : null,
          ...(label
            ? {
                address: {
                  label,
                  lat: Number(f.get("lat")),
                  lng: Number(f.get("lng")),
                },
              }
            : { address: null }),
        },
        "PATCH",
      );
      setProfile(p);
      setPreview(null);
      setSettings(false);
      setNotice("Preferences saved");
      await discover();
    });
  }
  const logo = (
    <a className="brand" onClick={() => setPage(token ? "genie" : "home")}>
      <span className="brand-icon">
        <Sparkles size={22} />
      </span>
      twiggy<span className="brand-light">genie</span>
      <span className="brand-dot">✦</span>
    </a>
  );
  const restaurantCards = (limit?: number) => (
    <div className="restaurant-grid">
      {restaurants.slice(0, limit).map((r, i) => (
        <button
          key={r.id}
          className="restaurant-card"
          onClick={() => openMenu(r)}
        >
          <div className="restaurant-image">
            <img
              src={photo(i)}
              alt={`${r.cuisine} cuisine illustration`}
              loading="lazy"
            />
            <span className="image-label">{r.cuisine}</span>
          </div>
          <div className="restaurant-info">
            <div className="row">
              <h3>{r.name}</h3>
              <span className="rating">
                <Star size={12} fill="currentColor" /> {r.rating}
              </span>
            </div>
            <p>
              {r.cuisine} · {r.city}
            </p>
            <div className="row card-bottom">
              <span>
                <Clock size={13} /> {r.open_hours}
              </span>
              <span>{"₹".repeat(r.price_band)} · Open now</span>
            </div>
          </div>
        </button>
      ))}
    </div>
  );
  const bag = (
    <aside className="bag">
      <div className="row">
        <h2>Your little feast</h2>
        <span className="count">
          {cart.items.reduce((s: number, d: any) => s + d.quantity, 0)}
        </span>
      </div>
      <p className="muted">Good choices, all in one place.</p>
      {cart.items.length ? (
        <>
          <div className="cart-items">
            {cart.items.map((d: any) => (
              <div className="cart-item" key={d.id}>
                <span className="food-dot" />
                <div>
                  <h4>{d.name}</h4>
                  <p>{money(d.price)}</p>
                  <div className="stepper">
                    <button
                      aria-label="Decrease quantity"
                      onClick={() => quantity(d, -1)}
                    >
                      <Minus size={13} />
                    </button>
                    <span>{d.quantity}</span>
                    <button
                      aria-label="Increase quantity"
                      onClick={() => quantity(d, 1)}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <b>{money(d.price * d.quantity)}</b>
              </div>
            ))}
          </div>
          <div className="totals">
            <div>
              <span>Subtotal</span>
              <span>{money(cart.total)}</span>
            </div>
            <div>
              <span>Delivery</span>
              <span className="green">On us</span>
            </div>
            <div className="total">
              <strong>Total</strong>
              <strong>{money(cart.total)}</strong>
            </div>
          </div>
          <button className="primary full" onClick={checkout}>
            Review your order <ArrowRight size={17} />
          </button>
          <p className="tiny">
            You’ll always confirm before we place an order.
          </p>
        </>
      ) : (
        <div className="empty-bag">
          <span>
            <ShoppingBag size={30} />
          </span>
          <h3>A little room for delicious.</h3>
          <p>
            Ask Genie for a recommendation or explore a menu to get started.
          </p>
        </div>
      )}
      <div className="care-note">
        <Leaf size={18} />
        <p>
          Your preferences matter.
          <br />
          <span>
            {profile.diet === "nonveg"
              ? "All diets welcome"
              : profile.diet + " preferences applied"}
            {profile.allergens?.length
              ? ` · Avoiding ${profile.allergens.join(", ")}`
              : ""}
          </span>
        </p>
      </div>
    </aside>
  );
  return (
    <>
      <header>
        <div className="header-inner">
          {logo}
          <nav>
            {token ? (
              <>
                <button
                  className={page === "genie" ? "active" : ""}
                  onClick={() => setPage("genie")}
                >
                  <Sparkles size={16} /> Ask Genie
                </button>
                <button
                  className={
                    ["discover", "menu"].includes(page) ? "active" : ""
                  }
                  onClick={() => setPage("discover")}
                >
                  Explore
                </button>
                <button
                  className={page === "orders" ? "active" : ""}
                  onClick={() => setPage("orders")}
                >
                  My orders
                </button>
              </>
            ) : (
              <>
                <a href="#how">How it works</a>
                <a href="#features">Made for you</a>
              </>
            )}
          </nav>
          <div className="header-actions">
            {token ? (
              <>
                <button className="location" onClick={() => setSettings(true)}>
                  <MapPin size={15} />
                  {profile.city}
                  <span>⌄</span>
                </button>
                <button
                  className="icon-button"
                  aria-label="Open cart"
                  onClick={() => setPage("cart")}
                >
                  <ShoppingBag size={20} />
                  <i>{cart.items.length}</i>
                </button>
                <button
                  className="avatar"
                  aria-label="Preferences"
                  onClick={() => setSettings(true)}
                >
                  You
                </button>
                <button
                  className="icon-button logout"
                  aria-label="Sign out"
                  onClick={() =>
                    void action(async () => {
                      await api("/logout", {});
                      localStorage.removeItem("twiggy-token");
                      setToken("");
                      setPage("home");
                    })
                  }
                >
                  <LogOut size={17} />
                </button>
              </>
            ) : (
              <>
                <button
                  className="text-button"
                  onClick={() => {
                    setAuthMode("login");
                    setPage("auth");
                  }}
                >
                  Log in
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    setAuthMode("signup");
                    setPage("auth");
                  }}
                >
                  Meet your Genie <ArrowUpRight size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {error && (
        <div role="alert" className="error-banner">
          {error}
          <button aria-label="Dismiss error" onClick={() => setError("")}>
            <X size={17} />
          </button>
        </div>
      )}
      {notice && (
        <div className="toast">
          <Check size={18} />
          {notice}
        </div>
      )}
      {page === "home" && (
        <>
          <main className="landing">
            <section className="hero">
              <div className="hero-copy">
                <span className="eyebrow">
                  <span /> GOOD FOOD. A LITTLE MAGIC.
                </span>
                <h1>
                  Your cravings.
                  <br />
                  Our <em>Genie.</em>
                  <span className="hero-star">✧</span>
                </h1>
                <p>
                  Less scrolling. More “that’s exactly what I wanted.”
                  <br />
                  Meet the AI that turns your mood into your next favourite
                  meal.
                </p>
                <button
                  className="primary large"
                  onClick={() => {
                    setAuthMode("signup");
                    setPage("auth");
                  }}
                >
                  Find your happy plate <ArrowUpRight size={20} />
                </button>
                <div className="hero-proof">
                  <span className="mini-avatars">🥑 🍜 🥗</span>
                  <div>
                    <b>A taste for every kind of you.</b>
                    <small>
                      120 restaurants · 6 cities · Endless possibilities
                    </small>
                  </div>
                </div>
              </div>
              <div className="hero-visual">
                <div className="circle-text">A LITTLE MAGIC ON YOUR MENU ✦</div>
                <img
                  className="hero-food"
                  src={photo(0)}
                  alt="A colourful bowl of fresh food"
                />
                <div className="floating-card">
                  <span className="genie-orb">
                    <Sparkles size={23} />
                  </span>
                  <div>
                    <small>YOUR WISH IS ON THE MENU</small>
                    <b>“Something fresh, filling & vegetarian”</b>
                    <span>Let’s find your perfect match. ✨</span>
                  </div>
                </div>
                <span className="floating-leaf">✦</span>
                <div className="fresh-label">
                  <Leaf size={15} /> Good food. Great mood.
                </div>
              </div>
            </section>
            <div className="promise-strip">
              <span>
                <Sparkles /> Actually gets your cravings
              </span>
              <span>
                <Leaf /> Mindful of your preferences
              </span>
              <span>
                <ShoppingBag /> From wish to doorstep
              </span>
            </div>
            <section id="how" className="how">
              <span className="eyebrow">LESS EFFORT. MORE DELICIOUS.</span>
              <h2>A great meal starts with a little chat.</h2>
              <div className="how-grid">
                {[
                  [
                    "01",
                    "Tell us what you’re craving",
                    "Spicy, comforting, vegetarian, or dinner for two. Just say the word.",
                  ],
                  [
                    "02",
                    "Find your perfect plate",
                    "Genie explores real menus and keeps your preferences in mind.",
                  ],
                  [
                    "03",
                    "You give the final yes",
                    "Review your bag, confirm your order, and let dinner come to you.",
                  ],
                ].map(([n, t, d]) => (
                  <article key={n}>
                    <span>{n}</span>
                    <h3>{t}</h3>
                    <p>{d}</p>
                  </article>
                ))}
              </div>
            </section>
            <section id="features" className="landing-cta">
              <Sparkles size={32} />
              <h2>Your next favourite meal is a conversation away.</h2>
              <button className="primary" onClick={() => setPage("auth")}>
                Say hello to Genie <ArrowRight size={17} />
              </button>
            </section>
          </main>
          <footer>
            {logo}
            <p>A little magic. A great meal.</p>
            <small>
              Food photography is illustrative. Menus and prices come from the
              Twiggy dataset.
            </small>
          </footer>
        </>
      )}
      {page === "auth" && (
        <main className="auth-layout">
          <div className="auth-art">
            <img src={photo(1)} alt="Freshly prepared Indian food" />
            <div>
              <span className="eyebrow">YOUR TABLE IS WAITING</span>
              <h1>
                Good food.
                <br />
                Great company.
                <br />
                <em>A little magic.</em>
              </h1>
            </div>
          </div>
          <form className="auth-form" onSubmit={login}>
            <span className="genie-orb">
              <Sparkles size={27} />
            </span>
            <h1>
              {authMode === "signup"
                ? "A delicious beginning."
                : "Welcome back."}
            </h1>
            <p>
              {authMode === "signup"
                ? "Meet your personal food companion."
                : "Your next favourite meal is waiting."}
            </p>
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={
                  authMode === "signup" ? "new-password" : "current-password"
                }
                minLength={8}
                maxLength={100}
                placeholder="At least 8 characters"
                required
              />
            </label>
            {authMode === "signup" && (
              <label>
                Your city
                <select name="city">
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            )}
            <button disabled={busy} className="primary full">
              {busy
                ? "Just a moment…"
                : authMode === "signup"
                  ? "Create your account"
                  : "Log in"}
              <ArrowRight size={17} />
            </button>
            <p className="auth-switch">
              {authMode === "signup"
                ? "Already have an account?"
                : "New around here?"}{" "}
              <button
                type="button"
                onClick={() =>
                  setAuthMode(authMode === "signup" ? "login" : "signup")
                }
              >
                {authMode === "signup" ? "Log in" : "Join us"}
              </button>
            </p>
          </form>
        </main>
      )}
      {token && page !== "home" && page !== "auth" && (
        <main className="workspace">
          <div className="workspace-top">
            <div>
              <span className="eyebrow">YOUR DAILY DOSE OF DELICIOUS</span>
              <h1>
                {page === "genie" ? (
                  <>
                    Hey there, hungry human <span className="wave">✦</span>
                  </>
                ) : page === "discover" ? (
                  "Good food, closer to you."
                ) : page === "menu" ? (
                  menu?.restaurant.name
                ) : page === "cart" ? (
                  "One step closer to delicious."
                ) : (
                  "Follow your feast."
                )}
              </h1>
              <p>
                {page === "genie"
                  ? "A craving, a mood, a little indecision? I’ve got you."
                  : page === "discover"
                    ? `Find your next favourite in ${profile.city}.`
                    : page === "menu"
                      ? `${menu?.restaurant.cuisine} · ${menu?.restaurant.city} · ${menu?.restaurant.open_hours}`
                      : page === "cart"
                        ? "Check the details. Make it yours."
                        : "Your orders, from kitchen to doorstep."}
              </p>
            </div>
            <button
              className="outline preferences"
              onClick={() => setSettings(true)}
            >
              <SlidersHorizontal size={16} /> Your preferences
            </button>
          </div>
          {page === "genie" && (
            <>
              <div className="dashboard-grid">
                <section className="chat-panel">
                  <div className="chat-heading">
                    <span className="genie-orb">
                      <Sparkles size={22} />
                    </span>
                    <div>
                      <h2>Your wish. My dish.</h2>
                      <p>
                        <i /> Genie · Your personal food companion
                      </p>
                    </div>
                    <span className="ai-label">POWERED BY GEMINI</span>
                  </div>
                  <div
                    className="conversation"
                    aria-live="polite"
                    ref={conversationRef}
                  >
                    {!messages.length ? (
                      <div className="chat-welcome">
                        <span className="welcome-spark">✧</span>
                        <h2>What sounds good today?</h2>
                        <p>
                          Tell me what you’re in the mood for. I’ll find
                          something
                          <br className="desktop" /> you’ll love, with your
                          preferences in mind.
                        </p>
                        <div className="prompt-grid">
                          {[
                            [
                              "🥬",
                              "Keep it green",
                              "Find vegetarian restaurants",
                            ],
                            [
                              "🌶️",
                              "Turn up the heat",
                              "Suggest spicy food under ₹300",
                            ],
                            [
                              "🍽️",
                              "Make it a dinner date",
                              "Recommend dinner for two under ₹800",
                            ],
                            [
                              "✨",
                              "A little inspiration",
                              "Recommend a meal from an open restaurant",
                            ],
                          ].map(([emoji, title, text]) => (
                            <button key={title} onClick={() => send(text)}>
                              <span>{emoji}</span>
                              <div>
                                <b>{title}</b>
                                <small>{text}</small>
                              </div>
                              <ArrowUpRight size={15} />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      messages.map((m, i) => (
                        <div key={i} className={`message ${m.role}`}>
                          <span className="message-avatar">
                            {m.role === "user" ? "You" : <Sparkles size={17} />}
                          </span>
                          <div>
                            {m.actions?.length > 0 && (
                              <div
                                className="tool-trace"
                                aria-label="Tool calls"
                              >
                                {m.actions.map((a: any) => (
                                  <details key={a.id || a.tool}>
                                    <summary>
                                      <span>
                                        {a.running ? "◌" : a.error ? "!" : "✓"}
                                      </span>{" "}
                                      {a.tool.replaceAll("_", " ")}{" "}
                                      <small>
                                        {a.running
                                          ? "Running…"
                                          : a.error
                                            ? "Failed"
                                            : `${a.latency_ms || 0} ms`}
                                      </small>
                                    </summary>
                                    <pre>
                                      {JSON.stringify(a.args || {}, null, 2)}
                                    </pre>
                                    <p>
                                      {a.error ||
                                        (a.result?.restaurants
                                          ? `${a.result.restaurants.length} matching restaurants`
                                          : a.result?.dishes
                                            ? `${a.result.dishes.length} menu items`
                                            : a.result?.total !== undefined
                                              ? `Cart total ${money(a.result.total)}`
                                              : a.result?.status ||
                                                "Preferences saved")}
                                    </p>
                                  </details>
                                ))}
                              </div>
                            )}
                            {m.text}
                          </div>
                        </div>
                      ))
                    )}
                    {busy && (
                      <div className="thinking">
                        <Sparkles size={16} /> Genie is checking the menu…
                      </div>
                    )}
                  </div>
                  {preview && (
                    <div className="chat-preview">
                      <div className="row">
                        <h3>Review before ordering</h3>
                        <strong>{money(preview.total)}</strong>
                      </div>
                      <p>
                        {preview.items
                          .map((d: any) => `${d.quantity} × ${d.name}`)
                          .join(" · ")}
                      </p>
                      <p>
                        {preview.eta_minutes
                          ? `Estimated ${preview.eta_minutes} minutes`
                          : "Delivery address required"}{" "}
                        · Valid until{" "}
                        {new Date(preview.expires_at).toLocaleTimeString()}
                      </p>
                      <button
                        className="primary full"
                        disabled={busy || preview.address_required}
                        onClick={() => send("yes")}
                      >
                        {preview.confirmation_stage === "ADDITIONAL"
                          ? "Confirm again: order above ₹2,000"
                          : "Yes, confirm this order"}
                        <Check size={16} />
                      </button>
                      <small>
                        {preview.requires_additional_confirmation
                          ? "Above ₹2,000 requires two separate confirmations."
                          : "You can also type “yes” in the chat."}
                      </small>
                    </div>
                  )}
                  <div className="chat-input-area">
                    <form
                      className="chat-input"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send();
                      }}
                    >
                      <Sparkles size={18} />
                      <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="I’m craving something delicious…"
                        aria-label="Message Genie"
                        maxLength={2000}
                      />
                      <button
                        disabled={busy || !input.trim()}
                        aria-label="Send message"
                      >
                        <ArrowRight size={20} />
                      </button>
                    </form>
                    <p>
                      <Leaf size={11} /> Real menus. Thoughtful suggestions. You
                      always have the final say.
                    </p>
                  </div>
                </section>
                {bag}
              </div>
              <section className="nearby">
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">A LITTLE LOCAL LOVE</span>
                    <h2>Worth a spot on your table</h2>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => setPage("discover")}
                  >
                    Explore all <ArrowRight size={16} />
                  </button>
                </div>
                {restaurantCards(3)}
                {!restaurants.length && (
                  <p className="empty-state">
                    No open restaurants match your current preferences.
                  </p>
                )}
              </section>
            </>
          )}
          {page === "discover" && (
            <>
              <div className="search-row">
                <div className="search-box">
                  <Search size={19} />
                  <input
                    aria-label="Search restaurants and dishes"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search a restaurant, cuisine, or dish…"
                  />
                </div>
                <button
                  className={`filter-chip ${veg ? "selected" : ""}`}
                  onClick={() => setVeg(!veg)}
                >
                  <Leaf size={15} /> Vegetarian
                </button>
                <span className="muted">
                  {restaurants.length} places to love
                </span>
              </div>
              <div className="discovery-filters">
                <label>
                  Cuisine
                  <select
                    value={cuisine}
                    onChange={(e) => setCuisine(e.target.value)}
                  >
                    <option value="">All cuisines</option>
                    {[
                      "South Indian",
                      "North Indian",
                      "Chinese",
                      "Biryani",
                      "Street Food",
                      "Desserts",
                      "Italian",
                    ].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Minimum rating
                  <select
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                  >
                    <option value="">Any rating</option>
                    <option value="4">4.0+</option>
                    <option value="4.5">4.5+</option>
                  </select>
                </label>
                <label>
                  Maximum dish price (₹)
                  <input
                    aria-label="Maximum dish price"
                    type="number"
                    min="1"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="Any price"
                  />
                </label>
                <label>
                  Arrives within (minutes)
                  <input
                    aria-label="Maximum delivery minutes"
                    type="number"
                    min="1"
                    value={maxEta}
                    onChange={(e) => setMaxEta(e.target.value)}
                    placeholder={
                      profile.address ? "Any time" : "Set an address first"
                    }
                  />
                </label>
              </div>
              {restaurantCards()}
              {!restaurants.length && (
                <p className="empty-state">
                  No matching restaurants. Try another search or update your
                  preferences.
                </p>
              )}
            </>
          )}
          {page === "menu" && menu && (
            <>
              <button className="back" onClick={() => setPage("discover")}>
                <ChevronLeft size={16} /> All restaurants
              </button>
              <div className="menu-banner">
                <img
                  src={photo(Number(menu.restaurant.id.slice(1)))}
                  alt="Cuisine illustration"
                />
                <div>
                  <span className="eyebrow">FRESH FROM THE KITCHEN</span>
                  <h2>{menu.restaurant.name}</h2>
                  <p>
                    <Star size={15} /> {menu.restaurant.rating} ·{" "}
                    {menu.restaurant.cuisine} ·{" "}
                    {menu.restaurant.is_open ? "Open now" : "Closed"}
                  </p>
                  <small>
                    Photography illustrates cuisine, not specific dishes.
                  </small>
                </div>
              </div>
              <div className="search-box menu-search">
                <Search size={18} />
                <input
                  aria-label="Search menu"
                  value={dishQuery}
                  onChange={(e) => setDishQuery(e.target.value)}
                  placeholder="Find something on the menu…"
                />
              </div>
              <div className="menu-layout">
                <div className="dish-grid">
                  {menu.dishes
                    .filter((d: any) =>
                      d.name.toLowerCase().includes(dishQuery.toLowerCase()),
                    )
                    .map((d: any) => (
                      <article className="dish-card" key={d.id}>
                        <span
                          className={`diet-mark ${d.veg_type !== "veg" ? "nonveg" : ""}`}
                        >
                          ▣ {d.veg_type}
                        </span>
                        <h3>{d.name}</h3>
                        <p className="dish-meta">
                          <Star size={13} /> {d.rating} <span>·</span>{" "}
                          {d.prep_minutes} min prep <span>·</span> Spice{" "}
                          {d.spice_level}/5
                        </p>
                        <p className="allergens">
                          Declared allergens:{" "}
                          {Array.isArray(d.allergens)
                            ? d.allergens.join(", ") || "none listed"
                            : "unknown"}
                        </p>
                        {d.restriction && (
                          <p className="restriction">{d.restriction}</p>
                        )}
                        <div className="row">
                          <strong>{money(d.price)}</strong>
                          <button
                            className="add-button"
                            disabled={!d.orderable}
                            onClick={() => add(d)}
                          >
                            Add <Plus size={15} />
                          </button>
                        </div>
                      </article>
                    ))}
                </div>
                {bag}
              </div>
            </>
          )}
          {page === "cart" && (
            <div className="checkout-layout">
              <div className="checkout-main">
                <div className="checkout-card">
                  <span className="eyebrow">01 · THE DESTINATION</span>
                  <h2>Where’s dinner headed?</h2>
                  {profile.address ? (
                    <>
                      <p>{profile.address.label}</p>
                      <p className="muted">
                        {profile.city} · {profile.address.lat},{" "}
                        {profile.address.lng}
                      </p>
                    </>
                  ) : (
                    <p>
                      Add a delivery address and coordinates to place your
                      order.
                    </p>
                  )}
                  <button className="outline" onClick={() => setSettings(true)}>
                    {profile.address ? "Change address" : "Add address"}
                    <MapPin size={16} />
                  </button>
                </div>
                <div className="checkout-card">
                  <span className="eyebrow">02 · ONE LAST LOOK</span>
                  <h2>Your order, your final say.</h2>
                  <p>
                    Payment method: pay on delivery. No online payment is
                    collected.
                  </p>
                  <p className="safety-copy">
                    {cart.allergen_notice ||
                      "Declared allergens cannot guarantee absence of cross-contact. Contact the restaurant for severe allergies."}
                  </p>
                  {preview ? (
                    <>
                      <div className="preview-details">
                        <span>
                          Order total <b>{money(preview.total)}</b>
                        </span>
                        <span>
                          Estimated delivery{" "}
                          <b>
                            {preview.eta_minutes
                              ? `${preview.eta_minutes} minutes`
                              : "Address required"}
                          </b>
                        </span>
                        <span>
                          Confirmation expires{" "}
                          <b>
                            {new Date(preview.expires_at).toLocaleTimeString()}
                          </b>
                        </span>
                      </div>
                      {preview.requires_additional_confirmation && (
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            checked={extra}
                            onChange={(e) => setExtra(e.target.checked)}
                          />{" "}
                          I additionally confirm this order exceeds ₹2,000 (
                          {money(preview.total)}).
                        </label>
                      )}
                      <button
                        className="primary full"
                        disabled={
                          busy ||
                          !profile.address ||
                          (preview.requires_additional_confirmation && !extra)
                        }
                        onClick={confirm}
                      >
                        {busy
                          ? "Placing order…"
                          : `Confirm & place order · ${money(preview.total)}`}
                        <Check size={18} />
                      </button>
                    </>
                  ) : (
                    <button
                      className="primary"
                      onClick={checkout}
                      disabled={!cart.items.length}
                    >
                      Generate order preview <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              </div>
              {bag}
            </div>
          )}
          {page === "orders" && (
            <div className="orders-list">
              {!orders.length ? (
                <div className="empty-state">
                  <Package size={40} />
                  <h2>Your delicious story starts here.</h2>
                  <p>
                    Your orders will appear here once you confirm your first
                    meal.
                  </p>
                  <button
                    className="primary"
                    onClick={() => setPage("discover")}
                  >
                    Find your first feast <ArrowRight size={17} />
                  </button>
                </div>
              ) : (
                orders.map((o) => (
                  <article className="order-card" key={o.order_id}>
                    <div className="row">
                      <div>
                        <span className="eyebrow">{o.order_id}</span>
                        <h2>{o.status.replaceAll("_", " ")}</h2>
                        <p>{new Date(o.created_at).toLocaleString()}</p>
                      </div>
                      <span className="order-total">{money(o.total)}</span>
                    </div>
                    <div className="tracking-steps">
                      {[
                        "PLACED",
                        "ACCEPTED",
                        "PREPARING",
                        "OUT_FOR_DELIVERY",
                        "DELIVERED",
                      ].map((s, i) => (
                        <div
                          key={s}
                          className={
                            o.status !== "CANCELLED" &&
                            i <=
                              [
                                "PLACED",
                                "ACCEPTED",
                                "PREPARING",
                                "OUT_FOR_DELIVERY",
                                "DELIVERED",
                              ].indexOf(o.status)
                              ? "done"
                              : ""
                          }
                        >
                          <span>{i === 3 ? <Check size={15} /> : i + 1}</span>
                          <small>{s.replaceAll("_", " ")}</small>
                        </div>
                      ))}
                    </div>
                    <p>
                      {o.items
                        .map((d: any) => `${d.quantity} × ${d.name}`)
                        .join(" · ")}
                    </p>
                    <p className="muted">
                      <MapPin size={14} /> {o.address?.label} · Estimated{" "}
                      {o.eta_minutes} minutes from confirmation
                    </p>
                    <div className="row">
                      <small className="muted">
                        Demo tracking advances with time; no live courier
                        connection.
                      </small>
                      {["PLACED", "ACCEPTED", "PREPARING"].includes(
                        o.status,
                      ) && (
                        <button
                          className="cancel-button"
                          onClick={() =>
                            void action(async () => {
                              await tool("cancel_order", {
                                order_id: o.order_id,
                              });
                              await refresh();
                            })
                          }
                        >
                          Cancel order
                        </button>
                      )}
                    </div>
                  </article>
                ))
              )}
            </div>
          )}
          <div className="workspace-footer">
            <span>✦ A little magic. A great meal.</span>
            <span>Made with good taste · Twiggy Genie</span>
          </div>
        </main>
      )}
      {settings && (
        <div className="modal-backdrop">
          <form className="settings-modal" onSubmit={saveProfile}>
            <div className="row">
              <div>
                <span className="eyebrow">MADE FOR YOU</span>
                <h2>Your preferences</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close preferences"
                onClick={() => setSettings(false)}
              >
                <X />
              </button>
            </div>
            <p>
              Diet and allergy restrictions apply to every ordering channel.
            </p>
            <div className="form-grid">
              <label>
                City
                <select name="city" defaultValue={profile.city}>
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Diet
                <select name="diet" defaultValue={profile.diet}>
                  {["nonveg", "veg", "eggetarian", "jain", "vegan"].map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Allergens to avoid (comma separated)
              <input
                name="allergens"
                defaultValue={profile.allergens?.join(", ")}
                placeholder="peanut, milk, gluten"
              />
            </label>
            <label>
              Total budget (₹, optional)
              <input
                name="budget"
                type="number"
                min="1"
                max="100000"
                defaultValue={profile.budget}
              />
            </label>
            <label>
              Delivery address
              <input
                name="address"
                defaultValue={profile.address?.label}
                placeholder="Flat, street, area"
                minLength={5}
              />
            </label>
            <div className="form-grid">
              <label>
                Latitude
                <input
                  name="lat"
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  defaultValue={profile.address?.lat}
                  placeholder="12.9716"
                />
              </label>
              <label>
                Longitude
                <input
                  name="lng"
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  defaultValue={profile.address?.lng}
                  placeholder="77.5946"
                />
              </label>
            </div>
            <p className="tiny">
              Coordinates are required with an address for distance-based ETA.
              Vegan suitability is not verified in this dataset.
            </p>
            <button className="primary full">
              Save preferences <Check size={17} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
