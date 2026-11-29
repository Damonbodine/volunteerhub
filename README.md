# VolunteerHub

Volunteer management for nonprofits: opportunities, shifts, sign-ups, hour logging and approvals, teams, and AI helpers for shift matching, thank-you notes, engagement risk and impact reports.

Built with Next.js 16 (App Router), Clerk for sign-in, and Convex for the database and backend functions.

## Shifts that fill themselves

- **Public sign-up, no account:** `/join` lists every active opportunity with upcoming shifts. Anyone can pick a shift and sign up with name, email, optional phone and the volunteer waiver (each sign-up records the waiver version and time). Share the link, or paste the embed snippet from **Public Sign-up** into your website (`/join?embed=1` drops the page chrome and resizes itself).
- **Waitlist that promotes itself:** when a shift is full, the form offers the waitlist. When someone cancels, or a coordinator adds spots, the next person is moved in and emailed.
- **Emails:** confirmation with a calendar invite and a private manage/cancel link, reminders about 48 hours and 2 hours before, waitlist promotion, cancellations. Every message is recorded on the **Outbox** page; with no email provider configured they're logged there instead of sent.
- **Kiosk:** a coordinator opens **Check-in Kiosk** on a tablet. Volunteers find their name (or type their full email), tap check in and check out, and their hours are logged automatically. Walk-ins can add themselves. Emails are masked on screen.
- **Hours & Value:** approved hours by date range, opportunity, team and month, valued at your hourly rate (set in **Organization**, defaulting to Independent Sector's national estimate; confirm the current figure). CSV export of hour logs and volunteers.

People who sign up without an account are stored as guest volunteers. They show up on rosters, reports and exports next to everyone else, and if they later create an account with the same verified email, their history is linked to it.

## Roles

- **Admin:** full access, manages users, roles and activation.
- **Coordinator:** runs the opportunities and teams assigned to them, reviews their volunteers' hours.
- **Volunteer:** browses published opportunities, signs up for shifts, logs their own hours.

Anyone can sign up: new accounts are active Volunteers, who only see published opportunities and their own shifts, hours and notifications. Admins promote staff to Coordinator or Admin on the Users page, and can deactivate an account, which then sees a "Waiting for access" screen.

## Local development

```bash
npm ci
cp .env.example .env.local   # fill in your dev Convex and Clerk values
npx convex dev               # pushes functions and keeps them in sync
npm run dev
```

## Production setup

1. **Clerk:** create a production instance on your own domain, add a JWT template named `convex`, and copy its issuer URL.
2. **Convex:** create a production deployment, then:
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://clerk.<your-domain> --prod
   npx convex env set OPENROUTER_API_KEY ... --prod
   npx convex env set OPENROUTER_MODEL ... --prod   # optional, overrides the default free model
   npx convex env set SITE_URL https://<your-domain> --prod   # links in emails
   npx convex env set RESEND_API_KEY re_... --prod           # optional: send email through Resend
   npx convex env set EMAIL_FROM "Your Org <volunteer@<your-domain>>" --prod
   npx convex deploy
   ```
3. **Vercel:** set the variables in `.env.example` for Production, pointing at the production Convex URL and the `pk_live_`/`sk_live_` Clerk keys.
4. **First admin:** sign in once on the live site, then activate yourself from the CLI:
   ```bash
   npx convex run users:activateAdmin '{"email":"you@yourorg.org"}' --prod
   ```
   After that, manage everyone else from the app.
5. **Organization settings:** set your organization name, time zone (shift times and reminders use it), hourly value and waiver under **Organization**. Have your own counsel review the waiver wording.

Sample data for a dev deployment (skips if already seeded): `npx convex run seed:run`.
