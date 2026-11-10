# Restaurant Reservation with Event Registration and Ticketing System

A working Bootstrap and vanilla JavaScript application served by Express, with Supabase Auth/Postgres persistence. The interface follows the supplied Krusty Krab Figma design. POS and accounting focus on event packages, reservations and payments. Food ordering, walk-ins and ingredient inventory are excluded.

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

Apply the migrations to the intended Supabase project. Set its `SUPABASE_URL` and server-only `SUPABASE_SECRET_KEY` in the trusted operator environment, then supply the exact email of the verified Customer account you want to make the first Super Admin.

```powershell
npm.cmd run bootstrap-super-admin -- your-confirmed-email@example.com
```

Sign out and sign back in with the verified account. Confirm it opens User Management and shows **Invite Staff or Admin**. The bootstrap command changes only the specified account and preserves all other Admin accounts.

From **User Management → Invite Staff or Admin**, enter the recipient's display name, unused email address, and intended role. The recipient sets their own password using the emailed link. If the request fails after creating the Auth account, submit the same details again to resume it. Role assignment and its audit entry are saved together. Use **Manage access** for existing Staff and Admin accounts.

| Role | Main workflows |
| --- | --- |
| Customer | Browse packages/events; reserve tables/private packages; register for events; view/edit eligible bookings; request paid cancellation assistance; view tickets, receipts and profile. |
| Staff | Registered-customer POS; reservation confirmation; cash deposits/balances; paid cancellation processing; policy-eligible cash refunds; event ticket check-in. |
| Admin | Staff workflows plus read-only user directory, expenses, accounting and CSV export, manual refund review and online reconciliation. |
| Super Admin | Admin workflows plus catalog, resource and event management, Staff and Admin invitations, and account access management. |

## Supabase configuration

Set the Auth site URL to `http://localhost:3000` and allow these redirect URLs for email verification and password recovery:

```text
http://localhost:3000/?flow=verification
http://localhost:3000/?flow=recovery
```

Configure an appropriate email delivery provider for reliable verification/recovery outside development. Supabase's hosted Auth settings currently report leaked-password protection disabled; review [Supabase password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) before production use. Application tables have RLS, restricted grants and server-side ownership/role checks.

For a **new empty project**, apply the files in `supabase/migrations/` in order using your authenticated Supabase CLI migration workflow, then optionally apply `supabase/seed.sql`. CLI users can run `node_modules/.bin/supabase.cmd --help`, `init`, `link` and `db push` with their own authenticated CLI setup.

`npm.cmd run seed` requires the server-only key and inserts missing development catalog entries without overwriting existing changes. Seeds include future events and original local imagery; they create no accounts, reviews, payments or balances.

## PayMongo test checkout

Cash payments are functional. Online checkout is implemented but remains disabled until these server-only values are set:

```text
SUPABASE_SECRET_KEY=your_server_only_supabase_secret
PAYMONGO_SECRET_KEY=sk_test_...
PAYMONGO_WEBHOOK_SECRET=your_test_webhook_signing_secret
APP_URL=http://localhost:3000
```

Register a reachable HTTPS test webhook pointing to `/api/webhooks/paymongo` for `checkout_session.payment.paid`. Local development requires an explicitly configured HTTPS tunnel. Configure the app origin/return URL to match the address being used. Live PayMongo keys are rejected. Never expose secret keys in frontend code or commit `.env`.

The browser return page does not mark bookings paid. A signed, verified provider webhook applies the receipt atomically. Online refunds are initiated in PayMongo externally; Admin enters the succeeded refund ID so the server can verify and reconcile it. Unallocated/late/excess receipts are kept separately for review. Read [payment integration details](docs/payments.md).

Real PayMongo checkout, webhook delivery and refund retrieval have **not** been verified with provider credentials. Provider adapters, signatures, payload validation, idempotency and service-only database operations have automated coverage.

## Business rules

- PHP amounts are stored as integer centavos. Booking times display in Asia/Manila. Catalog prices are snapshotted when booking.
- Table and private-package bookings require Staff confirmation. Private bookings occupy an independently reservable table/room exclusively. Scheduled events may reserve one exclusive resource; guest registrations consume event capacity.
- Paid event registration holds capacity for 30 minutes. Booking/payment transactions enforce capacity and resource conflicts atomically.
- Partial cash payments are deposits. Event tickets issue after full payment; free events issue tickets immediately. Completion requires full settlement, so unpaid debt cannot disappear into completed history.
- Customers may edit/cancel eligible unpaid upcoming bookings. Paid cancellation uses a durable assistance request. Repeated requests preserve the first timestamp; staff delay does not reduce the original request's refund entitlement.
- Refund precedence uses Manila calendar dates: scheduled date 0%; one to three days before the scheduled date 50%; the calendar day after booking 100%; otherwise Admin review. Percentages apply to money paid, with fractional centavos rounded down. Cancellation alone does not return money.
- Accounting is an operational cash-basis report: confirmed allocated receipts minus confirmed refunds and event expenses. Outstanding refers to eligible active bookings in the selected start-date range. Unallocated receipts/refunds appear separately. This is not a statutory accounting ledger.
- Referenced catalog records are archived, expenses voided, and financial adjustments retained. Customer data stays protected by RLS even when calling Supabase directly.

## Tests and verification

```powershell
npm.cmd test
npm.cmd run test:integration
```

Unit/API/DOM tests run without PayMongo credentials. API tests open local loopback connections. The HTTP integration suite uses real Supabase and requires disposable, confirmed QA accounts in a **dedicated development project**, described below; without fixtures it explicitly skips. Never use real customers or a production database.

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

Verified behavior includes registered-account login, role denials, catalog CRUD, persistence through a fresh application instance, concurrent last-seat purchases, exclusive-resource conflicts, cash-payment replay, full-payment tickets, duplicate check-in, expense/report calculations, paid assistance requests, reviewed/refund replay and archive/void history.

The public home was visually inspected in the in-app browser. Further desktop/mobile browser automation was blocked by a Windows browser-URL verification error; role flows were verified through real HTTP and DOM tests. Original Figma assets and source slot mappings are in [docs/figma-assets.json](docs/figma-assets.json).

## Development tools

Open this folder in Visual Studio Code. Import [the Postman collection](postman/restaurant-events.postman_collection.json), set its base URL and role tokens in a private environment, and use [the API guide](docs/api.md). Never save real tokens/passwords into the tracked collection.

The Express server binds to loopback for local use. Public hosting, HTTPS/proxy setup, GitHub push and deployment have not been performed. Use a Node-compatible host when configuring deployment.
