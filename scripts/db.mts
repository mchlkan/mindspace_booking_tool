/**
 * Standalone DB connection for scripts (migrate, seed), outside Next.js.
 * Same rule as src/db/index.ts: Neon when DATABASE_URL is set, else local PGlite.
 */
import "dotenv/config";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { migrate as migrateNeon } from "drizzle-orm/neon-serverless/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";

const MIGRATIONS = { migrationsFolder: "./drizzle" };

export async function openDb() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url });
    const db = drizzleNeon({ client: pool, schema, casing: "snake_case" });
    return {
      db,
      target: `Neon (${new URL(url).host})`,
      migrate: () => migrateNeon(db, MIGRATIONS),
      close: () => pool.end(),
    };
  }
  // The local database can only be used by one program at a time. If the app
  // is running, its copy wouldn't see our changes (and could overwrite them).
  if (await localAppIsRunning()) {
    console.error(
      "The app is running (npm run dev) and holds the local database.\n" +
        "Stop it first (Ctrl+C in its terminal), run this command again, then start the app again.",
    );
    process.exit(1);
  }
  const client = new PGlite(".pglite");
  const db = drizzlePglite({ client, schema, casing: "snake_case" });
  return {
    db: db as unknown as NeonDatabase<typeof schema>,
    target: "local PGlite (./.pglite)",
    migrate: () => migratePglite(db, MIGRATIONS),
    close: () => client.close(),
  };
}

export async function localAppIsRunning() {
  const port = process.env.PORT ?? "3000";
  try {
    await fetch(`http://localhost:${port}/manifest.webmanifest`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}
