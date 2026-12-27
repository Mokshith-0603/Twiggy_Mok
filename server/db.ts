import Database from "better-sqlite3";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import "dotenv/config";
const path = process.env.DATABASE_PATH || "data/twiggy.sqlite";
mkdirSync(dirname(resolve(path)), { recursive: true });
export const db = new Database(path);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`CREATE TABLE IF NOT EXISTS restaurants(id TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dishes(id TEXT PRIMARY KEY,restaurant_id TEXT NOT NULL REFERENCES restaurants(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS intents(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,profile TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS carts(user_id TEXT NOT NULL REFERENCES users(id),dish_id TEXT NOT NULL REFERENCES dishes(id),quantity INTEGER NOT NULL,PRIMARY KEY(user_id,dish_id));
CREATE TABLE IF NOT EXISTS confirmations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,snapshot TEXT NOT NULL,total INTEGER NOT NULL,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,data TEXT NOT NULL,created INTEGER NOT NULL,status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,role TEXT NOT NULL,text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_pending(user_id TEXT PRIMARY KEY REFERENCES users(id),confirmation_id TEXT NOT NULL,stage TEXT NOT NULL,preview TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_turns(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),created INTEGER NOT NULL,data TEXT NOT NULL);`);
db.transaction(() => {
  for (const [file, table] of [
    ["restaurants", "restaurants"],
    ["dishes", "dishes"],
    ["intents", "intents"],
  ]) {
    const records = JSON.parse(
      readFileSync(resolve(`data/source/twiggy_genie_v1/${file}.json`), "utf8"),
    );
    for (const r of records)
      table === "dishes"
        ? db
            .prepare("INSERT OR IGNORE INTO dishes VALUES(?,?,?)")
            .run(r.id, r.restaurant_id, JSON.stringify(r))
        : db
            .prepare(`INSERT OR IGNORE INTO ${table} VALUES(?,?)`)
            .run(r.id, JSON.stringify(r));
  }
})();
export const restaurants = () =>
  db
    .prepare("SELECT data FROM restaurants")
    .all()
    .map((r: any) => JSON.parse(r.data));
export const dishes = () =>
  db
    .prepare("SELECT data FROM dishes")
    .all()
    .map((r: any) => JSON.parse(r.data));
