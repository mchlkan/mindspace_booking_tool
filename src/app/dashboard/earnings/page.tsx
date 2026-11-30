import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { requireOrganiser } from "@/lib/auth";
import { getEarnings, type Money } from "@/lib/earnings";
import { formatDay, formatEuros, formatMonth } from "@/lib/format";
import { tidyUp } from "@/lib/housekeeping";

export default function EarningsPage() {
  return (
    <div className="space-y-4">
      <h1 className="font-brand text-2xl font-extrabold text-navy-700">Earnings</h1>
      <Suspense fallback={<Card className="h-64 animate-pulse">{null}</Card>}>
        <Overview />
      </Suspense>
    </div>
  );
}

async function Overview() {
  await connection();
  const me = await requireOrganiser();
  await tidyUp();
  const e = await getEarnings(me);
  const admin = me.role === "admin";

  if (e.total.sessions === 0) {
    return (
      <Card>
        <p className="text-ink-700">No paid sessions yet. Once people book sessions with a price, the money shows up here.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-ink-500">
        {admin ? "All paid sessions of the club" : "Your paid sessions"}, cancelled ones left out. No money goes through the app:
        &ldquo;paid&rdquo; is what organisers marked.
      </p>

      <Card className="space-y-3">
        <h2 className="text-lg font-bold text-navy-700">All time</h2>
        <MoneyTiles m={e.total} />
        <p className="text-sm text-ink-500">
          {e.total.sessions} {e.total.sessions === 1 ? "session" : "sessions"} · {e.total.bookings}{" "}
          {e.total.bookings === 1 ? "booking" : "bookings"}
        </p>
      </Card>

      {admin && e.people.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-lg font-bold text-navy-700">Per organiser</h2>
          <MoneyTable
            first="Organiser"
            rows={e.people.map((p) => ({ key: p.name, label: p.name, sub: `${p.sessions} sessions · ${p.bookings} bookings`, m: p }))}
          />
        </Card>
      )}

      <Card className="space-y-3">
        <h2 className="text-lg font-bold text-navy-700">Per month</h2>
        <ul className="divide-y divide-sand-200">
          {e.months.map((m) => (
            <li key={m.month}>
              <details className="group py-3">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
                  <span>
                    <span className="font-semibold text-ink-900">{formatMonth(m.month)}</span>
                    <span className="block text-sm text-ink-500">
                      {m.sessions} {m.sessions === 1 ? "session" : "sessions"} · {m.bookings}{" "}
                      {m.bookings === 1 ? "booking" : "bookings"} ·{" "}
                      <span className="text-navy-500 underline underline-offset-4 group-open:hidden">show</span>
                      <span className="hidden text-navy-500 underline underline-offset-4 group-open:inline">hide</span>
                    </span>
                  </span>
                  <MoneyCompact m={m} />
                </summary>
                <div className="mt-3">
                  <MoneyTable
                    first="Session"
                    rows={m.list.map((s) => ({
                      key: s.id,
                      label: s.title,
                      href: `/dashboard/sessions/${s.id}`,
                      sub: `${formatDay(s.startsAt)}${admin ? ` · ${s.organiserName}` : ""} · ${s.bookings} × ${formatEuros(s.priceCents)}`,
                      m: s,
                    }))}
                  />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function MoneyTiles({ m }: { m: Money }) {
  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      <Tile label="Paid" value={m.paid} tone="bg-navy-500 text-cream-50" />
      <Tile label="Says paid" value={m.saysPaid} tone="bg-sun-300 text-navy-700" />
      <Tile label="Unpaid" value={m.unpaid} tone="bg-cream-100 text-navy-700" />
    </dl>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={`rounded-xl px-1 py-2 ${tone}`}>
      <dt className="text-xs font-semibold tracking-wide uppercase opacity-90">{label}</dt>
      <dd className="text-lg font-bold">{formatEuros(value)}</dd>
    </div>
  );
}

function MoneyCompact({ m }: { m: Money }) {
  const open = m.saysPaid + m.unpaid;
  return (
    <span className="shrink-0 text-right">
      <span className="block font-bold text-navy-700">{formatEuros(m.paid)}</span>
      {open > 0 && <span className="block text-sm text-ink-500">+ {formatEuros(open)} open</span>}
    </span>
  );
}

type TableRow = { key: string; label: string; sub: string; href?: string; m: Money };

/** Paid / says paid / unpaid per row; stacks on phones. */
function MoneyTable({ first, rows }: { first: string; rows: TableRow[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="sr-only sm:not-sr-only">
        <tr className="text-xs tracking-wide text-ink-500 uppercase">
          <th scope="col" className="pb-2 font-semibold">{first}</th>
          <th scope="col" className="pb-2 text-right font-semibold">Paid</th>
          <th scope="col" className="pb-2 text-right font-semibold">Says paid</th>
          <th scope="col" className="pb-2 text-right font-semibold">Unpaid</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-sand-200">
        {rows.map((r) => (
          <tr key={r.key} className="grid grid-cols-3 gap-x-2 py-2 sm:table-row">
            <th scope="row" className="col-span-3 pb-1 text-left font-normal sm:py-2 sm:pr-3">
              {r.href ? (
                <Link href={r.href} className="font-semibold text-navy-500 underline underline-offset-4">
                  {r.label}
                </Link>
              ) : (
                <span className="font-semibold text-ink-900">{r.label}</span>
              )}
              <span className="block text-ink-500">{r.sub}</span>
            </th>
            <Cell label="Paid" value={r.m.paid} strong />
            <Cell label="Says paid" value={r.m.saysPaid} />
            <Cell label="Unpaid" value={r.m.unpaid} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Cell({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <td className={`sm:py-2 sm:text-right ${strong ? "font-bold text-navy-700" : value ? "text-ink-900" : "text-ink-500"}`}>
      <span className="mr-1 text-xs text-ink-500 sm:hidden">{label}</span>
      {formatEuros(value)}
    </td>
  );
}
