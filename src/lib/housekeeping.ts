import "server-only";
import { and, eq, isNull, lt, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { bookings, sessions, rateLimits } = schema;

/** GDPR: names and emails are kept this long after a person's last session. */
export const KEEP_PERSONAL_DATA_MONTHS = 12;

/**
 * Payment-link bookings whose 24 h hold ran out unpaid become "expired".
 * (Their spot is already free the moment the hold ends; this makes the
 * status match, so lists and counts don't show them as waiting.)
 */
export async function expireHolds(now = new Date()) {
  const rows = await db
    .update(bookings)
    .set({ status: "expired" })
    .where(and(eq(bookings.status, "pending_payment"), lte(bookings.holdExpiresAt, now)))
    .returning({ id: bookings.id });
  return rows.length;
}

/**
 * Removes name and email from every booking of a person whose last session
 * ended more than 12 months ago (as promised on the booking form). The
 * booking rows stay, with session, price and payment status, so earnings
 * history is unchanged. A person is recognised by their email address.
 */
export async function anonymiseOldBookings(now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - KEEP_PERSONAL_DATA_MONTHS);

  const lastSession = db
    .select({ email: sql`lower(${bookings.email})`.as("email") })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.id, bookings.sessionId))
    .where(isNull(bookings.anonymisedAt))
    .groupBy(sql`lower(${bookings.email})`)
    .having(sql`max(${sessions.endsAt}) < ${cutoff}`);

  const rows = await db
    .update(bookings)
    .set({
      fullName: "Removed (privacy)",
      // Unique per booking, so the one-booking-per-email rule never clashes.
      email: sql`'removed-' || ${bookings.id} || '@anonymised.invalid'`,
      anonymisedAt: now,
    })
    .where(and(isNull(bookings.anonymisedAt), sql`lower(${bookings.email}) in (select email from ${lastSession.as("old")})`))
    .returning({ id: bookings.id });
  return rows.length;
}

/** Drops rate-limit counters that are over a day old. */
export async function pruneRateLimits(now = new Date()) {
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - 24 * 3_600_000)));
}

let lastRun = 0;
const EVERY_MS = 10 * 60_000;

/**
 * Runs the clean-up jobs at most every 10 minutes per server instance.
 * Called when organisers open the dashboard, so no scheduled job is needed.
 */
export async function tidyUp(now = new Date()) {
  if (now.getTime() - lastRun < EVERY_MS) return;
  lastRun = now.getTime();
  try {
    await expireHolds(now);
    await anonymiseOldBookings(now);
    await pruneRateLimits(now);
  } catch (err) {
    lastRun = 0; // try again next time
    console.error("Housekeeping failed", err);
  }
}
