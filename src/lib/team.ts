import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { createAccountLink, type Organiser } from "@/lib/auth";

const { organisers, authSessions } = schema;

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
    .where(eq(organisers.id, organiserId));
  if (disabled) await db.delete(authSessions).where(eq(authSessions.organiserId, organiserId));
  return true;
}
