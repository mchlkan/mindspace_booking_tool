import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { db, schema } from "@/db";
import { hashPassword, verifyPassword } from "@/lib/password";

export { hashPassword, verifyPassword };

const { organisers, accountLinks, authSessions } = schema;
const MINUTE = 60_000;

export const SESSION_COOKIE = "ms_session";
export const SESSION_DAYS = 30;
export const PASSWORD_MIN_LENGTH = 10;
export const INVITE_DAYS = 7;
export const RESET_HOURS = 24;
/** Wrong passwords in a row before the account is locked for a while. */
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

export type Organiser = {
  id: string;
  name: string;
  email: string;
  role: "trainer" | "events_manager" | "admin";
  status: "pending" | "approved" | "disabled" | "deleted";
  photoUrl: string | null;
  paymentLink: string | null;
};

const organiserFields = {
  id: organisers.id,
  name: organisers.name,
  email: organisers.email,
  role: organisers.role,
  status: organisers.status,
  photoUrl: organisers.photoUrl,
  paymentLink: organisers.paymentLink,
};

const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const TOKEN_RE = /^[\w-]{43}$/;

// A real hash to compare against for unknown emails, so a wrong email takes
// as long as a wrong password (no hint about which emails exist).
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString("hex")));

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password.length > 200) return "That password is too long.";
  return null;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

async function startSession(organiserId: string, now: Date, tx: Pick<typeof db, "insert"> = db) {
  const sessionToken = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * MINUTE);
  await tx.insert(authSessions).values({ organiserId, tokenHash: hashToken(sessionToken), expiresAt, createdAt: now });
  return { sessionToken, expiresAt };
}

export type SignInResult =
  | { ok: true; sessionToken: string; expiresAt: Date }
  | { ok: false; reason: "invalid" | "locked" };

/** Email + password sign-in, with a short lock after repeated wrong passwords. */
export async function signInWithPassword(email: string, password: string, now = new Date()): Promise<SignInResult> {
  const [org] = await db
    .select({
      id: organisers.id,
      status: organisers.status,
      passwordHash: organisers.passwordHash,
      failedLogins: organisers.failedLogins,
      lockedUntil: organisers.lockedUntil,
    })
    .from(organisers)
    .where(sql`lower(${organisers.email}) = ${email.trim().toLowerCase()}`);

  if (!org || !org.passwordHash || org.status !== "approved") {
    await verifyPassword(password, await getDummyHash());
    return { ok: false, reason: "invalid" };
  }
  if (org.lockedUntil && org.lockedUntil > now) return { ok: false, reason: "locked" };

  if (!(await verifyPassword(password, org.passwordHash))) {
    const failed = org.failedLogins + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await db
      .update(organisers)
      .set({ failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * MINUTE) : null })
      .where(eq(organisers.id, org.id));
    return { ok: false, reason: lock ? "locked" : "invalid" };
  }

  await db.update(organisers).set({ failedLogins: 0, lockedUntil: null }).where(eq(organisers.id, org.id));
  return { ok: true, ...(await startSession(org.id, now)) };
}

/** The organiser a session token belongs to, if the session is still valid. */
export async function organiserForSessionToken(token: string, now = new Date()): Promise<Organiser | null> {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await db
    .select(organiserFields)
    .from(authSessions)
    .innerJoin(organisers, eq(organisers.id, authSessions.organiserId))
    .where(and(eq(authSessions.tokenHash, hashToken(token)), gt(authSessions.expiresAt, now)));
  if (!row || row.status !== "approved") return null;
  return row;
}

export async function deleteSession(token: string) {
  await db.delete(authSessions).where(eq(authSessions.tokenHash, hashToken(token)));
}

// ---------------------------------------------------------------------------
// One-time invite / reset links (created by the admin, shared by chat)
// ---------------------------------------------------------------------------

/**
 * Creates a fresh invite (7 days) or reset (24 h) link for an organiser.
 * Any older unused link for them stops working.
 */
