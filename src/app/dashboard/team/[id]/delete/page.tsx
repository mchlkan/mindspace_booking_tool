import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { deleteOrganiserAction } from "@/app/dashboard/actions";
import { Alert, Card, ghostButtonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDay, formatTime } from "@/lib/format";
import { deletionPreview } from "@/lib/team";

const ERRORS: Record<string, string> = {
  upcoming_sessions: "They still have upcoming sessions. Cancel those first.",
  self: "You can't delete your own account. Ask another admin.",
  not_found: "This account no longer exists.",
  not_allowed: "Only admins can delete accounts.",
};

export default function DeleteOrganiserPage({ params, searchParams }: PageProps<"/dashboard/team/[id]/delete">) {
  return (
    <Suspense fallback={<Card className="h-64 animate-pulse">{null}</Card>}>
      {Promise.all([params, searchParams]).then(([{ id }, sp]) => (
        <ConfirmDelete id={id} error={typeof sp.error === "string" ? sp.error : undefined} />
      ))}
    </Suspense>
  );
}

async function ConfirmDelete({ id, error }: { id: string; error?: string }) {
  await connection();
  const admin = await requireAdmin();
  const p = await deletionPreview(admin, id);
  if (!p) notFound();

  const blocked = p.isSelf || p.blocking.length > 0;
  return (
    <div className="space-y-4">
      <Link href="/dashboard/team" className="inline-block text-sm font-medium text-navy-500 hover:underline">
        ← Team
      </Link>
      <Card className="space-y-4">
        <h1 className="font-brand text-2xl font-extrabold text-navy-700">Delete {p.org.name}&apos;s account?</h1>
        <p className="text-ink-500">{p.org.email}</p>
        {error && ERRORS[error] && <Alert>{ERRORS[error]}</Alert>}

        {p.isSelf ? (
          <Alert tone="sand">{ERRORS.self}</Alert>
        ) : p.blocking.length > 0 ? (
          <div className="space-y-2">
            <Alert tone="sand">
              {p.org.name.split(/\s+/)[0]} has {p.blocking.length} upcoming{" "}
              {p.blocking.length === 1 ? "session" : "sessions"}. Cancel them first (and let the people booked know),
              then come back here.
            </Alert>
            <ul className="space-y-1 text-sm">
              {p.blocking.map((s) => (
                <li key={s.id}>
                  <Link href={`/dashboard/sessions/${s.id}`} className="font-semibold text-navy-500 underline underline-offset-4">
                    {s.title}
                  </Link>{" "}
                  · {formatDay(s.startsAt)}, {formatTime(s.startsAt)} · {s.bookings} booked
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <p className="text-ink-700">
              <strong>Removed for good:</strong> their email address, password, sign-in links and profile photo. They
              can&apos;t sign in again (you can invite the same email again later).
            </p>
            <p className="text-ink-700">
              <strong>Kept:</strong> their name as the organiser of their past sessions
              {p.keptSessions > 0
                ? `, and those ${p.keptSessions} ${p.keptSessions === 1 ? "session" : "sessions"} with ${p.keptBookings} ${p.keptBookings === 1 ? "booking" : "bookings"} and payment status, for the club's records.`
                : "."}
            </p>
            <p className="text-sm text-ink-500">
              Just want to stop them signing in for now? Use <strong>Disable</strong> on the Team page instead.
            </p>
            <form action={deleteOrganiserAction}>
              <input type="hidden" name="organiserId" value={p.org.id} />
              <button
                type="submit"
                className="w-full rounded-full bg-error px-6 py-3.5 font-semibold text-white hover:brightness-110"
              >
                Delete account permanently
              </button>
            </form>
          </>
        )}
        <Link href="/dashboard/team" className={`w-full ${ghostButtonClass}`}>
          {blocked ? "Back to Team" : "Keep the account"}
        </Link>
      </Card>
    </div>
  );
}
