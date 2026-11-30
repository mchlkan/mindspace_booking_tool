import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema } from "@/db";

const { rateLimits } = schema;

/** How many attempts each action allows per visitor and time window. */
export const LIMITS = {
  // Generous: students on campus wifi can share one IP address.
  booking: { max: 30, windowMinutes: 10 },
  signIn: { max: 10, windowMinutes: 15 },
  setPassword: { max: 10, windowMinutes: 15 },
} as const;

export type LimitName = keyof typeof LIMITS;

/**
 * Counts one attempt for `who` and says whether it's still allowed.
 * Fixed window, stored in Postgres so it works across serverless instances.
 */
export async function allowAttempt(name: LimitName, who: string, now = new Date()): Promise<boolean> {
  const { max, windowMinutes } = LIMITS[name];
  const key = `${name}:${createHash("sha256").update(who).digest("base64url").slice(0, 22)}`;
  const windowOpenedAfter = new Date(now.getTime() - windowMinutes * 60_000);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart: now, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.windowStart} <= ${windowOpenedAfter} then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${rateLimits.windowStart} <= ${windowOpenedAfter} then ${now} else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count });
  return row.count <= max;
}

/** The visitor's IP address as Vercel reports it ("local" in development). */
export async function visitorIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}
