# Super Admin Implementation Plan

**Delivery status — 2026-11-12:** All eight implementation tasks, staged development migrations, and final review fixes are delivered on `codex/super-admin`. The checklist below preserves the approved plan. See the [delivery and verification record](../reports/2026-11-12-super-admin-delivery.md) for completed evidence and the remaining real Xendit/live Auth verification prerequisites; do not restart these tasks from this original checklist.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Super Admin access, content publishing, and the revised reservation and payment workflows in three runnable stages.

**Architecture:** Express authenticates Supabase sessions and enforces route permissions. Supabase policies and commands enforce the same access rules and serialize changes to bookings, payments, and tickets. Bootstrap views consume the same endpoints for each authorized role.

**Tech Stack:** Node.js 22+, Express, Supabase Auth, PostgreSQL, Supabase Storage, Bootstrap, Xendit Payment Sessions, Node test runner, Supertest, and JSDOM.

**Spec:** [Approved staged design](../specs/2026-11-10-super-admin-design.md)

## Global constraints

- Use `codex/super-admin`. Keep each stage runnable and preserve booking, ticket, and payment history.
- Public signup always creates Customers. Staff and Admin account provisioning is exclusive to Super Admin. Secrets and provider credentials stay server-side.
- The ₱500 charge applies only to new table reservations. All package and event paths exclude this charge.
- Use Asia/Manila for booking dates, hold expiry displays, scheduled publishing, and refund eligibility.
- Use the linked Figma nodes for interface implementation. Preserve the current Bootstrap patterns and verify rendered screens.
- Run migration tests against an isolated database or a development transaction that rolls back. Apply migrations and provision the first Super Admin on the intended environment only after the stage passes its checks.

## Review focus

- An Admin with a session issued before rollout still cannot mutate users or Catalog. Task 1 tests HTTP and direct database calls.
- A retry after creating an Auth invite cannot promote a public signup or overwrite an existing Staff or Admin role. Task 2 tests partial failure and account collisions.
- Audit exports use the viewer’s allowed actor roles even when the query requests a broader role. Task 3 tests both output formats and direct reads.
- A draft or unpublished file cannot be fetched by guessing a media identifier. Task 4 tests direct delivery and publication boundaries.
- A repeated or late provider callback cannot settle a released table twice or displace another reservation. Task 7 tests both cases.

## Stage 1 · Roles, Catalog, accounts, and logs

### Task 1 · Enforce role and Catalog boundaries

**Files:** `src/middleware/auth.js`, `src/features/{catalog,bookings,tickets,accounting,payments}/routes.js`, `src/features/users/routes.js`, `public/js/{app,core}.js`, `public/js/views/operations.js`, a `super_admin_roles` migration, `tests/api-security.test.js`, and `tests/integration/super-admin-roles.sql`.

- [ ] Add failing cases for existing Admin sessions calling Catalog writes and user mutations through REST and Supabase, and for Super Admin reaching reservations, check-in, cash recording, refunds, Accounting, and archived Catalog records. Verify Customer and Staff reads retain their existing scopes.
- [ ] Extend the profile role constraint and current-role checks. Make `requireRole('admin')` inheritance explicit in the HTTP role lists. Restrict Catalog policies and commands to `super_admin` and preserve active offering reads for operational users. Restrict `app_command('update_user', ...)` to Super Admin and targets with current and requested roles of Staff or Admin. Retain the final active Admin safeguard.
- [ ] Keep `GET /api/users` and its email lookup available to Admin and Super Admin. Render the Admin directory without mutation controls. Expose Catalog and user mutation controls only to Super Admin and enforce the same route guards when opening URLs directly.
- [ ] Run the targeted API and rollback SQL tests, verify role navigation using Figma, and commit the access-control changes.

### Task 2 · Provision Staff and Admin accounts and bootstrap Super Admin

**Files:** `src/features/users/routes.js`, `src/features/users/provision.js`, `src/app.js`, `public/js/views/operations.js`, `scripts/bootstrap-super-admin.js`, `package.json`, `README.md`, and `tests/user-provisioning.test.js`.

- [ ] Test `POST /api/users` with `{email, display_name, role}` for a successful Staff invite, successful Admin invite, unauthorized actor, malformed role, pre-existing account, and retry after Auth creation succeeds but role assignment fails.
- [ ] Implement `provisionUser({clients, actor, email, displayName, role})`. Bind provisioning to a durable server-owned record keyed by normalized email. Link the Auth user ID to that record before assigning privileges. Recover only an identity verifiably created by that invite, never an existing public signup. Record success in the audit trail and keep failed provisioning unprivileged.
- [ ] Add the Super Admin invite form and a trusted `npm run bootstrap-super-admin -- <verified-email>` command. Require the intended email, verify the Auth identity, preserve existing Admins, and guard the first Super Admin claim atomically. Verify sign-in for the supplied account when its email is available.
- [ ] Run the provisioning tests and document the invite and bootstrap flow, then commit.

### Task 3 · Deliver Audit Logs and General Logs

**Files:** An `audit_actor_roles` migration, `src/features/audit/routes.js`, `src/app.js`, `public/js/views/audit.js`, `public/js/{app,core}.js`, `tests/audit-routes.test.js`, and `tests/integration/audit-scope.sql`.

