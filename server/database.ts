import Database from "better-sqlite3";
import { Pool, types, type PoolClient } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
types.setTypeParser(20, (value) => Number(value));
type Context = { client?: PoolClient; savepoint: number };
export class CommerceDatabase {
  readonly postgres: boolean;
  private sqlite?: Database.Database;
  private pool?: Pool;
  private context = new AsyncLocalStorage<Context>();
  private tail: Promise<unknown> = Promise.resolve();
  constructor() {
    const url = process.env.DATABASE_URL?.trim();
    this.postgres = !!url;
    if (process.env.REQUIRE_DATABASE_URL === "true" && !url)
      throw new Error(
        "DATABASE_URL is required. Set your free Neon Postgres connection string in Render Environment.",
      );
    if (url) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new Error("DATABASE_URL is not a valid PostgreSQL URL.");
      }
      if (!["postgres:", "postgresql:"].includes(parsed.protocol))
        throw new Error("DATABASE_URL must be a PostgreSQL connection string.");
      const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
      // Explicit certificate verification; do not disable TLS validation for cloud credentials.
      for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert"])
        parsed.searchParams.delete(key);
      this.pool = new Pool({
        connectionString: parsed.toString(),
        ssl: local ? undefined : { rejectUnauthorized: true },
        max: 3,
        connectionTimeoutMillis: 15000,
        idleTimeoutMillis: 10000,
        allowExitOnIdle: true,
      });
      this.pool.on("error", () =>
        console.error(
          "An idle database connection closed. The next request will reconnect.",
        ),
      );
    } else {
      const path = process.env.DATABASE_PATH || "data/twiggy.sqlite";
      mkdirSync(dirname(resolve(path)), { recursive: true });
      this.sqlite = new Database(path);
      this.sqlite.pragma("journal_mode = WAL");
      this.sqlite.pragma("foreign_keys = ON");
      this.sqlite.pragma("busy_timeout = 5000");
    }
  }
  private async queued<T>(fn: () => T | Promise<T>): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
  private sql(text: string) {
    let index = 0;
    return text
      .replace(/\?/g, () => `$${++index}`)
      .replace(/INSERT OR IGNORE INTO/i, "INSERT INTO");
  }
  private async query(
    text: string,
    params: any[],
    kind: "get" | "all" | "run",
  ): Promise<any> {
    if (this.pool) {
      const client = this.context.getStore()?.client || this.pool;
      let sql = this.sql(text);
      if (/INSERT OR IGNORE INTO/i.test(text)) sql += " ON CONFLICT DO NOTHING";
      const result = await client.query(sql, params);
      return kind === "get"
        ? result.rows[0]
        : kind === "all"
          ? result.rows
          : { changes: result.rowCount || 0 };
    }
    const run = () => {
      const statement = this.sqlite!.prepare(text);
      return kind === "get"
        ? statement.get(...params)
        : kind === "all"
          ? statement.all(...params)
          : statement.run(...params);
    };
    return this.context.getStore() ? run() : this.queued(run);
  }
  prepare(text: string) {
    return {
      get: (...params: any[]) => this.query(text, params, "get"),
      all: (...params: any[]): Promise<any[]> =>
        this.query(text, params, "all"),
      run: (...params: any[]) => this.query(text, params, "run"),
    };
  }
  async exec(text: string) {
    if (this.pool) {
      await (this.context.getStore()?.client || this.pool).query(text);
      return;
    }
    if (this.context.getStore()) this.sqlite!.exec(text);
    else await this.queued(() => this.sqlite!.exec(text));
  }
  transaction<T>(fn: () => T | Promise<T>) {
    return async (): Promise<T> => {
      const existing = this.context.getStore();
      if (existing) {
        const name = `twiggy_sp_${++existing.savepoint}`;
        await this.exec(`SAVEPOINT ${name}`);
        try {
          const result = await fn();
          await this.exec(`RELEASE SAVEPOINT ${name}`);
          return result;
        } catch (error) {
          await this.exec(`ROLLBACK TO SAVEPOINT ${name}`);
          await this.exec(`RELEASE SAVEPOINT ${name}`);
          throw error;
        }
      }
      if (this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query("BEGIN");
          return await this.context.run({ client, savepoint: 0 }, async () => {
            try {
              const result = await fn();
              await client.query("COMMIT");
              return result;
            } catch (error) {
              await client.query("ROLLBACK");
              throw error;
            }
          });
        } finally {
          client.release();
        }
      }
      return this.queued(() =>
        this.context.run({ savepoint: 0 }, async () => {
          this.sqlite!.exec("BEGIN IMMEDIATE");
          try {
            const result = await fn();
            this.sqlite!.exec("COMMIT");
            return result;
          } catch (error) {
            this.sqlite!.exec("ROLLBACK");
            throw error;
          }
        }),
      );
    };
  }
  async lockUser(uid: string) {
    if (!this.context.getStore())
      throw new Error("User locking requires a transaction");
    await this.prepare(
      `SELECT id FROM users WHERE id=?${this.postgres ? " FOR UPDATE" : ""}`,
    ).get(uid);
  }
  async close() {
    if (this.pool) await this.pool.end();
    else await this.queued(() => this.sqlite!.close());
  }
}
