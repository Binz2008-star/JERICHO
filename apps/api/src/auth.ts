import { betterAuth } from "better-auth";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import { ensureAuthSchema } from "./auth-schema.ts";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSyncType };

export type Auth = ReturnType<typeof betterAuth<any>>;

export interface AuthEnvironment {
  readonly BETTER_AUTH_SECRET?: string;
  readonly BETTER_AUTH_URL?: string;
  readonly JERICHO_AUTH_DB_PATH?: string;
  readonly JERICHO_WEB_ORIGIN?: string;
  readonly NODE_ENV?: string;
}

export function createAuth(env: AuthEnvironment = process.env): Auth {
  const isProduction = env.NODE_ENV === "production";
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters");
  }
  if (isProduction && (!env.BETTER_AUTH_URL || !env.JERICHO_WEB_ORIGIN)) {
    throw new Error("BETTER_AUTH_URL and JERICHO_WEB_ORIGIN must be set in production");
  }

  const dbPath = env.JERICHO_AUTH_DB_PATH ?? "./data/auth.sqlite";
  if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
  const database = new DatabaseSync(dbPath);
  ensureAuthSchema(database);

  return betterAuth({
    database,
    secret,
    baseURL: env.BETTER_AUTH_URL ?? "http://localhost:8787",
    basePath: "/api/auth",
    trustedOrigins: [env.JERICHO_WEB_ORIGIN ?? "http://localhost:5173", "http://localhost:8787"],
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    advanced: {
      useSecureCookies: isProduction,
      database: {
        generateId: () => crypto.randomUUID(),
      },
    },
  });
}
