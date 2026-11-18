# Restaurant Reservation with Event Registration and Ticketing System

A working Bootstrap and vanilla JavaScript application served by Express, with Supabase Auth/Postgres persistence. The interface follows the supplied Krusty Krab Figma design. Transactions and accounting focus on event packages, reservations and payments. Food ordering, walk-ins and ingredient inventory are excluded.

## Run locally

Use Node.js 22 or newer. In PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.

```powershell
npm.cmd ci
npm.cmd start
```

Open [http://localhost:3000](http://localhost:3000). This checkout's ignored `.env` already contains the provisioned development Supabase URL and publishable key. On another machine, copy `.env.example` to `.env` and set your project values. No in-memory database fallback is used.

While developing, use `npm.cmd run dev` so backend changes restart the server automatically. If you use `npm.cmd start`, stop and restart it after pulling backend updates, then refresh the browser. A browser refresh alone can load new buttons while the old server still returns “This API endpoint does not exist” for their routes.

The connected project is `restaurant-events` (`fcjjpywssysclmntbdqh`, Singapore), in your selected organization. Schema, access policies, transactional functions and development catalog have been applied. The baseline migration is registered as `20261031141702_restaurant_core`; do not replay the initial schema on this existing project.

## Accounts and the first Super Admin

There are no permanent shared demo credentials. Sign up using an email address you control, verify it, and sign in. New accounts always have Customer permissions.

The Terms and Conditions / Privacy Policy agreement starts unchecked and is required for sign-in. Remember me is optional: unchecked sessions use session storage; checked sessions use local storage until sign-out or expiry. Passwords are never stored. Customers who requested deletion can sign in within their 30-day recovery window to see a restoration confirmation. Declining keeps the account deactivated; confirming requires the current password again, cancels pending deletion, and returns to normal sign-in. Suspended or permanently deleted accounts cannot use this flow.

Apply the migrations to the intended Supabase project. Set its `SUPABASE_URL` and server-only `SUPABASE_SECRET_KEY` in the trusted operator environment, then supply the exact email of the verified Customer account you want to make the first Super Admin.

```powershell
npm.cmd run bootstrap-super-admin -- your-confirmed-email@example.com
```

Sign out and sign back in with the verified account. Confirm it opens User Management and shows **Invite Staff or Admin**. The bootstrap command changes only the specified account and preserves all other Admin accounts.

From **User Management → Invite Staff or Admin**, enter the recipient's display name, unused email address, and intended role. The recipient sets their own password using the emailed link. If the request fails after creating the Auth account, submit the same details again to resume it. Role assignment and its audit entry are saved together. Use **Manage access** for existing Staff and Admin accounts.

| Role | Main workflows |
| --- | --- |
| Customer | Browse packages/events; reserve tables/private packages; register for events; view/edit eligible bookings; request paid cancellation assistance; view tickets, receipts and profile. |
| Staff | Registered-customer Transactions; eligible reservation confirmation; cash deposits/balances; cancellation requests with reasons; policy-eligible cash refunds; event ticket check-in. |
| Admin | Staff workflows plus cancellation approval/decline, read-only user directory, expenses, accounting and CSV export, manual refund review and online reconciliation. |
| Super Admin | Admin workflows plus catalog, resource and event management, Staff and Admin invitations, and account access management. |

## Supabase configuration

The hosted project's Auth Site URL is `https://restaurant-reservation-system-chi-six.vercel.app`. Keep these local callback URLs allowed for development email verification and password recovery:

```text
http://localhost:3000/?flow=verification
http://localhost:3000/?flow=recovery
```

Configure an appropriate email delivery provider for reliable verification/recovery outside development. Supabase's hosted Auth settings currently report leaked-password protection disabled; review [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) before production use. Application tables have RLS, restricted grants and server-side ownership/role checks.

For a **new empty project**, apply the files in `supabase/migrations/` in order using your authenticated Supabase CLI migration workflow, then optionally apply `supabase/seed.sql`. CLI users can run `node_modules/.bin/supabase.cmd --help`, `init`, `link` and `db push` with their own authenticated CLI setup.

`npm.cmd run seed` requires the server-only key and inserts missing development catalog entries without overwriting existing changes. Seeds include future events and original local imagery; they create no accounts, reviews, payments or balances.

## Xendit test checkout

Cash payments are functional. Online checkout is implemented but remains disabled until these server-only values are set:

```text
SUPABASE_SECRET_KEY=your_server_only_supabase_secret
XENDIT_SECRET_KEY=your_xendit_test_secret
XENDIT_WEBHOOK_TOKEN=your_xendit_callback_token
APP_URL=https://your-test-app.example
```

Register a reachable HTTPS Xendit callback pointing to `/api/webhooks/xendit`. Local development requires an explicitly configured HTTPS tunnel; an HTTP `APP_URL` or missing server credentials disables new checkout. Configure the app origin/return URL to match the address being used. Never expose secret keys in frontend code or commit `.env`.

The browser return page does not mark bookings paid. The server checks the callback token, retrieves the Xendit session and payment, and verifies their stored identity, PHP amount and succeeded capture before atomically applying a receipt. Admin or Super Admin may reconcile money already returned externally by entering its completed refund ID; server retrieval verifies the original payment, amount, currency and succeeded status. The app does not send refunds automatically. Unallocated/late/excess receipts remain available for review. Read [payment integration details](docs/payments.md).

Cash and Xendit are the supported payment methods. Automated provider fixtures and isolated SQL tests verify application behavior; they do not verify real Xendit session creation, callback delivery or refund retrieval. Verify those separately with a configured test account and reachable HTTPS endpoint before relying on online checkout.

## Business rules

- PHP amounts are stored as integer centavos. Booking times display in Asia/Manila. Catalog prices are snapshotted when booking.
- New table reservations cost ₱500 total, independent of guest count, and hold the table for 30 minutes. Full verified online payment or recorded cash confirms an eligible table booking; partial cash does not. Expired unpaid holds release occupancy. Late payment confirms only if the resource is still eligible and available, otherwise it requires reconciliation. Historical table bookings keep their saved totals and confirmation rules. Packages and events have no table fee.
- Private-package bookings require operational confirmation and occupy an independently reservable room exclusively. Scheduled events may reserve one exclusive resource; guest registrations consume event capacity. Paid event registration holds capacity for 30 minutes. Booking/payment transactions enforce capacity and resource conflicts atomically.
- Partial cash payments are deposits. Event tickets issue after full payment; free events issue tickets immediately. Completion requires full settlement, so unpaid debt cannot disappear into completed history.
- Customers may directly cancel their own Pending/Confirmed bookings, paid or unpaid, before the scheduled start. Completed history remains protected. Staff cancellation requests still require Admin/Super Admin approval. Cancellation releases availability, voids tickets and applies the Manila refund policy without automatically returning money.
- Customers can request a refund from cancelled bookings with remaining refundable money. Admin/Super Admin approve an allowed amount or decline with a reason; approval is not a payout. Existing cash/Xendit confirmation records fulfill approved requests when the approved amount is covered. Pending/approved requests remain visible in Assistance requests and block account deletion until resolved. Known refund entitlements still apply after a request is declined.
- Refund precedence uses Manila calendar dates: scheduled date 0%; one to three days before the scheduled date 50%; the calendar day after booking 100%; otherwise Admin review. Percentages apply to money paid, with fractional centavos rounded down. Cancellation alone does not return money.
- Accounting is an operational cash-basis report: confirmed allocated receipts minus confirmed refunds and event expenses. Outstanding refers to eligible active bookings in the selected start-date range. Unallocated receipts/refunds appear separately. This is not a statutory accounting ledger.
- Referenced catalog records are archived, expenses voided, and financial adjustments retained. Customer data stays protected by RLS even when calling Supabase directly.

## Tests and verification

```powershell
npm.cmd test
npm.cmd run test:integration
```

Unit/API/DOM tests run without provider credentials. API tests open local loopback connections. The HTTP integration suite uses real Supabase and requires disposable, confirmed QA accounts in a **dedicated development project**, described below; without fixtures it explicitly skips. Never use real customers or a production database.

`tests/integration/database.sql` and `tests/integration/review-regressions.sql` are rollback-only SQL invariant suites, run as the trusted database owner on a dedicated development project. They create synthetic identities inside a transaction and roll back all changes.

The real HTTP integration suite reads the main `.env` Supabase settings. Provision disposable accounts with Super Admin, Admin, Staff and Customer roles, then create ignored `.superpowers/qa-fixtures.json`:

```json
[
  {"id":"confirmed-super-admin-user-uuid","email":"qa-super-admin@example.invalid","password":"disposable-password"},
  {"id":"confirmed-admin-user-uuid","email":"qa-admin@example.invalid","password":"disposable-password"},
  {"id":"confirmed-staff-user-uuid","email":"qa-staff@example.invalid","password":"disposable-password"},
  {"id":"confirmed-customer-user-uuid","email":"qa-customer@example.invalid","password":"disposable-password"}
]
```

The suite identifies each fixture's role from its active profile and writes generated record IDs to ignored `.superpowers/qa-records.json`. Remove only those disposable records/accounts through trusted test-project administration afterwards. QA credentials used during implementation are removed before handoff.

Automated HTTP/DOM fixtures and isolated PostgreSQL suites cover role denials, catalog operations, booking/resource conflicts, cash-payment replay, full-payment tickets, duplicate check-in, expense/report calculations, cancellation approvals, refund replay and archive/void history. These checks do not certify live Supabase Auth or concurrent multi-connection behavior. A real Auth integration result requires the disposable fixtures above; a skipped suite is not a pass.

Desktop/mobile browser checks use controlled API fixtures to verify presentation and interactions; they do not establish provider interoperability or live Auth behavior. Original Figma assets and source slot mappings are in [docs/figma-assets.json](docs/figma-assets.json).

## Development tools

Open this folder in Visual Studio Code. Import [the Postman collection](postman/restaurant-events.postman_collection.json), set its base URL and role tokens in a private environment, and use [the API guide](docs/api.md). Never save real tokens/passwords into the tracked collection.

The Express server binds to loopback for local use. Vercel uses the root `app.js` serverless entrypoint and `npm run build:vercel` to stage pinned vendor assets for the CDN. The application uses Node 22.

## Vercel production deployment

Account lifecycle cleanup runs daily at 19:00 UTC (03:00 Asia/Manila). Set a sensitive Production `CRON_SECRET` and server-only `SMTP_HOST`, `SMTP_PORT` (587 or 465), `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, and `SMTP_FROM_NAME` for its transactional emails. Supabase Auth SMTP is configured separately. Customer deactivation and permanent deletion notifications are queued for the daily worker; failures retry for up to five attempts or seven days, then recipient addresses are purged. The worker rechecks recovery deadlines and outstanding obligations before permanently deleting accounts. Never invoke a production cleanup job as a destructive test; use the isolated lifecycle fixtures.

Live site: [Restaurant Reservation System](https://restaurant-reservation-system-chi-six.vercel.app). Local and hosted instances currently use the same existing Supabase project.

Deploy the reviewed commit to the existing **Restaurant Reservation** team and **restaurant-reservation-system** project. Configure `APP_URL` to the exact assigned HTTPS origin, together with `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and server-only `SUPABASE_SECRET_KEY` in the Production environment. Store the server credential as a Secret. Production fails to start if required settings are missing, and browser configuration rejects a server key. Keep provider payment credentials unset while online checkout is disabled.

Set Supabase Auth's Site URL to that origin and add exact callback URLs for `/?flow=verification`, `/?flow=recovery` (also used for Staff/Admin invitations). Preserve intentional local development callbacks; do not add wildcard Vercel deployment domains. Verify email delivery separately. Accounts use email and password. Leaked-password protection requires a qualifying Supabase plan; do not purchase an upgrade automatically.

`vercel.json` applies CSP, HTTPS/HSTS, anti-framing, MIME-sniffing, referrer and browser-permission headers to CDN responses. API responses are private/no-store; authorization and RLS remain unchanged. Only Vercel enables single-hop proxy trust for client IP handling. The in-process request limiter is a burst safeguard per instance, not a distributed quota. Preview deployments retain Vercel sign-in protection. Production pages use application account authentication for protected data.

Image uploads are limited to 4 MiB to stay below Vercel's request payload ceiling. `.vercelignore` and `.gitignore` exclude credentials and local QA artifacts; never commit pulled environment files. Keep the CSP's Supabase hostname in sync if moving to a different database project.

Contact Us submissions use the same server SMTP settings to email `krabkrusty479@gmail.com` directly. The verified SMTP sender is retained; the visitor's validated address is used only as Reply-To. Messages are plaintext, recipients cannot be supplied by the client, and submissions are limited to five per IP per 15 minutes. Missing SMTP configuration or rejection returns an error instead of a success message. SMTP acceptance does not guarantee final inbox delivery; verify receipt in the restaurant inbox during retesting.
