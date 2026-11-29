/**
 * Creates (or re-invites) an organiser and prints a one-time link to set
 * their password. Use it once at launch for the first admin; after that,
 * admins invite people from the dashboard (Team page).
 *
 *   npm run invite -- --email someone@novasbe.pt --name "Full Name" --role admin
 *
 * Works against Neon when DATABASE_URL is set, otherwise the local database.
 */
import { createHash, randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { and, eq, isNull, sql } from "drizzle-orm";
import { openDb } from "./db.mts";
import * as s from "../src/db/schema.ts";

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string", default: "admin" } },
});
const email = values.email?.trim().toLowerCase();
const role = values.role as "admin" | "trainer" | "events_manager";
if (!email || !["admin", "trainer", "events_manager"].includes(role)) {
  console.error('Usage: npm run invite -- --email you@example.com --name "Full Name" [--role admin|trainer|events_manager]');
  process.exit(1);
}

const { db, target, close } = await openDb();
let [org] = await db.select().from(s.organisers).where(sql`lower(${s.organisers.email}) = ${email}`);
if (!org) {
  if (!values.name) {
    console.error("New organiser: please pass --name too.");
    process.exit(1);
  }
  [org] = await db.insert(s.organisers).values({ email, name: values.name, role, status: "approved" }).returning();
}

const token = randomBytes(32).toString("base64url");
const now = new Date();
await db
  .update(s.accountLinks)
  .set({ usedAt: now })
  .where(and(eq(s.accountLinks.organiserId, org.id), isNull(s.accountLinks.usedAt)));
await db.insert(s.accountLinks).values({
  organiserId: org.id,
  purpose: org.passwordHash ? "reset" : "invite",
  tokenHash: createHash("sha256").update(token).digest("hex"),
  expiresAt: new Date(now.getTime() + 7 * 24 * 3_600_000),
});
await close();

const base = process.env.APP_URL ?? "http://localhost:3000";
console.log(`${org.name} (${org.role}) on ${target}`);
console.log(`One-time link, valid 7 days:\n${base}/set-password/${token}`);
