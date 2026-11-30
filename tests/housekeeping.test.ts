/**
 * Expired holds, GDPR anonymising, rate limits and the earnings overview.
 * Run with `npm test`.
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { db, schema } from "@/db";
import type { Organiser } from "@/lib/auth";
import { getEarnings } from "@/lib/earnings";
import { anonymiseOldBookings, expireHolds } from "@/lib/housekeeping";
import { allowAttempt, LIMITS } from "@/lib/rate-limit";

const { organisers, sessions, bookings, rateLimits } = schema;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let ana: Organiser;
let bo: Organiser;
let admin: Organiser;

before(async () => {
  assert.equal(process.env.DATABASE_URL, undefined, "Tests must not run against a real database");
  await migrate(db as unknown as PgliteDatabase, { migrationsFolder: "drizzle" });
});

beforeEach(async () => {
  await db.execute(sql`truncate bookings, sessions, organisers, rate_limits cascade`);
  [ana, bo, admin] = (await db
    .insert(organisers)
    .values([
      { email: "ana@example.com", name: "Ana", role: "trainer", status: "approved" },
      { email: "bo@example.com", name: "Bo", role: "trainer", status: "approved" },
      { email: "admin@example.com", name: "Admin", role: "admin", status: "approved" },
    ])
    .returning()) as Organiser[];
});

async function session(startsAt: Date, o: Partial<typeof sessions.$inferInsert> = {}) {
  const [s] = await db
    .insert(sessions)
    .values({
      kind: "training",
      organiserId: ana.id,
      title: "Yoga",
      location: "Roof",
      startsAt,
      endsAt: new Date(startsAt.getTime() + HOUR),
      spotLimit: 10,
      priceCents: 500,
      acceptsCash: true,
      ...o,
    })
    .returning();
  return s;
}

let n = 0;
async function book(sessionId: string, o: Partial<typeof bookings.$inferInsert> = {}) {
  n += 1;
  const [b] = await db
    .insert(bookings)
    .values({
      sessionId,
      fullName: "Marta Silva",
      email: "marta@example.com",
      status: "confirmed",
      paymentMethod: "cash",
      cancelToken: `token-${n}-${Math.random()}`,
      consentAt: new Date(),
      ...o,
    })
    .returning();
  return b;
}

describe("expired payment holds", () => {
  test("holds that ran out become expired; running ones stay", async () => {
    const s = await session(new Date(Date.now() + 3 * DAY));
    const old = await book(s.id, { email: "a@x.com", status: "pending_payment", paymentMethod: "link", holdExpiresAt: new Date(Date.now() - HOUR) });
    const fresh = await book(s.id, { email: "b@x.com", status: "pending_payment", paymentMethod: "link", holdExpiresAt: new Date(Date.now() + HOUR) });
    assert.equal(await expireHolds(), 1);
    const rows = await db.select().from(bookings);
    assert.equal(rows.find((r) => r.id === old.id)?.status, "expired");
    assert.equal(rows.find((r) => r.id === fresh.id)?.status, "pending_payment");
  });
});

describe("GDPR: names and emails removed 12 months after the last session", () => {
  test("only people whose last session is over 12 months ago", async () => {
    const now = new Date("2027-06-01T12:00:00Z");
    const longAgo = await session(new Date("2026-03-01T10:00:00Z"));
    const recent = await session(new Date("2026-09-01T10:00:00Z"));
    const gone = await book(longAgo.id, { email: "gone@example.com", paymentStatus: "paid" });
    // Still around: an old booking, but also a recent one.
    const back1 = await book(longAgo.id, { email: "Back@example.com" });
    const back2 = await book(recent.id, { email: "back@example.com" });

    assert.equal(await anonymiseOldBookings(now), 1);
    const rows = await db.select().from(bookings);
    const g = rows.find((r) => r.id === gone.id)!;
    assert.equal(g.fullName, "Removed (privacy)");
    assert.equal(g.email, `removed-${gone.id}@anonymised.invalid`);
    assert.ok(g.anonymisedAt);
    // Money history stays.
    assert.equal(g.paymentStatus, "paid");
    assert.equal(g.sessionId, longAgo.id);
    for (const id of [back1.id, back2.id]) assert.equal(rows.find((r) => r.id === id)?.anonymisedAt, null);

    // Running again changes nothing.
    assert.equal(await anonymiseOldBookings(now), 0);
  });
});

describe("rate limits", () => {
  test("allows up to the limit per window, then refuses; a new window starts over", async () => {
    const { max, windowMinutes } = LIMITS.signIn;
    const t0 = new Date("2027-01-01T10:00:00Z");
    for (let i = 0; i < max; i++) assert.equal(await allowAttempt("signIn", "1.2.3.4", t0), true);
    assert.equal(await allowAttempt("signIn", "1.2.3.4", t0), false);
    // Someone else isn't affected, nor is another action.
    assert.equal(await allowAttempt("signIn", "5.6.7.8", t0), true);
    assert.equal(await allowAttempt("booking", "1.2.3.4", t0), true);
    const later = new Date(t0.getTime() + windowMinutes * 60_000 + 1000);
    assert.equal(await allowAttempt("signIn", "1.2.3.4", later), true);
  });

  test("stores a hash, never the IP address", async () => {
    await allowAttempt("booking", "203.0.113.9");
    const [row] = await db.select().from(rateLimits);
    assert.ok(!row.key.includes("203.0.113.9"));
  });
});

describe("earnings overview", () => {
  test("adds up paid, says paid and unpaid per month and organiser", async () => {
    const nov = await session(new Date("2026-11-10T18:00:00Z"));
    const dec = await session(new Date("2026-12-31T23:30:00Z"), { priceCents: 700, organiserId: bo.id }); // Lisbon is UTC+0 in winter: still December
    const cancelled = await session(new Date("2026-11-12T18:00:00Z"), { status: "cancelled" });
    const free = await session(new Date("2026-11-13T18:00:00Z"), { priceCents: 0, acceptsCash: false });

    await book(nov.id, { email: "1@x.com", paymentStatus: "paid" });
    await book(nov.id, { email: "2@x.com", paymentStatus: "reported_paid", paymentMethod: "link" });
    await book(nov.id, { email: "3@x.com" });
    await book(nov.id, { email: "4@x.com", status: "cancelled" }); // doesn't count
    await book(dec.id, { email: "5@x.com", paymentStatus: "paid" });
    await book(cancelled.id, { email: "6@x.com", paymentStatus: "paid" });
    await book(free.id, { email: "7@x.com", paymentMethod: null });

    const all = await getEarnings(admin);
    assert.deepEqual(all.total, { paid: 1200, saysPaid: 500, unpaid: 500, sessions: 2, bookings: 4 });
    assert.deepEqual(
      all.months.map((m) => [m.month, m.paid, m.saysPaid + m.unpaid]),
      [
        ["2026-12", 700, 0],
        ["2026-11", 500, 1000],
      ],
    );
    assert.deepEqual(all.people.map((p) => p.name), ["Ana", "Bo"]);

    // Trainers only see their own.
    const mine = await getEarnings(ana);
    assert.equal(mine.total.paid, 500);
    assert.equal(mine.people.length, 1);
  });

  test("deleted organisers stay in the history, marked former", async () => {
    const s = await session(new Date("2026-10-01T18:00:00Z"));
    await book(s.id, { paymentStatus: "paid" });
    await db.update(organisers).set({ status: "deleted" }).where(eq(organisers.id, ana.id));
    const e = await getEarnings(admin);
    assert.equal(e.people[0].name, "Ana (former)");
    assert.equal(e.total.paid, 500);
  });
});
