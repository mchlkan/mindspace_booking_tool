# Mindspace Booking

Mobile-first booking app for **Mindspace**, the Nova SBE student club for yoga, pilates, meditation and club events. Students book a class in under a minute **without an account**; organisers manage sessions, bookings, mats and payments in a dashboard.

**Live app:** https://mindspace-booking-tool.vercel.app

## Team

Group project for **Applied Programming & AI Fundamentals** (Master's, Nova SBE).

Adrian Ove Dinter · Michael Kania · Felix Römer · Vanessa Weiß

## Contents

- [What the app does](#what-the-app-does)
- [Rules the app enforces](#rules-the-app-enforces)
- [Tech stack](#tech-stack)
- [How it works](#how-it-works)
- [Data model](#data-model)
- [Project structure](#project-structure)
- [Run locally](#run-locally)
- [Commands](#commands)
- [Environment variables](#environment-variables)
- [Tests](#tests)
- [Deployment](#deployment)
- [Working on the project](#working-on-the-project)
- [Further documents](#further-documents)

## What the app does

### Participants (no account)

- Browse upcoming public classes and events on the home page, open one and book with **name, email and a consent checkbox**.
- Request a **mat** for trainings (limited per session) and choose **cash** or the organiser's **payment link** for paid sessions.
- After booking they land on their personal **booking page** (`/b/…`). It replaces a confirmation email and shows:
  - the session details, with "cancelled" if the organiser cancels it
  - the payment link and an **"I've paid"** button
  - **Add to calendar** (.ics file)
  - **Cancel**, until 24 h before the start (configurable per session)
- Private sessions are only reachable through their secret link (`/s/…`). Anyone with the link can book.

### Organisers (sign in at `/login`)

| Role | Can do |
|---|---|
| **Trainer** | Create and manage their own trainings (classes) |
| **Events manager** | Create and manage their own events |
| **Admin** | Everything above for all organisers, plus the **Team** page (invite, reset, disable, delete accounts) and earnings for everyone |

The dashboard lets organisers:

- create **one-off or weekly** sessions (with spot and mat limits, price, payment methods, banner image, public or private), and edit or cancel them
- see participants, mats and payment status, and mark payments as paid
- **Copy all emails** and copy each participant's **booking link**, to contact people themselves (the app sends no email)
- see **earnings** per month and session: paid, "says paid" and unpaid (`/dashboard/earnings`)
- set their **profile**: photo (with a crop editor), payment link and password

## Rules the app enforces

- **No email, ever.** The club can't send from the university address and has no domain; see [PRD-CHANGES.md](PRD-CHANGES.md). The booking page and calendar file do the job of a confirmation email.
- **Capacity:** a spot counts as taken by a `confirmed` booking, or a `pending_payment` booking whose hold hasn't expired. Each booking runs in a database transaction that locks the session row and recounts the spots, so two people can never take the last spot.
- **One active booking per email per session** (enforced by a unique index).
- **Mats** only for trainings, limited per session.
- **Payment is tracking only.** No money passes through the app:
  - **Cash:** the booking is confirmed immediately and marked unpaid; the organiser marks it paid at the class.
  - **Payment link:** the booking holds the spot for **24 h** (or until the session starts, if that's sooner). The participant pays through the organiser's link and clicks "I've paid" (status **says paid**). The organiser checks and marks it **paid**. Without a report, the hold **expires** and the spot is freed.
- **Times** are stored in UTC and entered and shown in **Europe/Lisbon** time.
- **Privacy (GDPR):** only name and email, with consent. Names and emails are removed automatically **12 months** after a person's last session; amounts and payment status stay for the earnings overview. See `/privacy`.
- **Organiser accounts:**
  - No self sign-up: an admin creates a one-time **invite link** (valid 7 days) and shares it by chat or in person, and the person sets their own password.
  - Forgotten passwords get a **reset link** from an admin (valid 24 h).
  - 5 wrong passwords lock an account for 15 minutes. A sign-in lasts 30 days.
- **Rate limits** per visitor (IP address stored only as a hash): booking 30 per 10 min; sign-in and setting a password 10 per 15 min each.
- **Housekeeping** runs when an organiser opens the dashboard, at most every 10 minutes: it expires unpaid holds, anonymises old bookings and clears old rate-limit counters. No cron job is needed.

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Framework | **Next.js 16** (App Router, server actions), React 19, TypeScript | Pages and server code in one project; deploys to Vercel with no setup |
| Styling | **Tailwind CSS 4**, brand colours and fonts as tokens in `src/app/globals.css`, Lucide icons | Fast, consistent, mobile-first UI matching the brand book |
| Database | **Postgres** on **Neon** (Frankfurt, EU) | Relational data and safe transactions for capacity |
| Database access | **Drizzle ORM** + drizzle-kit migrations | Type-safe queries; schema in one file, versioned migrations |
| Local database | **PGlite** (Postgres embedded in Node) | No Docker or account needed to develop |
| Validation | **zod** | Checks every form input on the server |
| Images | **Vercel Blob** (local folder in development) | Profile photos and session banners |
| Other | `ics` (calendar files), `nanoid` (secret links and tokens), Node `crypto` (scrypt password hashes, SHA-256 token hashes) | |
| Hosting | **Vercel** (Hobby plan) | Auto-deploy from GitHub, preview links per branch |

## How it works

```
Student's phone ──form──▶ Next.js app on Vercel ──▶ Postgres on Neon   (bookings, sessions, payments)
               ◀─booking page──     (server)     ──▶ Vercel Blob       (profile photos, banners)
```

The browser never talks to the database directly; every request goes through server code on Vercel.

**What happens when someone books** (`createBooking` in `src/lib/booking.ts`):

1. The form is sent to a **server action**, which validates it with zod and checks the rate limit.
2. One **database transaction** locks the session row, checks that it's published and still upcoming, releases expired holds, counts free spots and mats, and checks the payment method.
3. It saves the booking with a random secret token: `confirmed` for cash or free sessions, `pending_payment` with a 24 h hold for payment-link bookings.
4. The participant is redirected to their booking page `/b/<token>`.

## Data model

Defined in [`src/db/schema.ts`](src/db/schema.ts).

| Table | What it stores | Why it exists |
|---|---|---|
| `organisers` | Trainers, events managers and admins: name, email, role, status, password hash, photo, payment link | Only organisers have accounts. Deleted accounts keep just the name, for the history of their past sessions |
| `series` | A weekly class: weekday, start time, duration, date range | Lets an organiser create a recurring class once; it generates one session per week |
| `sessions` | One bookable class or event: time, place, spot and mat limits, price, payment methods, public/private, status | Everything a participant can book. CHECK constraints keep the data valid (e.g. end after start, paid sessions need a payment method) |
| `bookings` | One person's spot: name, email, mat, booking status, payment status, hold expiry, secret token, consent time | The core of the app. There's no participant table because participants have no account |
| `account_links` | Hashed one-time invite and reset links | Replaces sign-up and password-reset emails |
| `auth_sessions` | Hashed sign-in tokens with an expiry | Keeps organisers signed in; deleting rows signs them out |
| `rate_limits` | Attempt counters per hashed IP and time window | Spam protection that works across Vercel's many server instances |

## Project structure

```
src/app/              pages and routes (App Router)
  page.tsx              public session list
  sessions/[id]         session detail and booking form
  s/[slug]              private session (secret link)
  b/[token]             booking page (+ /cancel, /calendar.ics)
  login, set-password/[token]
  privacy               privacy information
  dashboard/            organiser area: sessions, earnings, profile, team
  actions.ts            public server actions (book, report paid, cancel)
  dashboard/actions.ts  organiser server actions
src/lib/              business rules (server only): booking, spots, organiser, auth,
                      team, earnings, housekeeping, rate-limit, time, uploads, …
src/components/       UI components
src/db/               schema.ts and the database connection (Neon or PGlite)
drizzle/              generated SQL migrations (don't edit by hand)
scripts/              migrate, seed, invite
tests/                automated tests (node:test)
```

## Run locally

Needs **Node.js 20.9 or newer**. No accounts, Docker or environment variables are needed: without `DATABASE_URL` the app uses an embedded Postgres (PGlite) stored in `./.pglite`, and uploads go to `./.uploads`.

```bash
npm install
npm run db:reset   # create the local database and load demo data
npm run dev        # http://localhost:3000
```

PGlite allows one process at a time, so **stop `npm run dev` before running any `db:*` script**.

**Demo accounts** (local only, password `mindspace-demo`):

| Email | Role |
|---|---|
| `admin@example.com` | Admin |
| `ana.trainer@example.com` | Trainer |
| `joao.events@example.com` | Events manager |
| `rita.new@example.com` | Invited, hasn't set a password yet |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app locally on port 3000 |
| `npm test` | Run the tests against a throwaway in-memory database |
| `npm run typecheck` | Check TypeScript types |
| `npm run lint` | Run ESLint |
| `npm run build` | Production build |
| `npm run db:generate` | Create a new migration in `drizzle/` after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations (local PGlite, or Neon if `DATABASE_URL` is set) |
| `npm run db:seed` | Wipe and load demo data. Refuses on a remote database unless `SEED_ALLOW_REMOTE=1` |
| `npm run db:reset` | Delete the local database, migrate, seed |
| `npm run db:studio` | Browse the database in Drizzle Studio |
| `npm run invite -- --email … --name "…" --role admin` | Create an organiser (or a new link for an existing one) and print their one-time set-password link |

Before opening a pull request, `npm test`, `npm run typecheck` and `npm run lint` should all pass.

## Environment variables

All optional locally; see [`.env.example`](.env.example). Put local values in `.env.local` (gitignored).

| Variable | Used for | On Vercel |
|---|---|---|
| `DATABASE_URL` | Postgres connection string (Neon). Empty = local PGlite | Set by the Neon integration |
| `BLOB_READ_WRITE_TOKEN` | Image uploads to Vercel Blob. Empty = local `./.uploads` | Set by the Blob store |
| `APP_URL` | Base URL for invite/reset links and copied booking links | Defaults to the production domain |

## Tests

`npm test` runs 56 tests with Node's built-in test runner against an in-memory PGlite database, migrated fresh and emptied between tests. They cover the business rules:

- booking, capacity, mats and duplicate bookings
- payment holds and payment status
- cancellation deadlines
- sessions, series and roles
- housekeeping (expiring holds, anonymising)
- uploads

Tests refuse to run if `DATABASE_URL` is set, so they can never touch real data.

## Deployment

**Live:** https://mindspace-booking-tool.vercel.app, on Vercel team `fams10` (Hobby plan), connected to this GitHub repository.

- **Every push to `main` deploys to production.**
- **Every other branch and pull request** gets its own preview URL with its **own Neon database branch**, so previews never touch live data.
- The `vercel-build` script runs `npm run db:migrate && next build`, so database migrations are applied automatically before each build. A schema change merged to `main` changes the live database.
- Images are stored in a public Vercel Blob store.

### How it was set up (29 Nov 2026)

1. Import the GitHub repo in Vercel (framework: Next.js, default settings; Vercel runs the `vercel-build` script).
2. **Storage → Neon** (Free, Frankfurt, Neon Auth off). Connect to Production and Preview, tick **Create database branch for Preview**, prefix `DATABASE` so the variable is `DATABASE_URL`.
3. **Storage → Blob** (Frankfurt), access **Public** (the app uploads with `access: "public"`), tick **Add a read-write token**, default prefix → `BLOB_READ_WRITE_TOKEN`.
4. Redeploy. The build log shows the migrations being applied.
5. Create the first admin against the Neon database and open the printed link to set a password. The connection string is under Vercel → Storage → the database → Quickstart → **Show secret** (`DATABASE_URL`). Never commit it.

   ```bash
   DATABASE_URL='…' APP_URL=https://mindspace-booking-tool.vercel.app npm run invite -- --email you@example.com --name "Your Name" --role admin
   ```

   After that, admins invite everyone else from the dashboard's **Team** page.

## Working on the project

- Always `git pull` before starting; several people push to this repo.
- Work on a feature branch and open a pull request to `main`. Check the preview deployment before merging.
- Put business rules in `src/lib/` and keep pages and actions thin. Validate input with zod and add tests for new rules in `tests/`.
- **Changing the database:** edit `src/db/schema.ts`, run `npm run db:generate` and commit the new files in `drizzle/`. They're applied locally with `npm run db:migrate` and on Vercel automatically.
- British spelling in the UI and code ("organiser", "cancelled").

## Further documents

| Document | Contents |
|---|---|
| [`Mindspace_Booking_Platform_PRD.pdf`](Mindspace_Booking_Platform_PRD.pdf) | Original requirements (v1, 25 Nov 2026) |
| [`PRD-CHANGES.md`](PRD-CHANGES.md) | What changed since the PRD and why (no emails) |
| [`PLAN.md`](PLAN.md) | Build plan: stack, data model, business rules, screens, phases, decisions |
| [`Brand Book - Mindspace 2.0.pdf`](Brand%20Book%20-%20Mindspace%202.0.pdf) | Brand guidelines |

**Brand:** colour tokens and fonts live in `src/app/globals.css` (from Brand Book p.9/17/22). Hex values were sampled from the PDF; confirm against the Canva source. Fonts: League Spartan (text) and Open Sauce Sans (logo and brand headings, SIL OFL, in `src/fonts`).

## License

[MIT](LICENSE)
