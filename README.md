# VolunteerHub

Volunteer management for nonprofits: opportunities, shifts, sign-ups, hour logging and approvals, teams, and AI helpers for shift matching, thank-you notes, engagement risk and impact reports.

Built with Next.js 16 (App Router), Clerk for sign-in, and Convex for the database and backend functions.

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
   npx convex deploy
   ```
3. **Vercel:** set the variables in `.env.example` for Production, pointing at the production Convex URL and the `pk_live_`/`sk_live_` Clerk keys.
4. **First admin:** sign in once on the live site, then activate yourself from the CLI:
   ```bash
   npx convex run users:activateAdmin '{"email":"you@yourorg.org"}' --prod
   ```
   After that, manage everyone else from the app.

Sample data for a dev deployment (skips if already seeded): `npx convex run seed:run`.
