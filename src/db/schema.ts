import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const organiserRole = pgEnum("organiser_role", [
  "trainer",
  "events_manager",
  "admin",
]);

export const organiserStatus = pgEnum("organiser_status", [
  "pending",
  "approved",
  "disabled",
  // Account removed by an admin: no email, password or photo left; the row
  // stays only as the name on their past sessions (earnings history).
  "deleted",
]);

export const sessionKind = pgEnum("session_kind", ["training", "event"]);

export const sessionVisibility = pgEnum("session_visibility", [
  "public",
  "private",
]);

export const sessionStatus = pgEnum("session_status", [
  "published",
  "cancelled",
]);

export const paymentMethod = pgEnum("payment_method", ["cash", "link"]);

/** Lifecycle of a booking (does it hold a spot?). */
export const bookingStatus = pgEnum("booking_status", [
  "confirmed", // holds a spot (cash, or payment-link booking marked paid/reported)
  "pending_payment", // payment-link booking: holds a spot until hold_expires_at
  "cancelled", // cancelled by participant or because the session was cancelled
  "expired", // pending hold ran out unpaid
]);

/** Payment tracking only: no money passes through the app. */
export const paymentStatus = pgEnum("payment_status", [
  "unpaid",
  "reported_paid", // participant clicked "I've paid"
  "paid", // organiser confirmed
]);

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** Trainers, events managers and admins. Participants never get an account. */
export const organisers = pgTable(
  "organisers",
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    name: text().notNull(),
    photoUrl: text(),
    paymentLink: text(),
    /** scrypt hash; null until the organiser accepts their invite. */
    passwordHash: text(),
    /** Failed sign-ins in a row, and a short lock after too many. */
    failedLogins: smallint().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
    role: organiserRole().notNull(),
    status: organiserStatus().notNull().default("pending"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("organisers_email_idx").on(sql`lower(${t.email})`)],
);

/** A weekly recurring class. Generates one row in `sessions` per week. */
export const series = pgTable(
  "series",
  {
    id: uuid().primaryKey().defaultRandom(),
    organiserId: uuid()
      .notNull()
      .references(() => organisers.id),
    weekday: smallint().notNull(), // 0 = Sunday … 6 = Saturday
    startTime: time().notNull(), // local time, Europe/Lisbon
    durationMinutes: integer().notNull(),
    startsOn: date().notNull(),
    endsOn: date(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("series_weekday_range", sql`${t.weekday} between 0 and 6`)],
);

/** A single bookable class (training) or club event. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: sessionKind().notNull(),
    organiserId: uuid()
      .notNull()
      .references(() => organisers.id),
    seriesId: uuid().references(() => series.id),
    title: text().notNull(),
    description: text().notNull().default(""),
    location: text().notNull(),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    spotLimit: integer().notNull(),
    matLimit: integer().notNull().default(0), // trainings only
    priceCents: integer().notNull().default(0), // EUR
    acceptsCash: boolean().notNull().default(true),
    acceptsLink: boolean().notNull().default(false),
    visibility: sessionVisibility().notNull().default("public"),
    /** Unguessable URL slug for private sessions (nanoid, 21 chars). */
    privateSlug: text().unique(),
    bannerUrl: text(),
    status: sessionStatus().notNull().default("published"),
    cancelCutoffHours: integer().notNull().default(24),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sessions_starts_at_idx").on(t.startsAt),
    index("sessions_organiser_idx").on(t.organiserId),
    check("sessions_spot_limit_positive", sql`${t.spotLimit} > 0`),
    check("sessions_mat_limit_nonneg", sql`${t.matLimit} >= 0`),
    check("sessions_price_nonneg", sql`${t.priceCents} >= 0`),
    check("sessions_ends_after_start", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "sessions_has_payment_method",
      sql`${t.priceCents} = 0 or ${t.acceptsCash} or ${t.acceptsLink}`,
    ),
    check(
      "sessions_private_has_slug",
      sql`${t.visibility} = 'public' or ${t.privateSlug} is not null`,
    ),
  ],
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid().primaryKey().defaultRandom(),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    fullName: text().notNull(),
    email: text().notNull(),
    matRequested: boolean().notNull().default(false),
    paymentMethod: paymentMethod(), // null for free sessions
    status: bookingStatus().notNull(),
    paymentStatus: paymentStatus().notNull().default("unpaid"),
    /** Payment-link bookings only: spot is released after this time if unpaid. */
    holdExpiresAt: timestamp({ withTimezone: true }),
    /** Secret in the booking page URL (/b/[token]): view, pay, cancel. */
    cancelToken: text().notNull().unique(),
    consentAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp({ withTimezone: true }),
    /** Name and email removed (GDPR: 12 months after the person's last session). */
    anonymisedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("bookings_session_idx").on(t.sessionId),
    index("bookings_email_idx").on(sql`lower(${t.email})`),
    // One active booking per person per session.
    uniqueIndex("bookings_one_active_per_email")
      .on(t.sessionId, sql`lower(${t.email})`)
      .where(sql`${t.status} in ('confirmed', 'pending_payment')`),
  ],
);

// ---------------------------------------------------------------------------
// Organiser accounts: passwords set through one-time links from the admin
// Only SHA-256 hashes of tokens are stored, never the tokens themselves.
// ---------------------------------------------------------------------------

export const accountLinkPurpose = pgEnum("account_link_purpose", ["invite", "reset"]);

/** One-time invite / password-reset links the admin shares (chat, in person). */
export const accountLinks = pgTable(
  "account_links",
  {
    id: uuid().primaryKey().defaultRandom(),
    organiserId: uuid()
      .notNull()
      .references(() => organisers.id, { onDelete: "cascade" }),
    purpose: accountLinkPurpose().notNull(),
    tokenHash: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_links_organiser_idx").on(t.organiserId)],
);

/** Signed-in browser sessions (the cookie holds the token, the DB its hash). */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    organiserId: uuid()
      .notNull()
      .references(() => organisers.id, { onDelete: "cascade" }),
    tokenHash: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_sessions_organiser_idx").on(t.organiserId)],
);

// ---------------------------------------------------------------------------
// Abuse protection
// ---------------------------------------------------------------------------

/**
 * Fixed-window counters for rate limiting (booking, sign-in). The key holds a
 * hash of the visitor's IP address, never the address itself.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text().primaryKey(),
  windowStart: timestamp({ withTimezone: true }).notNull(),
  count: integer().notNull(),
});
