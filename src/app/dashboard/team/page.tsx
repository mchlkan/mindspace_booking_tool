import { connection } from "next/server";
import { Suspense } from "react";
import { InviteForm, TeamRow } from "@/components/team";
import { Alert, Card } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { listTeam } from "@/lib/team";

export default function TeamPage({ searchParams }: PageProps<"/dashboard/team">) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-brand text-2xl font-extrabold text-navy-700">Team</h1>
        <p className="text-ink-500">
          Invite trainers and events managers. They get a one-time link to set their password. Forgot a password?
          Create a reset link here.
        </p>
      </div>
      <Suspense fallback={null}>
        {searchParams.then((sp) => sp.deleted && <Alert tone="navy">Account deleted.</Alert>)}
      </Suspense>
      <Suspense fallback={<Card className="h-80 animate-pulse">{null}</Card>}>
        <Team />
      </Suspense>
    </div>
  );
}

async function Team() {
  await connection();
  const me = await requireAdmin();
  const team = await listTeam();
  return (
    <>
      <Card className="space-y-4">
        <h2 className="text-lg font-bold text-navy-700">Invite someone</h2>
        <InviteForm />
      </Card>
      <Card>
        <h2 className="text-lg font-bold text-navy-700">Organisers ({team.length})</h2>
        <ul className="divide-y divide-sand-200">
          {team.map((m) => (
            <TeamRow key={m.id} m={m} isMe={m.id === me.id} />
          ))}
        </ul>
      </Card>
    </>
  );
}
