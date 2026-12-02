# Mindspace Booking

Mobile-first booking app for the Mindspace student club: classes and events, booked without an account. See [PLAN.md](PLAN.md) for the build plan, the PRD/brand book PDFs for requirements, and [PRD-CHANGES.md](PRD-CHANGES.md) for what changed since the PRD (no emails).

**Stack:** Next.js 16 · Tailwind CSS 4 · Postgres (Neon) via Drizzle ORM · Vercel (+ Blob for images). The app sends **no email**.

## Team

Group project for **Applied Programming & AI Fundamentals** (Master's, Nova SBE).

Adrian Ove Dinter · Michael Kania · Felix Römer · Vanessa Weiß

## Run locally

No accounts or Docker needed. Without `DATABASE_URL`, the app uses an embedded Postgres (PGlite) stored in `./.pglite`.

Needs Node.js 20.9 or newer.

```bash
npm install
npm run db:reset   # create the local database and load demo data
npm run dev        # http://localhost:3000
```

PGlite allows one process at a time, so stop `npm run dev` before running `db:*` scripts.

Run the tests (against a throwaway in-memory database) with `npm test`.

## Database

| Command | What it does |
|---|---|
| `npm run db:generate` | Create a new migration in `drizzle/` after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations (local PGlite, or Neon if `DATABASE_URL` is set) |
| `npm run db:seed` | Wipe and load demo data. Refuses on a remote DB unless `SEED_ALLOW_REMOTE=1` |
| `npm run db:reset` | Delete the local database, migrate, seed |
| `npm run invite -- --email … --name "…" --role admin` | Create an organiser (or a new link for an existing one) and print their one-time set-password link |

## Deploy (Vercel + Neon)

**Live:** https://mindspace-booking-tool.vercel.app (Vercel team `fams10`, Hobby). Every push to `main` deploys to production; every other branch and PR gets a preview URL. Preview deployments use their own Neon database branch, so they never touch live data.

How it was set up (for a fresh project):

1. Import the GitHub repo in Vercel (framework: Next.js, defaults are fine; Vercel runs the `vercel-build` script).
2. **Storage → Neon** (Free, Frankfurt, Neon Auth off). Connect to Production + Preview, tick **Create database branch for Preview**, prefix `DATABASE` so the variable is `DATABASE_URL`.
3. **Storage → Blob** (Frankfurt), access **Public** (the app uploads with `access: "public"`), tick **Add a read-write token**, default prefix → `BLOB_READ_WRITE_TOKEN`.
4. Redeploy. The `vercel-build` script applies migrations before each build.
5. Create the first admin against the Neon database and open the printed link to set a password. The connection string is under Vercel → Storage → the database → Quickstart → **Show secret** (`DATABASE_URL`):
   `DATABASE_URL='…' APP_URL=https://mindspace-booking-tool.vercel.app npm run invite -- --email you@example.com --name "Your Name" --role admin`
   After that, admins invite everyone else from the dashboard's **Team** page.

## Organisers

Trainers, events managers and admins sign in at `/login` with **email and password**. There's no self sign-up and no email: an admin invites people on the **Team** page (`/dashboard/team`), which creates a one-time link to share by chat or in person (valid 7 days). The same page creates password **reset links** (valid 24 h) and can disable accounts. 5 wrong passwords lock an account for 15 minutes.

The dashboard lets organisers create one-off or weekly sessions, see bookings, mats and payments, mark payments, edit or cancel sessions, and set their profile (photo, payment link, password). Since the app doesn't email participants, the session page has **Copy all emails** and a **Booking link** per participant, so organisers can tell people about changes themselves.

**Local demo accounts** (password `mindspace-demo`): `admin@example.com`, `ana.trainer@example.com` (trainer), `joao.events@example.com` (events manager). `rita.new@example.com` is invited but hasn't set a password yet.

Image uploads use Vercel Blob in production; locally they're saved to `./.uploads`.

Earnings (`/dashboard/earnings`): paid, "says paid" and unpaid amounts per month; admins also see every organiser (including deleted ones, marked "former").

## Participants

No account and no email. After booking, the **booking page** (`/b/…`) is the confirmation: details, payment link and "I've paid", **Add to calendar**, and cancel (until 24 h before). Participants are asked to bookmark it. Private sessions (classes and events) are booked through their secret link (`/s/…`).

Privacy (`/privacy`): names and emails are removed automatically 12 months after a person's last session; bookings, amounts and payment status stay for the earnings overview. Booking (30 per 10 min) and sign-in (10 per 15 min) are rate-limited per IP address (stored only as a hash).

## Brand

Colour tokens and fonts live in `src/app/globals.css` (from Brand Book p.9/17/22). Hex values were sampled from the PDF; confirm against the Canva source. Fonts: League Spartan (text), Open Sauce Sans (logo/brand headings, SIL OFL in `src/fonts`).
