import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { Card } from "@/components/ui";
import { CLUB_CONTACT_EMAIL } from "@/lib/club";
import { KEEP_PERSONAL_DATA_MONTHS } from "@/lib/housekeeping";

export const metadata: Metadata = { title: "Privacy · Mindspace" };

const h2 = "text-lg font-bold text-navy-700";

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-16">
        <Card className="space-y-5 text-[15px] leading-relaxed text-ink-700">
          <div>
            <h1 className="font-brand text-2xl font-extrabold text-navy-700">Privacy</h1>
            <p className="mt-1 text-ink-500">What this booking app stores about you, and for how long. In short: as little as possible.</p>
          </div>

          <section className="space-y-2">
            <h2 className={h2}>Who is responsible</h2>
            <p>
              Mindspace, the mindfulness and wellbeing student club at Nova SBE. Questions or requests:{" "}
              <a href={`mailto:${CLUB_CONTACT_EMAIL}`} className="font-semibold text-navy-500 underline underline-offset-4">
                {CLUB_CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>When you book a session</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>Your name and email address, whether you asked for a mat, how you pay and whether you&apos;ve paid.</li>
              <li>We use them only to manage your booking: so the organiser knows who&apos;s coming and can reach you if the session changes.</li>
              <li>Who sees them: the organiser of that session and the club&apos;s admins. Nobody else, and we never sell or share them.</li>
              <li>You need no account. Your booking page (the private link you get after booking) shows your details and lets you cancel.</li>
              <li>This app sends no emails and no newsletters.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>How long we keep it</h2>
            <p>
              {KEEP_PERSONAL_DATA_MONTHS} months after your last session, your name and email are removed automatically from all your
              bookings. What stays is anonymous: that a spot was booked and paid, for the club&apos;s accounts.
            </p>
            <p>Want it removed sooner, or see what we have about you? Email us and we&apos;ll do it.</p>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>Payments</h2>
            <p>
              No money goes through this app. If you pay by link (e.g. Revolut or PayPal), that happens on their site, under their
              privacy terms. We only store whether you&apos;ve paid.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>Cookies and logs</h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>No tracking, no analytics, no ads. Booking sets no cookies.</li>
              <li>Organisers who sign in get one cookie that keeps them signed in.</li>
              <li>
                To stop abuse (e.g. someone booking every spot), we count attempts per device using a scrambled (hashed) version of
                your IP address, deleted after a day.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>Where it&apos;s stored</h2>
            <p>
              The app runs on Vercel; bookings are stored in a Neon Postgres database in the EU (Frankfurt). Organisers&apos; photos and
              session banners are stored with Vercel.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>Organisers</h2>
            <p>
              Trainers, events managers and admins: we store your name, email, password (only as a secure hash), and optionally your
              photo and payment link. Your name and photo are shown on your sessions. If your account is deleted, your email, password,
              photo and payment link are removed; your name stays on your past sessions for the club&apos;s records.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={h2}>Your rights</h2>
            <p>
              Under the GDPR you can ask to see, correct or delete your data, or object to how we use it. Email{" "}
              <a href={`mailto:${CLUB_CONTACT_EMAIL}`} className="font-semibold text-navy-500 underline underline-offset-4">
                {CLUB_CONTACT_EMAIL}
              </a>
              . You can also complain to the Portuguese data protection authority (CNPD).
            </p>
          </section>
        </Card>
      </main>
    </>
  );
}
