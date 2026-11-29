# PRD changes

Changes to `Mindspace_Booking_Platform_PRD.pdf` (v1, 25 Nov 2026). The PDF is unchanged; this file records what differs and why.

## Why: the app can't send email (29 Nov 2026)

Every email in the PRD needs a sending service. The club can't use one:

- Sending as `mindspace.club@novasbe.pt` over SMTP isn't possible (university account).
- Services like Resend only send from a domain whose DNS settings you control. `novasbe.pt` belongs to the university, and the club won't have a domain of its own.
- Sending "as" the Nova address through a third-party service would mostly land in spam or be rejected.

So the app works **without any email**. Everything a participant needs is on their booking page, and organisers sign in with a password.

## Changes

| # | PRD section | Original (v1) | Now | Why |
|---|---|---|---|---|
| 1 | Notifications (email) | Booking confirmation + .ics + cancel link; payment reminder; reminder 24 h before; change/cancellation notice; one-time code | **No emails.** After booking, the booking page shows all details, the payment link and "I've paid", an **Add to calendar** button (.ics) and the cancel button. Participants are told to bookmark it. | No way to send email (see above) |
| 2 | Booking, payment & cancellation, rule 5 | "Cancellation: through the email link until 24 h before the session" | Cancellation through the **booking page** until 24 h before (configurable). The link is on the page after booking and inside the calendar event. Organisers can copy any participant's booking link from the dashboard and resend it via chat if someone loses it. | No cancel email to carry the link |
| 3 | Notifications: change or cancellation notice | Sent automatically to all booked participants | **The trainer or events manager informs participants themselves** (e.g. WhatsApp group). The dashboard lists participants with a "copy all emails" button. The booking page and calendar file show "cancelled". | No email |
| 4 | Roles: events manager, private events | "Only club members can book, after verifying their email with a one-time code" | **Anyone with the private (secret) link can book**, same as private trainings. Members-only is enforced by sharing the link only in members' channels. | One-time codes need email |
| 5 | Roles: system admin | "Maintains the member email list (add, remove, CSV import)" | **Dropped.** No member list is needed without code verification. | Follows from #4 |
| 6 | Roles: trainer / events manager accounts | "Account … approved by the admin" (login method not specified) | **Admin invites organisers** with a one-time invite link (shared via chat or in person); the organiser sets a **password**. Forgotten password: the admin creates a reset link. No self sign-up. | Email sign-in links aren't possible; inviting also covers approval |
| 7 | Open question | "Can anyone with a private training link book it, or only members?" | **Anyone with the link** (decided 26 Nov 2026) | Simplest, no verification needed |

## Goals and metrics affected

- **Goal 3** ("only verified members can book private events") becomes **"only people with the private link can book private events"**. Risk: a forwarded link lets non-members book. Mitigation: share links only in member channels; organisers see who booked and can contact them.
- **"Fewer than 5% no-shows"** may be harder without the 24 h reminder email. Mitigation: the calendar event (with its own reminder) and organiser reminders in the club's group chats.
- **GDPR**: unchanged. Name and email are still collected, so organisers can contact participants and recognise them at the door.
