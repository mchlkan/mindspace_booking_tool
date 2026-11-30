# Mindspace Booking Platform: Prototype Build Plan

Based on `Mindspace_Booking_Platform_PRD.pdf` (v1, 25 Nov 2026) and `Brand Book - Mindspace 2.0.pdf`.

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| App | **Next.js (App Router) + TypeScript** | First-class on Vercel; server actions keep booking logic server-side; one codebase for public pages and dashboards |
| Styling | **Tailwind CSS** with brand tokens (section 5) | Mobile-first by default; tokens enforce the brand book's "only our colours" rule |
| Database | **Postgres on Neon** (via Vercel Marketplace) + **Drizzle ORM** | See section 2 |
| Calendar file | `ics` npm package, "Add to calendar" download on the booking page | Replaces the confirmation email (see PRD-CHANGES.md) |
| Auth (organisers only) | **Password + admin invite links** (scrypt hashes, DB sessions) | No email needed; admin invites = approval |
| File storage | **Vercel Blob** | Banner images, trainer photos |
| Scheduled jobs | **Vercel Cron** (later) | GDPR deletion |
| Installable app | Web app manifest + icons (PWA) | PRD: "can be installed to the home screen" |
| Hosting | **Vercel** (Hobby to start) | Preview deploy per branch; zero config for Next.js |

## 2. Database recommendation: relational (Postgres)

The data is relational, and correctness matters at exactly one point: **two people must not book the last spot at the same time.** Postgres handles that with a transaction plus a row lock on the session, and enforces uniqueness (one booking per email per session) with constraints. A document store (Firestore, MongoDB) would push that logic into application code.

**Neon** specifically: serverless Postgres with a free tier far larger than <100 members needs, installed in one click from the Vercel Marketplace (env vars get wired up automatically), and branchable databases for preview deploys. **Supabase** is a fine alternative if you'd rather have a hosted dashboard to browse data; we'd still use it only as Postgres, not its auth.

### Data model (first cut)

- **organisers**: id, email, name, photo_url, payment_link, password_hash, role (`trainer` | `events_manager` | `admin`), status (`pending` | `approved` | `disabled` | `deleted`: account removed, name kept on past sessions for the earnings history)
- **series**: id, organiser_id, weekly rule (weekday, time), until_date. Generates sessions
- **sessions**: id, kind (`training` | `event`), organiser_id, series_id?, title, description, location, starts_at, ends_at, spot_limit, mat_limit, price_cents, payment_methods (`cash`, `link`), visibility (`public` | `private`), private_slug (random, unguessable), banner_url, status (`published` | `cancelled`), cancel_cutoff_hours (default 24)
- **bookings**: id, session_id, full_name, email, mat_requested, payment_method, payment_status (`pending` | `participant_confirmed` | `paid` | `expired` | `cancelled`), cancel_token (random), consent_at, created_at, hold_expires_at. Unique (session_id, lower(email)) among active bookings
- **account_links**: organiser_id, purpose (`invite` | `reset`), token_hash, expires_at, used_at. One-time links from the admin
- **auth_sessions**: organiser_id, token_hash, expires_at. Signed-in browsers

## 3. Business rules → implementation

| PRD rule | Implementation |
|---|---|
| Cash → confirmed immediately | Booking created with `payment_status = pending` + confirmed booking; organiser flips to `paid` at the session |
| Payment link → pending, "I've paid" confirms | Booking page shows trainer's link and an "I've paid" button → `participant_confirmed`; trainer can override |
| Pending holds take a spot, released after 24 h | Capacity query counts active holds (`hold_expires_at > now()`), so expiry works even without a cron; cron marks them `expired` and logs it |
| "Full" at capacity | Same capacity query; booking action re-checks inside the transaction |
| Mats (trainings only) | Separate counter vs `mat_limit`; mat checkbox disabled when mats run out (booking still allowed) |
| Private events | Same as private trainings: anyone with the secret link can book (**changed 29 Nov 2026**, no email for codes) |
| Private trainings: link only | Reachable only via `private_slug` URL (21-char random ID), not listed. **Decided (26 Nov 2026):** anyone with the link can book |
| Cancellation until 24 h before | Cancel button on the booking page (`/b/[token]`), blocked after cutoff with a clear message |
| GDPR: delete 12 months after last booking | Daily cron deletes bookings (name/email) older than 12 months; consent checkbox required on the form |

## 4. No emails (changed 29 Nov 2026)

The app sends **no email**: the club can't send from `mindspace.club@novasbe.pt` over SMTP and has no domain of its own. See **PRD-CHANGES.md** for the full list of changes and reasons. In short:

- After booking, the **booking page** shows everything: details, payment link and "I've paid", **Add to calendar** (.ics), and the cancel button. Participants bookmark it; organisers can copy a participant's booking link from the dashboard.
- **Organisers sign in with a password**, set through a one-time **invite link** from the admin (reset links work the same way).
- **Changes and cancellations**: the organiser informs participants (dashboard has a "copy all emails" button).
- **Private events**: anyone with the secret link can book (no member verification).

## 5. UI from the brand book

