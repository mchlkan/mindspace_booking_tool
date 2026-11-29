import "server-only";
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { createAccountLink, type Organiser } from "@/lib/auth";
import { deleteImage } from "@/lib/uploads";

const { organisers, authSessions, accountLinks, sessions, bookings } = schema;

/** Everyone who can sign in to the dashboard, for the admin's team page. */
export async function listTeam() {
  return db
    .select({
      id: organisers.id,
      name: organisers.name,
      email: organisers.email,
      role: organisers.role,
      status: organisers.status,
      hasPassword: sql<boolean>`${organisers.passwordHash} is not null`,
    })
    .from(organisers)
    .where(ne(organisers.status, "deleted"))
    .orderBy(asc(organisers.name));
}

export const inviteSchema = z.object({
  name: z.string().trim().min(2, "Please enter their full name.").max(100),
  email: z.string().trim().toLowerCase().pipe(z.email("Please enter a valid email address.")),
  role: z.enum(["trainer", "events_manager", "admin"], "Choose a role."),
});

/**
 * Admin adds an organiser and gets a one-time invite link to share with them.
 * Inviting is the approval: the account is active once they set a password.
 */
export async function inviteOrganiser(admin: Organiser, input: z.infer<typeof inviteSchema>) {
  if (admin.role !== "admin") return { ok: false as const, message: "Only admins can invite organisers." };
  const [existing] = await db
    .select({ id: organisers.id })
    .from(organisers)
    .where(sql`lower(${organisers.email}) = ${input.email}`);
  if (existing) return { ok: false as const, field: "email", message: "Someone with this email is already on the team." };

  const [org] = await db
    .insert(organisers)
    .values({ name: input.name, email: input.email, role: input.role, status: "approved" })
    .returning({ id: organisers.id });
  const link = await createAccountLink(org.id, "invite");
  return { ok: true as const, organiserId: org.id, path: link.path };
}

/** New invite link (not set up yet) or password-reset link (already set up). */
export async function newAccessLink(admin: Organiser, organiserId: string) {
  if (admin.role !== "admin") return null;
  const [org] = await db
    .select({ id: organisers.id, status: organisers.status, hasPassword: sql<boolean>`${organisers.passwordHash} is not null` })
    .from(organisers)
    .where(eq(organisers.id, organiserId));
  if (!org || org.status !== "approved") return null;
  return createAccountLink(org.id, org.hasPassword ? "reset" : "invite");
}

/** Disable (signs them out everywhere) or re-enable an organiser. */
export async function setOrganiserDisabled(admin: Organiser, organiserId: string, disabled: boolean) {
  if (admin.role !== "admin" || organiserId === admin.id) return false;
  await db
    .update(organisers)
    .set({ status: disabled ? "disabled" : "approved" })
    .where(and(eq(organisers.id, organiserId), ne(organisers.status, "deleted")));
  if (disabled) await db.delete(authSessions).where(eq(authSessions.organiserId, organiserId));
  return true;
}

// ---------------------------------------------------------------------------
// Deleting an account (sessions and payments are kept)
// ---------------------------------------------------------------------------

/**
 * What deleting this organiser would remove and keep, for the confirmation
 * page. Upcoming sessions block it: they must be cancelled first, so nobody
 * booked is left with a session that has no organiser.
 */
export async function deletionPreview(admin: Organiser, organiserId: string, now = new Date()) {
  if (admin.role !== "admin" || !/^[0-9a-f-]{36}$/i.test(organiserId)) return null;
  const [org] = await db
    .select({ id: organisers.id, name: organisers.name, email: organisers.email, role: organisers.role })
    .from(organisers)
    .where(and(eq(organisers.id, organiserId), ne(organisers.status, "deleted")));
  if (!org) return null;

  const owned = await db
    .select({
      id: sessions.id,
      title: sessions.title,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt,
      status: sessions.status,
      bookings: sql<number>`count(${bookings.id})`.mapWith(Number),
    })
    .from(sessions)
    .leftJoin(bookings, eq(bookings.sessionId, sessions.id))
    .where(eq(sessions.organiserId, organiserId))
    .groupBy(sessions.id)
    .orderBy(asc(sessions.startsAt));

  const blocking = owned.filter((s) => s.status === "published" && s.endsAt > now);
  const kept = owned.filter((s) => !blocking.includes(s));
  return {
    org,
    isSelf: org.id === admin.id,
    blocking,
    keptSessions: kept.length,
    keptBookings: kept.reduce((n, s) => n + s.bookings, 0),
  };
}

export type DeleteResult =
  | { ok: true; name: string }
  | { ok: false; reason: "not_allowed" | "not_found" | "self" | "upcoming_sessions" };

/**
 * Deletes an organiser's account: email, password, logins, links, photo and
 * payment link are removed and they can't sign in again. Their name stays
 * as the organiser of their past sessions, which are kept with all bookings
 * and payment status (for the earnings overview). The email address is
 * freed, so the person can be invited again later.
 */
export async function deleteOrganiser(admin: Organiser, organiserId: string, now = new Date()): Promise<DeleteResult> {
  if (admin.role !== "admin") return { ok: false, reason: "not_allowed" };
  if (organiserId === admin.id) return { ok: false, reason: "self" };

  const result = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({ id: organisers.id, name: organisers.name, photoUrl: organisers.photoUrl })
      .from(organisers)
      .where(and(eq(organisers.id, organiserId), ne(organisers.status, "deleted")))
      .for("update");
    if (!org) return { ok: false as const, reason: "not_found" as const };

    const [{ upcoming }] = await tx
      .select({ upcoming: sql<number>`count(*)`.mapWith(Number) })
      .from(sessions)
      .where(and(eq(sessions.organiserId, organiserId), eq(sessions.status, "published"), gt(sessions.endsAt, now)));
    if (upcoming > 0) return { ok: false as const, reason: "upcoming_sessions" as const };

    await tx
      .update(organisers)
      .set({
        status: "deleted",
        // Unique placeholder (emails must be unique); frees the real address.
        email: `deleted-${organiserId}@deleted.invalid`,
        passwordHash: null,
        photoUrl: null,
        paymentLink: null,
        failedLogins: 0,
        lockedUntil: null,
      })
      .where(eq(organisers.id, organiserId));
    await tx.delete(authSessions).where(eq(authSessions.organiserId, organiserId));
    await tx.delete(accountLinks).where(eq(accountLinks.organiserId, organiserId));
    return { ok: true as const, name: org.name, photoUrl: org.photoUrl };
  });

  if (!result.ok) return result;
  await deleteImage(result.photoUrl);
  return { ok: true, name: result.name };
}
