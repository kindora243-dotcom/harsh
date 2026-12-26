# SchoolHub

A mobile-first school administration app for admins, teachers and parents. It is an installable web app (PWA), not a native app.

- **Web:** React + Vite (`src/`)
- **Server:** Node + Express (`server/`), which enforces every permission
- **Data:** Postgres (`server/migrations/`)

## Run it

Needs Node 22.18 or newer.

```sh
npm install
npm run dev        # http://localhost:5173, data saved in ./data by an embedded Postgres
```

Production:

```sh
npm run build
DATABASE_URL=postgres://... TRUST_PROXY=1 npm start
```

Settings are listed in `.env.example`. Use HTTPS in production: session cookies are marked Secure. A `Dockerfile` is included, but has not been built yet.
Rate limits are kept in memory, so run one server process, or add a shared store before running several.

### Database

Tested on Postgres 16. Other hosted Postgres should work, including Supabase's connection string. Tables live in a private `schoolhub` schema with row level security on
and no policies, so a hosted REST API cannot expose them. Migrations run at start-up. Set up backups with your provider.

This repository is **not connected to Lovable Cloud**. That needs a Postgres connection string for the server to use.

## Access rules

| | Admin | Teacher | Parent |
|---|---|---|---|
| Sign in | School code, email, password | After an admin enables access | After an admin approves |
| Students, teachers, parents, classes | Manage | Names in assigned classes only | No |
| Attendance and gradebook | All classes | Assigned classes | Own child, view only |
| Reports | Yes | No | No |
| Announcements | Create and delete | View those for them | View those for them |

Parents are linked to children by the parent email on the student record. Account status is checked on every request, and disabling an
account deletes its sessions.

## Tests

```sh
npm test                                          # API and permission rules, embedded Postgres
TEST_DATABASE_URL=postgres://... npm test         # same tests on a real, disposable database
npm run build && npm run test:e2e                 # every role in a phone-sized browser (needs Playwright + Chromium)
```

## Not active yet

- **Subscriptions.** No trial dates, checkout, verification or enforcement exist. See `docs/ANDROID.md`.
- **Password recovery by email.** Needs an email provider, expiring single-use codes and end-to-end testing. Until then admins can reset
  teachers and parents in the app, and the server operator can run `npm run admin:reset-password -- CODE email`.
- **Parent email verification.** Depends on the same email provider. Admins must confirm who a parent is before approving.
- **Push, SMS and email notifications.** Announcements appear in the app only.
- **Android package.** Not built. See `docs/ANDROID.md`.
