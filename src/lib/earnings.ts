import "server-only";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Organiser } from "@/lib/auth";
import { holdsSpot } from "@/lib/spots";
import { TZ } from "@/lib/time";

const { sessions, bookings, organisers } = schema;

export type Money = {
  /** Marked paid by the organiser. */
  paid: number;
  /** Participant says they paid by link; organiser hasn't checked yet. */
  saysPaid: number;
  /** Not paid yet (cash at the session, or link not paid). */
  unpaid: number;
};

type Totals = Money & { sessions: number; bookings: number };

const empty = (): Totals => ({ paid: 0, saysPaid: 0, unpaid: 0, sessions: 0, bookings: 0 });

/**
 * Money per session, month and organiser, worked out from bookings that hold
 * a spot in paid sessions that weren't cancelled. No money goes through the
 * app: "paid" is what organisers marked. Admins see everyone, others their own.
 * Names of deleted organisers stay (marked "former"), so history is complete.
 */
export async function getEarnings(me: Organiser) {
  const count = (status: "paid" | "reported_paid" | "unpaid") =>
    sql<number>`count(${bookings.id}) filter (where ${holdsSpot} and ${bookings.paymentStatus} = ${status})`.mapWith(Number);

  const rows = await db
    .select({
      id: sessions.id,
      title: sessions.title,
      startsAt: sessions.startsAt,
      priceCents: sessions.priceCents,
      organiserId: sessions.organiserId,
      organiserName: sql<string>`${organisers.name} || case when ${organisers.status} = 'deleted' then ' (former)' else '' end`,
      month: sql<string>`to_char(${sessions.startsAt} at time zone ${sql.raw(`'${TZ}'`)}, 'YYYY-MM')`,
      paid: count("paid"),
      saysPaid: count("reported_paid"),
      unpaid: count("unpaid"),
    })
    .from(sessions)
    .innerJoin(organisers, eq(organisers.id, sessions.organiserId))
    .leftJoin(bookings, eq(bookings.sessionId, sessions.id))
    .where(
      and(
        ne(sessions.status, "cancelled"),
        gt(sessions.priceCents, 0),
        me.role === "admin" ? undefined : eq(sessions.organiserId, me.id),
      ),
    )
    .groupBy(sessions.id, organisers.id)
    .orderBy(desc(sessions.startsAt));

  const perSession = rows.map((r) => ({
    id: r.id,
    title: r.title,
    startsAt: r.startsAt,
    organiserName: r.organiserName,
    priceCents: r.priceCents,
    bookings: r.paid + r.saysPaid + r.unpaid,
    paid: r.paid * r.priceCents,
    saysPaid: r.saysPaid * r.priceCents,
    unpaid: r.unpaid * r.priceCents,
  }));

  const total = empty();
  const months = new Map<string, Totals & { month: string; sessions_: typeof perSession }>();
  const people = new Map<string, Totals & { name: string }>();

  rows.forEach((r, i) => {
    const s = perSession[i];
    const m = months.get(r.month) ?? { ...empty(), month: r.month, sessions_: [] };
    const p = people.get(r.organiserId) ?? { ...empty(), name: r.organiserName };
    for (const t of [total, m, p]) {
      t.sessions += 1;
      t.bookings += s.bookings;
      t.paid += s.paid;
      t.saysPaid += s.saysPaid;
      t.unpaid += s.unpaid;
    }
    m.sessions_.push(s);
    months.set(r.month, m);
    people.set(r.organiserId, p);
  });

  return {
    total,
    months: [...months.values()].map(({ sessions_, ...m }) => ({ ...m, list: sessions_ })),
    people: [...people.values()].sort((a, b) => b.paid + b.saysPaid + b.unpaid - (a.paid + a.saysPaid + a.unpaid)),
  };
}

export type Earnings = Awaited<ReturnType<typeof getEarnings>>;
