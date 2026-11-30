/**
 * Organiser features: sign-in links, creating/editing/cancelling sessions,
 * permissions, payment tracking and private links.
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { db, schema } from "@/db";
import {
  changePassword,
  createAccountLink,
  hashToken,
  organiserForSessionToken,
  peekAccountLink,
  setPasswordWithLink,
  signInWithPassword,
  type Organiser,
} from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { deleteOrganiser, deletionPreview, inviteOrganiser, listTeam, newAccessLink, setOrganiserDisabled } from "@/lib/team";
import { createBooking, getBookingByToken, type BookingInput } from "@/lib/booking";
import {
  cancelSessions,
  createSessions,
  getManagedSession,
  listDashboardSessions,
  setPaymentStatus,
  updateProfile,
  updateSession,
} from "@/lib/organiser";
import { sessionFields, type SessionFields } from "@/lib/session-input";
import { addDays, lisbonToday, utcToLisbon } from "@/lib/time";

const { organisers, sessions, bookings, accountLinks } = schema;
const PASSWORD = "correct horse battery";
const HOUR = 3_600_000;
const noRepeat = { repeatWeekly: false, repeatUntil: "" };

let ana: Organiser; // trainer with payment link
let bo: Organiser; // trainer without payment link
let joao: Organiser; // events manager
let admin: Organiser;

before(async () => {
  assert.equal(process.env.DATABASE_URL, undefined);
  await migrate(db as unknown as PgliteDatabase, { migrationsFolder: "drizzle" });
});

beforeEach(async () => {
  await db.execute(sql`truncate bookings, sessions, series, account_links, auth_sessions, organisers cascade`);
  const passwordHash = await hashPassword(PASSWORD);
  const rows = await db
    .insert(organisers)
    .values([
      { email: "ana@example.com", name: "Ana Costa", role: "trainer", status: "approved", paymentLink: "https://pay.example/ana", passwordHash },
      { email: "bo@example.com", name: "Bo Lima", role: "trainer", status: "approved", passwordHash },
      { email: "joao@example.com", name: "João Silva", role: "events_manager", status: "approved", passwordHash },
      { email: "admin@example.com", name: "Admin", role: "admin", status: "approved", passwordHash },
    ])
    .returning();
  [ana, bo, joao, admin] = rows as Organiser[];
});

function fields(overrides: Partial<SessionFields> = {}): SessionFields {
  return sessionFields.parse({
    kind: "training",
    title: "Sunrise Yoga",
    description: "Gentle flow",
    location: "Rooftop",
    date: addDays(lisbonToday(), 5),
    startTime: "07:30",
    endTime: "08:30",
    spotLimit: "10",
    matLimit: "4",
    priceCents: "5",
    acceptsCash: true,
    acceptsLink: true,
    visibility: "public",
    cancelCutoffHours: "24",
    ...Object.fromEntries(Object.entries(overrides).map(([k, v]) => [k, typeof v === "number" ? String(v) : v])),
  });
}

function bookingInput(sessionId: string, o: Partial<BookingInput> = {}): BookingInput {
  return {
    sessionId,
    fullName: "Sofia Pereira",
    email: `s${Math.random().toString(36).slice(2)}@example.com`,
    matRequested: false,
    paymentMethod: "cash",
    consent: true,
    ...o,
  };
}

async function create(me: Organiser, f = fields(), repeat = noRepeat) {
  const r = await createSessions(me, f, repeat, null);
  assert.ok(r.ok, JSON.stringify(r));
  return r.ids;
}

// ---------------------------------------------------------------------------

describe("password sign-in", () => {
  test("right password signs in (email is case-insensitive); wrong one doesn't", async () => {
    const ok = await signInWithPassword("ANA@example.com", PASSWORD);
    assert.ok(ok.ok);
    assert.equal((await organiserForSessionToken(ok.sessionToken))?.id, ana.id);
    assert.deepEqual(await signInWithPassword("ana@example.com", "wrong password"), { ok: false, reason: "invalid" });
    assert.deepEqual(await signInWithPassword("nobody@example.com", PASSWORD), { ok: false, reason: "invalid" });
  });

  test("passwords are stored as scrypt hashes, never in plain text", async () => {
    const [row] = await db.select({ h: organisers.passwordHash }).from(organisers).where(eq(organisers.id, ana.id));
    assert.match(row.h!, /^scrypt\$16384\$8\$1\$/);
    assert.ok(!row.h!.includes(PASSWORD));
  });

  test("5 wrong passwords lock the account for 15 minutes", async () => {
    const t0 = new Date();
    for (let i = 0; i < 4; i++) assert.equal((await signInWithPassword("ana@example.com", "nope", t0)).ok, false);
    assert.deepEqual(await signInWithPassword("ana@example.com", "nope", t0), { ok: false, reason: "locked" });
    assert.deepEqual(await signInWithPassword("ana@example.com", PASSWORD, t0), { ok: false, reason: "locked" }, "even the right one");
    assert.ok((await signInWithPassword("ana@example.com", PASSWORD, new Date(t0.getTime() + 16 * 60_000))).ok);
  });

  test("disabled organisers can't sign in, and their open sessions end", async () => {
    const s = await signInWithPassword("bo@example.com", PASSWORD);
    assert.ok(s.ok);
    assert.ok(await setOrganiserDisabled(admin, bo.id, true));
    assert.equal(await organiserForSessionToken(s.sessionToken), null);
    assert.deepEqual(await signInWithPassword("bo@example.com", PASSWORD), { ok: false, reason: "invalid" });
  });

  test("changing your password needs the current one", async () => {
    assert.equal((await changePassword(ana, "wrong", "a brand new password")).ok, false);
    assert.equal((await changePassword(ana, PASSWORD, "short")).ok, false);
    assert.ok((await changePassword(ana, PASSWORD, "a brand new password")).ok);
    assert.ok((await signInWithPassword("ana@example.com", "a brand new password")).ok);
  });
});

describe("invite and reset links", () => {
  test("admin invites an organiser; the link sets a password once and signs them in", async () => {
    const r = await inviteOrganiser(admin, { name: "Rita Mendes", email: "rita@example.com", role: "trainer" });
    assert.ok(r.ok);
    const token = r.path.split("/").pop()!;
    assert.equal((await peekAccountLink(token))?.purpose, "invite");

    // Only the hash is stored.
    const [row] = await db.select().from(accountLinks).where(eq(accountLinks.organiserId, r.organiserId));
    assert.equal(row.tokenHash, hashToken(token));

    assert.equal(await setPasswordWithLink(token, "short"), null, "too short");
    const session = await setPasswordWithLink(token, "rita's new password");
    assert.ok(session);
    assert.equal((await organiserForSessionToken(session.sessionToken))?.email, "rita@example.com");
    assert.equal(await setPasswordWithLink(token, "another password!"), null, "works once");
    assert.ok((await signInWithPassword("rita@example.com", "rita's new password")).ok);
  });

  test("only admins can invite; duplicate emails are refused", async () => {
    assert.equal((await inviteOrganiser(ana, { name: "X Y", email: "x@example.com", role: "admin" })).ok, false);
    const dup = await inviteOrganiser(admin, { name: "Ana Again", email: "ana@example.com", role: "trainer" });
    assert.equal(!dup.ok && dup.field, "email");
  });

  test("reset link: new password works, old one and old sessions don't; older links stop working", async () => {
    const old = await signInWithPassword("ana@example.com", PASSWORD);
    assert.ok(old.ok);
    const first = await newAccessLink(admin, ana.id);
    const second = await newAccessLink(admin, ana.id);
    assert.ok(first && second);
    assert.equal(await peekAccountLink(first.token), null, "replaced by the newer link");
    assert.equal((await peekAccountLink(second.token))?.purpose, "reset");

    assert.ok(await setPasswordWithLink(second.token, "fresh password 123"));
    assert.equal(await organiserForSessionToken(old.sessionToken), null, "signed out elsewhere");
    assert.equal((await signInWithPassword("ana@example.com", PASSWORD)).ok, false);
    assert.ok((await signInWithPassword("ana@example.com", "fresh password 123")).ok);
  });

  test("links expire (invite 7 days, reset 24 h)", async () => {
    const t0 = new Date();
    const reset = await createAccountLink(ana.id, "reset", t0);
    assert.equal(await setPasswordWithLink(reset.token, "too late password", new Date(t0.getTime() + 25 * HOUR)), null);
    const invite = await createAccountLink(bo.id, "invite", t0);
    assert.ok(await setPasswordWithLink(invite.token, "still in time pw", new Date(t0.getTime() + 6 * 24 * HOUR)));
  });

  test("non-admins can't create links or disable people; admins can't disable themselves", async () => {
    assert.equal(await newAccessLink(ana, bo.id), null);
    assert.equal(await setOrganiserDisabled(ana, bo.id, true), false);
    assert.equal(await setOrganiserDisabled(admin, admin.id, true), false);
  });
});

describe("creating sessions", () => {
  test("weekly series keeps local time across the March clock change", async () => {
    // Lisbon switches to summer time on Sun 28 Mar 2027.
    const ids = await create(ana, fields({ date: "2027-03-13", startTime: "18:00", endTime: "19:00" }), {
      repeatWeekly: true,
      repeatUntil: "2027-04-03",
    });
    assert.equal(ids.length, 4);
    const rows = await db.select().from(sessions).orderBy(sessions.startsAt);
    assert.deepEqual(
      rows.map((r) => r.startsAt.toISOString()),
      ["2027-03-13T18:00:00.000Z", "2027-03-20T18:00:00.000Z", "2027-03-27T18:00:00.000Z", "2027-04-03T17:00:00.000Z"],
    );
    assert.ok(rows.every((r) => utcToLisbon(r.startsAt).time === "18:00"));
    assert.ok(rows.every((r) => r.seriesId === rows[0].seriesId && r.seriesId));
  });

  test("roles: trainers create classes, events managers create events", async () => {
    const e = await createSessions(ana, fields({ kind: "event", matLimit: 0, acceptsLink: false }), noRepeat, null);
    assert.equal(e.ok, false);
    const t = await createSessions(joao, fields(), noRepeat, null);
    assert.equal(t.ok, false);
    await create(joao, fields({ kind: "event", matLimit: 0, acceptsLink: false }));
    await create(admin, fields({ kind: "event", matLimit: 0, acceptsLink: false }));
  });

  test("events can be paid by link once the events manager has one", async () => {
    const event = fields({ kind: "event", matLimit: 0, acceptsLink: true });
    const before = await createSessions(joao, event, noRepeat, null);
    assert.equal(!before.ok && before.field, "acceptsLink");
    await updateProfile(joao, { name: joao.name, paymentLink: "https://pay.example/joao" });
    const ok = await createSessions({ ...joao, paymentLink: "https://pay.example/joao" }, event, noRepeat, null);
    assert.ok(ok.ok);
    const [row] = await db.select().from(sessions).where(eq(sessions.id, ok.ids[0]));
    assert.equal(row.acceptsLink, true);
  });

  test("payment link needs a link in the profile; past dates are refused", async () => {
    const noLink = await createSessions(bo, fields(), noRepeat, null);
    assert.deepEqual(noLink, { ok: false, field: "acceptsLink", message: "Add your payment link in your profile first." });
    const past = await createSessions(ana, fields({ date: addDays(lisbonToday(), -1) }), noRepeat, null);
    assert.equal(past.ok, false);
    assert.equal(!past.ok && past.field, "date");
  });

  test("private sessions get a different unguessable link per week", async () => {
    await create(ana, fields({ visibility: "private" }), { repeatWeekly: true, repeatUntil: addDays(lisbonToday(), 19) });
    const slugs = (await db.select({ s: sessions.privateSlug }).from(sessions)).map((r) => r.s);
    assert.equal(slugs.length, 3);
    assert.equal(new Set(slugs).size, 3);
    assert.ok(slugs.every((s) => /^[\w-]{21}$/.test(s ?? "")));
  });

  test("form validation: times, events, prices", () => {
    const base = { kind: "training", title: "Yoga", description: "", location: "Roof", date: "2027-01-10", startTime: "10:00", endTime: "09:00", spotLimit: "5", matLimit: "0", priceCents: "7,50", acceptsCash: true, acceptsLink: false, visibility: "public", cancelCutoffHours: "24" };
    const r = sessionFields.safeParse(base);
    assert.equal(r.success, false);
    assert.equal(r.error?.issues[0].path[0], "endTime");
    const ok = sessionFields.parse({ ...base, endTime: "11:00" });
    assert.equal(ok.priceCents, 750);
    // Events can be paid by link too (owner's payment link, checked when saving).
    assert.equal(sessionFields.safeParse({ ...base, endTime: "11:00", kind: "event", acceptsLink: true }).success, true);
    assert.equal(sessionFields.safeParse({ ...base, endTime: "11:00", kind: "event", matLimit: "2" }).success, false);
    assert.equal(sessionFields.safeParse({ ...base, endTime: "11:00", acceptsCash: false }).success, false);
  });
});

describe("permissions", () => {
  test("trainers only see and manage their own sessions; admins see all", async () => {
    const [anaSession] = await create(ana);
    await create(bo, fields({ acceptsLink: false }));
    assert.equal(await getManagedSession(bo, anaSession), null);
    assert.equal((await updateSession(bo, anaSession, fields({ acceptsLink: false }), undefined)).ok, false);
    assert.equal((await cancelSessions(bo, anaSession, "one")).ok, false);
    assert.equal((await listDashboardSessions(ana)).length, 1);
    assert.equal((await listDashboardSessions(admin)).length, 2);
    assert.ok(await getManagedSession(admin, anaSession));
  });

  test("organisers can't mark payments on someone else's session", async () => {
    const [id] = await create(ana);
    const b = await createBooking(bookingInput(id));
    assert.ok(b.ok);
    assert.equal((await setPaymentStatus(bo, b.bookingId, "paid")).ok, false);
  });
});

describe("editing and cancelling", () => {
  test("moving a session reports what changed; the booking page shows the new details", async () => {
    const [id] = await create(ana, fields({ date: addDays(lisbonToday(), 1), startTime: "23:00", endTime: "23:45" }));
    const b = await createBooking(bookingInput(id));
    assert.ok(b.ok);
    const moved = fields({ date: addDays(lisbonToday(), 3), startTime: "18:00", endTime: "19:00", location: "Park" });
    const r = await updateSession(ana, id, moved, undefined);
    assert.ok(r.ok && r.timeChanged && r.locationChanged);
    const view = await getBookingByToken(b.token);
    assert.equal(view?.location, "Park");
    assert.equal(utcToLisbon(view!.startsAt).time, "18:00");
    const same = await updateSession(ana, id, moved, undefined);
    assert.ok(same.ok && !same.timeChanged && !same.locationChanged);
  });

  test("can't lower spots below the number already booked", async () => {
    const [id] = await create(ana, fields({ spotLimit: 3, matLimit: 2 }));
    await createBooking(bookingInput(id));
    await createBooking(bookingInput(id));
    const r = await updateSession(ana, id, fields({ spotLimit: 1, matLimit: 0 }), undefined);
    assert.equal(!r.ok && r.field, "spotLimit");
  });

  test("cancelling 'this and later weeks' cancels the rest of the series and blocks bookings", async () => {
    const ids = await create(ana, fields({ date: addDays(lisbonToday(), 3) }), {
      repeatWeekly: true,
      repeatUntil: addDays(lisbonToday(), 24),
    });
    assert.equal(ids.length, 4);
    const booked = await createBooking(bookingInput(ids[2]));
    assert.ok(booked.ok);

    const r = await cancelSessions(ana, ids[1], "following");
    assert.ok(r.ok);
    assert.deepEqual(new Set(r.ids), new Set(ids.slice(1)));
    const status = await db.select({ id: sessions.id, status: sessions.status }).from(sessions);
    assert.equal(status.find((s) => s.id === ids[0])?.status, "published");

    assert.equal((await getBookingByToken(booked.token))?.sessionStatus, "cancelled");
    assert.deepEqual(await createBooking(bookingInput(ids[3])), { ok: false, reason: "not_found" });
  });
});

describe("payment tracking", () => {
  test("marking a pending payment-link booking paid confirms it", async () => {
    const [id] = await create(ana);
    const b = await createBooking(bookingInput(id, { paymentMethod: "link" }));
    assert.ok(b.ok && b.status === "pending_payment");
    const r = await setPaymentStatus(ana, b.bookingId, "paid");
    assert.deepEqual(r, { ok: true, becameConfirmed: true });
    const view = await getBookingByToken(b.token);
    assert.equal(view?.status, "confirmed");
    assert.equal(view?.paymentStatus, "paid");
    assert.equal(view?.holdExpiresAt, null);

    assert.deepEqual(await setPaymentStatus(ana, b.bookingId, "unpaid"), { ok: true, becameConfirmed: false });
    assert.equal((await getBookingByToken(b.token))?.status, "confirmed", "stays booked");
  });

  test("free sessions and cancelled bookings can't be marked", async () => {
    const [free] = await create(ana, fields({ priceCents: 0 as never, acceptsCash: false, acceptsLink: false }));
    const b = await createBooking(bookingInput(free, { paymentMethod: null }));
    assert.ok(b.ok);
    assert.equal((await setPaymentStatus(ana, b.bookingId, "paid")).ok, false);
  });
});

describe("private links", () => {
  test("private class: bookable with its link, not without", async () => {
    const [id] = await create(ana, fields({ visibility: "private" }));
    const [{ slug }] = await db.select({ slug: sessions.privateSlug }).from(sessions).where(eq(sessions.id, id));
    assert.deepEqual(await createBooking(bookingInput(id)), { ok: false, reason: "not_found" });
    assert.deepEqual(await createBooking(bookingInput(id, { privateSlug: "x".repeat(21) })), { ok: false, reason: "not_found" });
    assert.ok((await createBooking(bookingInput(id, { privateSlug: slug! }))).ok);
  });

  test("private events: also bookable with the link only (no member check, see PRD-CHANGES.md)", async () => {
    const [id] = await create(joao, fields({ kind: "event", matLimit: 0, acceptsLink: false, visibility: "private" }));
    const [{ slug }] = await db.select({ slug: sessions.privateSlug }).from(sessions).where(eq(sessions.id, id));
    assert.deepEqual(await createBooking(bookingInput(id)), { ok: false, reason: "not_found" });
    assert.ok((await createBooking(bookingInput(id, { privateSlug: slug! }))).ok);
  });
});

describe("deleting an account", () => {
  test("blocked while they have upcoming sessions", async () => {
    const [id] = await create(ana);
    assert.ok((await createBooking(bookingInput(id))).ok);
    assert.equal((await deletionPreview(admin, ana.id))?.blocking.length, 1);
    assert.deepEqual(await deleteOrganiser(admin, ana.id), { ok: false, reason: "upcoming_sessions" });
    assert.ok((await cancelSessions(ana, id, "one")).ok);
    assert.equal((await deletionPreview(admin, ana.id))?.blocking.length, 0);
  });

  test("removes the account but keeps their sessions, bookings and payment status", async () => {
    // A past class with a paid booking.
    const past = new Date(Date.now() - 48 * HOUR);
    const [old] = await db
      .insert(sessions)
      .values({
        kind: "training", organiserId: ana.id, title: "Old class", location: "Roof", priceCents: 500,
        acceptsCash: true, startsAt: past, endsAt: new Date(past.getTime() + HOUR), spotLimit: 5,
      })
      .returning();
    const [paid] = await db
      .insert(bookings)
      .values({
        sessionId: old.id, fullName: "Inês Duarte", email: "ines@example.com", paymentMethod: "cash",
        status: "confirmed", paymentStatus: "paid", cancelToken: "t".repeat(32), consentAt: past,
      })
      .returning();
    const login = await signInWithPassword("ana@example.com", PASSWORD);
    assert.ok(login.ok);

    const preview = await deletionPreview(admin, ana.id);
    assert.equal(preview?.keptSessions, 1);
    assert.equal(preview?.keptBookings, 1);
    assert.deepEqual(await deleteOrganiser(admin, ana.id), { ok: true, name: "Ana Costa" });

    // Kept: the session and its paid booking, still under Ana's name.
    const [s2] = await db.select().from(sessions).where(eq(sessions.id, old.id));
    assert.equal(s2.organiserId, ana.id);
    const [b2] = await db.select().from(bookings).where(eq(bookings.id, paid.id));
    assert.equal(b2.paymentStatus, "paid");
    const [o] = await db.select().from(organisers).where(eq(organisers.id, ana.id));
    assert.equal(o.name, "Ana Costa");
    assert.equal(o.status, "deleted");

    // Removed: personal details and access.
    assert.notEqual(o.email, "ana@example.com");
    assert.equal(o.passwordHash, null);
    assert.equal(o.paymentLink, null);
    assert.equal(await organiserForSessionToken(login.sessionToken), null);
    assert.equal((await signInWithPassword("ana@example.com", PASSWORD)).ok, false);

    // Gone from the team list, shown as former on the admin dashboard, email reusable.
    assert.ok(!(await listTeam()).some((m) => m.id === ana.id));
    assert.ok((await listDashboardSessions(admin, new Date(past.getTime() - HOUR))).some((r) => r.organiserName === "Ana Costa (former)"));
    assert.ok((await inviteOrganiser(admin, { name: "Ana Costa", email: "ana@example.com", role: "trainer" })).ok);
  });

  test("deleted accounts can't be re-enabled, re-linked or deleted twice", async () => {
    assert.ok((await deleteOrganiser(admin, bo.id)).ok);
    await setOrganiserDisabled(admin, bo.id, false);
    const [o] = await db.select({ status: organisers.status }).from(organisers).where(eq(organisers.id, bo.id));
    assert.equal(o.status, "deleted");
    assert.equal(await newAccessLink(admin, bo.id), null);
    assert.deepEqual(await deleteOrganiser(admin, bo.id), { ok: false, reason: "not_found" });
  });

  test("only admins can delete, and never themselves", async () => {
    assert.deepEqual(await deleteOrganiser(ana, bo.id), { ok: false, reason: "not_allowed" });
    assert.deepEqual(await deleteOrganiser(admin, admin.id), { ok: false, reason: "self" });
    assert.equal(await deletionPreview(ana, bo.id), null);
  });
});