**Colour tokens** (sampled from the brand book's colour page; confirm against the Canva source before launch):

| Token | Hex (approx.) | Use |
|---|---|---|
| `navy-700` | `#3B4359` | Primary text, headers, primary buttons |
| `navy-500` | `#53617F` | Logo background, nav bar, accents |
| `slate-400` | `#7586A1` | Secondary accents, tags |
| `yellow-300` | `#FDF3A9` | Highlights, "Free spots" badges, logo on navy |
| `yellow-500` | `#ECDF67` | CTA ("Book now"), but always with navy text for contrast |
| `sand-300` | `#C4BDB3` / `#D8D3C8` | Cards, dividers |
| `cream-50` | `#F7F4F0` / `#FBFBFA` | Page background |
| `ink-900` | `#232833` | Body text |
| grey | `#838B93`, `#C9C7CA` | Muted text, borders, "Full" state |

**Typography**
- **League Spartan** (Google Fonts): UI text and session headlines ("writing font… gen. text & headlines on events")
- **Open Sauce** (open licence, self-host): logo wordmark and brand headings
- **Tan Nimbus**: not used (decided 26 Nov 2026). CTAs use League Spartan bold caps
- Rule from the book: max 2 fonts per screen, max 3 colours per component

**Look & feel**
- Logo: "MIND / SPACE" with hand-drawn ellipse. Export as SVG; use yellow-on-navy in the header, navy-on-cream elsewhere
- Session cards: banner photo with a **transparent brand-colour overlay** behind the title (book p.30)
- Alternate card tints in the list so the same colour isn't adjacent (book's feed rule)
- Icons: fine, single-line, one colour → **Lucide** at `stroke-width: 1.25` fits well
- Lots of white space ("less is more"); friendly, supportive copy ("Create space for yourself this week", not "Submit")
- Event cards show all key details up front: date, price, place, spots left, how to book (book p.34)

## 6. Screens

**Public (no account)**
1. Sessions list: upcoming public trainings & events, "x spots left" / "Full"
2. Session detail + booking form: name, email, mat checkbox, payment method, GDPR consent. Target: done in < 1 minute
3. Booking page: confirmed / pending with payment link + "I've paid", Add to calendar, cancel (bookmark it)
4. Private session page (secret link `/s/[slug]`): same as 2

**Organisers (password login)**
5. Invite / reset page: set a password from the admin's one-time link
6. Dashboard: my sessions, bookings per session, mat requests, payment status toggles
7. Create/edit session: one-off or weekly recurring, image upload, public/private (copy private link)
8. Session page: participants, copy all emails, copy a participant's booking link; edit/cancel (organiser informs participants)
9. Profile: name, photo, payment link, change password

**Admin**
10. Team: invite organisers, create reset links, disable/enable
11. All sessions & payments overview (dashboard shows all sessions to admins)

## 7. Build phases

| # | Phase | Status |
|---|---|---|
| 0 | **Setup**: Next.js, brand tokens, fonts, logo, Drizzle schema, seed data, Vercel config | Done |
| 1 | **Public booking**: list, detail, booking with capacity/mats, booking page, photo banners | Done |
| 2 | **Booking page tools**: calendar file, cancel until 24 h before (emails built, then removed 29 Nov) | Done |
| 3 | **Organiser area**: dashboard, one-off/weekly sessions, payments, edit/cancel, profile, uploads, private links | Done |
| 3b | **No-email rework**: password sign-in with admin invite/reset links, team page, private events via link only, copy participant emails/links | Done |
| 4 | **Payment holds**: mark expired holds, show "says paid" separately | Done (30 Nov) |
| 6 | **Admin**: all-sessions view, organiser management, account deletion, earnings overview (per month and organiser) | Done (30 Nov) |
| 7 | **Polish**: privacy page, GDPR anonymising after 12 months, rate limiting on booking and sign-in, accessibility pass | Done (30 Nov) |
| D | **Deploy**: Vercel (Hobby, team `fams10`) + Neon (Frankfurt, preview DB branches) + Blob (public); live at https://mindspace-booking-tool.vercel.app, admins invited | Done (29 Nov 2026) |

Phase 5 (member verification by email code) was dropped; see PRD-CHANGES.md.

Clean-up without a scheduled job: when an organiser opens the dashboard (at most every 10 minutes per server instance), expired payment holds are marked, bookings of people whose last session ended over 12 months ago lose their name and email (amounts and payment status stay), and old rate-limit counters are removed.

## 8. Decisions

Decided 26 Nov 2026:
- **Private trainings**: anyone with the link can book
- **Fonts**: League Spartan everywhere (plus Open Sauce for the logo); no Tan Nimbus
- **No email at all** (decided 29 Nov 2026): SMTP with mindspace.club@novasbe.pt isn't possible and the club has no own domain. Passwords + invite links for organisers; private events via secret link; organisers inform participants of changes. Details in PRD-CHANGES.md
- **Vercel access** (resolved 29 Nov 2026): `mchlkan` imported the repo into Vercel team `fams10`; pushes to `main` deploy to production, other branches get previews

Still open:
1. **Vercel plan**: Hobby is for non-commercial use; fine for a student club, but confirm nothing is sold through the app (the PRD says no money passes through it, which helps)