export async function createAccountLink(organiserId: string, purpose: "invite" | "reset", now = new Date()) {
  const token = newToken();
  const ttl = purpose === "invite" ? INVITE_DAYS * 24 * 60 * MINUTE : RESET_HOURS * 60 * MINUTE;
  await db.transaction(async (tx) => {
    await tx
      .update(accountLinks)
      .set({ usedAt: now })
      .where(and(eq(accountLinks.organiserId, organiserId), isNull(accountLinks.usedAt)));
    await tx.insert(accountLinks).values({
      organiserId,
      purpose,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + ttl),
      createdAt: now,
    });
  });
  return { token, path: `/set-password/${token}` };
}

/** Who a valid, unused link is for (without using it up). */
export async function peekAccountLink(token: string, now = new Date()) {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await db
    .select({ name: organisers.name, email: organisers.email, purpose: accountLinks.purpose, status: organisers.status })
    .from(accountLinks)
    .innerJoin(organisers, eq(organisers.id, accountLinks.organiserId))
    .where(and(eq(accountLinks.tokenHash, hashToken(token)), isNull(accountLinks.usedAt), gt(accountLinks.expiresAt, now)));
  return row && row.status === "approved" ? row : null;
}

/**
 * Sets the organiser's password from a one-time link, signs out their other
 * devices, and signs them in here. Null if the link is invalid or used.
 */
export async function setPasswordWithLink(token: string, password: string, now = new Date()) {
  if (!TOKEN_RE.test(token) || passwordProblem(password)) return null;
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [link] = await tx
      .update(accountLinks)
      .set({ usedAt: now })
      .where(and(eq(accountLinks.tokenHash, hashToken(token)), isNull(accountLinks.usedAt), gt(accountLinks.expiresAt, now)))
      .returning({ organiserId: accountLinks.organiserId });
    if (!link) return null;
    const [org] = await tx
      .update(organisers)
      .set({ passwordHash, failedLogins: 0, lockedUntil: null })
      .where(and(eq(organisers.id, link.organiserId), eq(organisers.status, "approved")))
      .returning({ id: organisers.id });
    if (!org) return null;
    await tx.delete(authSessions).where(eq(authSessions.organiserId, org.id));
    return startSession(org.id, now, tx);
  });
}

/** Signed-in organiser changes their own password. */
export async function changePassword(me: Organiser, current: string, next: string) {
  const [row] = await db.select({ hash: organisers.passwordHash }).from(organisers).where(eq(organisers.id, me.id));
  if (!row?.hash || !(await verifyPassword(current, row.hash))) return { ok: false as const, field: "currentPassword", message: "That's not your current password." };
  const problem = passwordProblem(next);
  if (problem) return { ok: false as const, field: "newPassword", message: problem };
  await db.update(organisers).set({ passwordHash: await hashPassword(next) }).where(eq(organisers.id, me.id));
  return { ok: true as const };
}

// ---------------------------------------------------------------------------
// Cookie helpers (Next.js request context only)
// ---------------------------------------------------------------------------

export async function setSessionCookie(token: string, expires: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** The signed-in organiser for this request, or null. Cached per request. */
export const getCurrentOrganiser = cache(async (): Promise<Organiser | null> => {
  await connection(); // per-request only: sign-in state must never be prerendered
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? organiserForSessionToken(token) : null;
});

/** For organiser pages and actions. Not signed in → /login. */
export async function requireOrganiser(): Promise<Organiser> {
  const me = await getCurrentOrganiser();
  if (!me) redirect("/login");
  return me;
}

/** For admin-only pages and actions. */
export async function requireAdmin(): Promise<Organiser> {
  const me = await requireOrganiser();
  if (me.role !== "admin") redirect("/dashboard");
  return me;
}

/** Can this organiser manage this session? Owners and admins only. */
export function canManage(me: Organiser, session: { organiserId: string }) {
  return me.role === "admin" || session.organiserId === me.id;
}