- [ ] Test Staff, Admin, and Super Admin activity with overlapping filters, forged role filters, role changes after an action, and historical records with unknown roles. Check the JSON and CSV routes against the same expected actor set.
- [ ] Capture `actor_role` at event time for existing audited mutations and add missing coverage for operational booking, payment, refund, check-in, and provisioning actions. Preserve unclassified history and restrict table access. Expose a scoped read command using paged role, module, and text filters.
- [ ] Wire `GET /api/audit` and `GET /api/audit/export` through the same read command. Return only display-safe log fields. Use the existing CSV escaping rules. Implement the Figma search, filters, table, and export. Place Admin’s Audit Logs below Accounting and label the Super Admin screen General Logs.
- [ ] Run the targeted tests and the complete suite, verify the three role flows and export, and commit Stage 1.

## Stage 2 · System Settings and publishing

### Task 4 · Publish editable text and images

**Files:** A `website_content` migration, `src/features/content/routes.js`, `src/app.js`, `public/js/views/settings.js`, `public/js/views/{public,about,contact,catalog,account}.js`, `public/js/app.js`, and `tests/content-publishing.test.js`.

- [ ] Test reading the current defaults, saving a draft, publishing the exact preview, losing access after an account is disabled, rejecting unsupported uploads, and denying a direct request for an unpublished image.
- [ ] Implement `GET /api/content` for published content and authenticated Super Admin draft, upload, and publish endpoints under `/api/settings/content`. Use an allowlisted slot registry, bounded plain text, a private storage bucket, and a same-origin media route that serves only published assets. Publish text and asset pointers atomically and audit the publish.
- [ ] Build General Details and Image Details from Figma. Bind published slots to shared branding, public pages, catalog/event pages, and the customer dashboard with current defaults. Verify all placements and commit.

### Task 5 · Publish announcements and boosts

**Files:** A `promotional_content` migration, `src/features/content/routes.js`, `public/js/views/{settings,public,catalog,account}.js`, and `tests/promotional-content.test.js`.

- [ ] Test draft and archived exclusions, scheduled start and end boundaries, guest and Customer audiences, and boosts referencing unpublished or archived targets. Confirm a boost cannot affect a quote.
- [ ] Add Super Admin CRUD under `/api/settings/announcements` and `/api/settings/boosts`. Expose only eligible published content through the public and authenticated reads from Task 4. Store schedule instants with time zones and validate audience and placement server-side.
- [ ] Implement the Figma forms, lists, and previews. Render announcements on Home and the customer dashboard and active boosts on eligible package and event cards. Run the focused tests and the suite, then commit Stage 2.

## Stage 3 · Booking operations, pricing, and payment cutover

### Task 6 · Calculate flat packages and update the operational views

**Files:** A `flat_package_pricing` migration, `src/features/{bookings,catalog}/routes.js`, `src/features/bookings/schemas.js`, `public/js/views/{operations,reservations,catalog,account}.js`, `public/js/app.js`, both seed entry points, and `tests/integration/package-pricing.sql`.

- [ ] Test the three named base quotes, two extras adding exactly ₱2,000, insufficient room capacity, a legacy unpaid edit under its original rate, independent event pricing, and same-day package rejection across Manila midnight.
- [ ] Store a flat price in centavos, included guests, and extra guest count for new private package bookings. Snapshot their pricing terms and initialize event admission rates from existing prices before migrating packages. Apply the customer date rule to creation and changes. Expose the same quote calculation to customer and staff-assisted entry points.
- [ ] Rename Point of Sale to Transactions. Add a kind filter to dashboard and reservation reads and both operational views. Apply it to rows and related counts and preserve the selection on refresh. Verify against Figma and commit the pricing and filtering changes.

### Task 7 · Gate table confirmation on payment and switch to Xendit

**Files:** A `table_fees_xendit` migration, `src/features/payments/{xendit,routes,webhook}.js`, `src/{app,config}.js`, `public/js/views/reservations.js`, `.env.example`, `docs/payments.md`, `tests/payment-routes.test.js`, and `tests/integration/table-fees.sql`.

- [ ] Test a new table booking at 50,000 centavos, existing table totals, package and event exclusion, insufficient payment, expiry, and late or repeated provider delivery. Assert that one confirmed payment creates one receipt and never confirms an overlapping booking.
- [ ] Add the table payment requirement and 30-minute hold to the transactional booking commands. Release expired occupancy and verify eligibility again when settling a late payment. Reuse the cash workflow with the same confirmation guard.
- [ ] Replace new PayMongo checkouts with Xendit hosted Payment Sessions. Configure `XENDIT_SECRET_KEY` and `XENDIT_WEBHOOK_TOKEN` as server-only credentials. Match confirmed callbacks to the stored provider session, amount, and currency. Preserve historical PayMongo reporting and reconcile outstanding legacy attempts. Use provider stubs in automated tests and verify a Xendit test checkout only when credentials and a reachable webhook are available.
- [ ] Run the payment and database tests, verify reservation details in the browser, and commit.

### Task 8 · Require approval for Staff cancellations

**Files:** A `staff_cancellation_approval` migration, `src/features/bookings/routes.js`, `public/js/views/{reservations,account}.js`, `tests/integration/cancellation-approval.sql`, and `tests/tracker-ui.test.js`.

- [ ] Test a Staff request that leaves occupancy and tickets intact, a direct Staff cancellation denial, Admin approval after a Manila date boundary, Super Admin decline, and repeated approval. Test the existing paid Customer assistance route.
- [ ] Add one open approval request per booking and decision commands for Admin and Super Admin. Use the approved request timestamp for the existing refund policy and store request and decision reasons separately. Route paid Customer assistance into the same decision queue and preserve direct eligible Customer self-cancellation.
- [ ] Show pending approval and approval controls for the correct roles. Run the full suite, validate end-to-end booking, settlement, cancellation, refund and ticket behavior, and commit Stage 3.
