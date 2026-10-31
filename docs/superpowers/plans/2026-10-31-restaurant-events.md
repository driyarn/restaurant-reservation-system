# Restaurant Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a locally runnable reservation, event registration, ticketing, package POS and accounting system with a verified Supabase database and the supplied Figma design.

**Architecture:** Express serves a buildless HTML/CSS/JavaScript Bootstrap interface and a REST API. Supabase handles identity and persistent Postgres data; user-scoped clients and RLS protect reads, while narrowly granted transactional functions enforce booking, payment and ticket invariants. PayMongo test checkout is integrated through server-side calls and authenticated webhooks.

**Tech Stack:** Node.js, Express, Bootstrap, vanilla JavaScript, Supabase Auth/Postgres, PayMongo test API, Node test runner, Supertest, Postman. Pin maintained dependency versions after consulting current official documentation; commit the lockfile.

**Spec:** `docs/superpowers/specs/2026-10-31-restaurant-events-design.md` (approved).

## Global Constraints

- Title: Restaurant Reservation with Event Registration and Ticketing System.
- Customer, Staff and Admin roles; signup always creates a Customer.
- POS sells event packages to registered customers only. No walk-ins, food ordering or ingredient inventory.
- Figma file `W5E08KkbtWpykLlkKqdNxH`; green `#083c32`, gold `#d5b878`, warm surfaces, original exported assets, responsive Bootstrap.
- Money is integer PHP centavos; timestamps are UTC, displayed and calendar-compared in Asia/Manila.
- Unpaid paid-event holds last 30 minutes. Table/private-package bookings require staff confirmation; default table duration is two hours.
- No overselling, overlapping exclusive resources, client-controlled prices, browser-confirmed payments or duplicate ticket admission.
- Private packages reserve an independently reservable table/private room exclusively; published scheduled events may block a resource once.
- Cash deposits are allowed; event tickets require full payment, except free events issue immediately.
- Paid changes/cancellations require staff assistance. Refund precedence: scheduled date 0%, one to three calendar days before scheduled date 50%, next calendar day after booking 100%; all other cases need administrator review. Refund amounts are based on amount paid. Entitlement is separate from money actually returned.
- PayMongo starts in test mode; online refund initiation is manual in the provider console with confirmed reconciliation in the application.
- Accounting reports confirmed receipts minus confirmed refunds and event expenses. Financial records are reversed/voided, never silently deleted.
- Run locally first. Do not deploy the Express app to Cloudflare Worker-based Sites hosting.
- Use the selected Supabase organization `hhvjfyszechfrvovlvoc`. Project creation must use the native cost flow; do not accept nonzero costs without agreement.
- Secrets stay in ignored local environment files and server memory; no service-role keys in the browser, source, screenshots or logs.
- Missing database/payment configuration must be explicit; do not silently supply an in-memory substitute.

## Review Focus

1. Manila midnight changes a refund day even when UTC date does not; test with timestamps on both sides of that boundary in Task 3.
2. Two users buy the last event seat simultaneously; exactly one succeeds and no extra ticket exists, tested in Task 3/5.
3. A paid webhook arrives after capacity was released and sold; retain money received for reconciliation without issuing tickets, tested in Task 4.
4. A staff member or customer bypasses the UI and calls privileged routes/RPCs; deny role changes, foreign bookings and financial mutations, tested in Task 2/4.
5. CSV cells begin with formula characters and empty report ranges have no data; exports are safe and totals remain zero, tested in Task 6.

## Files and responsibilities

- `package.json`, `package-lock.json`, `.gitignore`, `.env.example`: scripts, pinned dependencies and safe configuration.
- `src/server.js`, `src/app.js`, `src/config.js`: startup, HTTP composition and validated settings.
- `src/lib/supabase.js`, `src/lib/errors.js`, `src/middleware/auth.js`, `src/middleware/validate.js`: trusted clients, error translation, authentication and request validation.
- `src/features/auth/routes.js`, `src/features/catalog/routes.js`, `src/features/bookings/routes.js`: identity/profile, package/event/resource CRUD, booking REST endpoints.
- `src/features/bookings/policy.js`, `src/features/bookings/schemas.js`: pure calendar/refund/quote rules and input contracts.
- `src/features/payments/routes.js`, `src/features/payments/paymongo.js`, `src/features/payments/webhook.js`: cash/refunds, provider API and signature verification.
- `src/features/tickets/routes.js`, `src/features/accounting/routes.js`, `src/features/accounting/csv.js`, `src/features/users/routes.js`: tickets, management reporting, safe export and administration.
- `supabase/migrations/<cli-generated>.sql`: schema, RLS, resource occupancy, transactional functions and execution grants. Split schema/security and booking/payment transactions into generated migrations.
- `supabase/seed.sql`, `scripts/bootstrap-admin.js`, `scripts/seed.js`: explicit development catalog seed and trusted first-admin setup.
- `public/index.html`, `public/css/app.css`, `public/js/app.js`, `public/js/api.js`, `public/js/auth.js`: page shell, design tokens, navigation, HTTP and identity lifecycle.
- `public/js/views/{public,auth,dashboard,catalog,bookings,pos,tickets,accounting,users,profile}.js`: focused browser views and real form interactions.
- `public/assets/`: original locally downloaded Figma assets; `docs/figma-assets.json`: node/slot/file mapping for inspection.
- `tests/{auth,catalog,policy,bookings,payments,tickets,accounting,users}.test.js`: unit and API cases with explicit injected provider/database dependencies where appropriate.
- `tests/integration/{rls,reservations,payments,reporting}.test.js`, `tests/helpers/`: real dedicated test-project checks and fixture cleanup.
- `README.md`, `docs/api.md`, `postman/restaurant-events.postman_collection.json`: setup, permissions, environment, policy and usable API examples.

## Shared interfaces

`createApp({config, clients, paymongo}) -> Express.Application` allows HTTP tests without opening a port. `clients.forToken(accessToken) -> SupabaseClient` uses the caller token; privileged client is server-only. Auth middleware sets `req.actor = {id, role, active, accessToken}` only after `auth.getUser` and trusted profile lookup. `requireRole(...roles)` and ownership checks protect every operation.

API responses use `{data, meta?}` or `{error: {code, message, fields?}}`; use 400 validation, 401 authentication, 403 authorization, 404 absent/inaccessible entity, 409 state/capacity conflict, 422 unsupported policy/state, 503 unconfigured/unavailable dependency. Paginate lists with bounded limit/offset. Never return privileged provider error bodies.

Database functions return structured rows and raise stable error codes translated by the API. Ordinary data reads use caller-scoped clients. Sensitive functions authorize `auth.uid()` and trusted roles internally or, for webhook-only operations, are executable only by `service_role`. Role helpers belong in a non-exposed schema with fixed search paths and restricted grants.

### Task 1: Runnable secure application foundation

**Files:** package/config/server/app/error files, `.env.example`, initial README, `tests/app.test.js`.

**Interfaces:** Produces `loadConfig(env) -> config`, `createApp(...)`, GET `/api/health` and GET `/api/config` containing only public Supabase URL/key and frontend feature availability.

- [ ] Write `health_route_returns_ok` and `public_config_never_exposes_secrets` using Supertest; assert missing configuration is explicit and malformed JSON is a bounded 400 response.
- [ ] Run `node --test tests/app.test.js`; confirm failure from missing modules/routes.
- [ ] Check current official Express, Bootstrap, Supabase and PayMongo docs, Node availability, and Supabase changelog. Select/pin maintained dependencies; install using Windows-safe commands and escalation only if blocked.
- [ ] Implement HTTP composition, Helmet, rate limits, same-origin restrictions, JSON/body size bounds, centralized errors and static serving. Webhook raw body parsing must precede ordinary JSON parsing. Bootstrap is served from an installed local dependency, not a runtime CDN.
- [ ] Run `node --test tests/app.test.js`; expect all foundation assertions pass. Run `npm start` with missing config and verify health/readiness clearly distinguishes configuration state.
- [ ] Commit only foundation files and lockfile with `feat: add Express application foundation`.

### Task 2: Supabase identity, schema, catalog and access control

**Files:** Supabase client/auth/validation files; auth/catalog/users routes; generated schema/security migration; catalog seeds/admin bootstrap; auth/catalog/users and RLS tests.

**Interfaces:** GET `/api/me`, PATCH `/api/me`; `/api/packages`, `/api/events`, `/api/resources` with GET/POST/PATCH/DELETE; GET `/api/users` and PATCH `/api/users/:id` admin-only. Public catalog lists published offerings only. DELETE archives referenced records; only unused drafts can be hard-deleted. Supabase Auth browser calls provide signup/signin/signout/recovery.

- [ ] Write tests asserting self-signup role spoofing is ignored, inactive profiles are denied, Customer cannot edit catalog, Staff cannot list/manage roles, Customer cannot read another profile, unknown role fields are rejected and the final active Admin cannot be demoted.
- [ ] Run `node --test tests/auth.test.js tests/catalog.test.js tests/users.test.js`; confirm expected missing-implementation failures.
- [ ] Create the Supabase project in the selected organization, Singapore region, through native tools and wait for healthy state. Inspect existing tables before applying schema; get publishable connection data without printing privileged keys. Use the supported CLI to generate migration filenames; keep actual final schema in version control. Create profiles, packages, events, resources, bookings, occupancy, payments, refunds, expenses, tickets, audit log and webhook records with constraints/indexes.
- [ ] Implement RLS, internal trusted role checks and profile trigger that always assigns Customer. Profile PATCH accepts name/phone only. Install auth middleware and catalog validation; require valid published events, package guest bounds and nonnegative centavo prices. Preserve historical price snapshots and archive semantics. Seed only clearly documented development packages/resources/events; no invented paid transactions or users.
- [ ] Implement trusted admin bootstrap and last-admin guard with serialized role mutation. Audit protected changes. Require completed accounts for POS customer selection; never create walk-in identities.
- [ ] Run unit/API tests and `node --test tests/integration/rls.test.js` with dedicated test credentials; assert anonymous/customer direct REST writes to roles, payment state, prices and tickets fail. Verify own-profile writes and permitted catalog reads work. Run database advisors and fix findings.
- [ ] Commit with `feat: add Supabase identity catalog and roles`.

### Task 3: Atomic bookings, resource occupancy and refund policy

**Files:** booking routes/policy/schemas, generated transactional migration, policy/booking/reservation integration tests.

**Interfaces:** `refundQuote({bookedAt, startsAt, cancelledAt, paidCentavos}) -> {percent: 0|50|100|null, amountCentavos: number|null, requiresReview: boolean}`. POST/GET `/api/bookings`, PATCH `/api/bookings/:id`, POST `/api/bookings/:id/cancel`, POST `/api/bookings/:id/confirm`, POST `/api/bookings/:id/complete`, GET `/api/availability`. Database RPCs `create_booking`, `update_booking`, `cancel_booking`, `transition_booking` enforce caller, state and capacity atomically.

- [ ] Write policy tests: scheduled-date cancellation wins with 0%; 1/2/3 calendar days before gets 50%; next day after booking beyond three-day window gets 100%; uncovered timings return `requiresReview: true`. Include Manila-midnight boundaries and odd centavo amounts with deterministic floor rounding, never above amount paid.
- [ ] Write booking API tests for past dates, invalid reference combinations, unknown price/owner/status fields, archived offerings, paid edits, staff sales for nonexistent customers and cross-customer access. For Staff creation, require a valid active Customer profile selected explicitly.
- [ ] Run `node --test tests/policy.test.js tests/bookings.test.js`; expect relevant failures before implementation.
- [ ] Implement Manila calendar arithmetic; pending/confirmed/completed/cancelled transitions; immutable package snapshots; two-hour table default and package duration; 30-minute event holds. Paid cancellations are staff-assisted and create an entitlement/review record, not a fake refund. Uncovered refund requests remain review-required until Admin records an amount and reason.
- [ ] Implement SQL lock order and exclusion constraints for shared occupancy. Publishing an exclusive-resource event creates one occupancy row; registrations use only event seat count. Lock the event before expiring holds/counting seats; resource and event updates/cancellations release or move occupancy atomically. Reject capacity reductions below active seats and package/resource edits invalidating active reservations.
- [ ] Run `node --test tests/integration/reservations.test.js`: two simultaneous last-seat purchases produce one success; overlapping table/private/event reservations conflict; adjacent bookings succeed; expired holds release seats; package repricing preserves existing quotes; replayed client create requests return one booking. Verify persistence using a fresh database client/server instance.
- [ ] Commit with `feat: add atomic reservations and refund policy`.

### Task 4: Cash payments, PayMongo test checkout and refund reconciliation

**Files:** payment routes/provider/webhook modules, generated financial functions migration, payment unit/API/integration tests.

**Interfaces:** POST `/api/bookings/:id/payments/cash`, POST `/api/bookings/:id/checkout`, POST `/api/payments/:id/refunds`, POST `/api/webhooks/paymongo`; server provider methods `createCheckout(input)`, `retrieveCheckout(id)`, `retrieveRefund(id)`. RPCs `record_cash_payment`, `apply_provider_payment`, `record_refund` serialize on booking and persist idempotency/audit data.

- [ ] Write payment tests for partial/full/overpayment, unauthenticated and Customer cash entry denial, replayed idempotency keys, malformed/stale/wrong signatures, wrong amount/currency/checkout, browser success redirect, and missing provider configuration returning actionable 503 errors.
- [ ] Run `node --test tests/payments.test.js`; confirm missing payment implementation failures.
- [ ] Verify current PayMongo checkout, webhook signing and refund retrieval docs. Implement server-created test checkout from outstanding balance only, with idempotent local checkout attempts. Persist pending attempts before external calls; do not keep a database transaction open over HTTP. Serialize active checkout creation with financial mutations. Cash collection is blocked while an online checkout is active unless that checkout is verified expired/disabled.
- [ ] Implement constant-time raw-body HMAC verification using the test-mode signature and documented header format. Restrict provider environment to test mode. Process provider event IDs idempotently only in the same transaction that applies state; retries after partial failure remain safe. Match provider checkout, booking, amount, currency and payment identity before mutation.
- [ ] Record confirmed receipts, partial balances and linked refunds. Cash refund records require authorized staff, reason and eligible amount; Admin alone resolves undefined policy amounts. Online refund reconciliation verifies the actual provider refund ID/payment/amount/status before recording. Total confirmed refunds cannot exceed paid receipts or approved entitlement.
- [ ] Handle expired holds under event lock: re-confirm if capacity remains, otherwise retain receipt and flag reconciliation without tickets. Preserve unexpected extra provider receipts visibly for Admin resolution instead of silently discarding them or counting them as normal package revenue; include them in a reconciliation/unallocated receipts summary. Financial adjustments never destroy original evidence.
- [ ] Run payment API/integration tests including duplicated webhooks, signature failures, concurrent cash/online race and late webhook after a replacement attendee paid. Use a fake provider for repeatable tests and one real configured test checkout/webhook only when credentials and reachability are available; never claim provider verification without evidence.
- [ ] Commit with `feat: add package payments and refund reconciliation`.

### Task 5: Admission tickets and auditable check-in

**Files:** ticket routes, ticket issuance/check-in SQL functions, ticket unit/API/integration tests.

**Interfaces:** GET `/api/tickets`, GET `/api/tickets/:id`, POST `/api/tickets/check-in`; `check_in_ticket(code, expectedEventId)` validates and consumes one ticket atomically. Responses provide owner-visible QR payload and receipt links, never expose codes in public lists.

- [ ] Write tests: free event issues exactly one ticket per guest; partially paid event issues none; full payment replay creates no duplicates; table/private bookings issue none; cancellation voids tickets; Customer cannot check in or access foreign tickets; event mismatch denies admission.
- [ ] Run `node --test tests/tickets.test.js`; confirm failures.
- [ ] Implement ticket issuance within the confirmed booking/payment transaction, unique booking/guest sequence constraints and random opaque codes. Generate QR images locally with a maintained library. Implement role-protected check-in and owner/operational print data routes.
- [ ] Run ticket tests and real-database duplicate-scan race; assert exactly one successful admission, the other reports used. Assert last-seat concurrent payment cannot issue surplus tickets.
- [ ] Commit with `feat: add event tickets and staff check-in`.

### Task 6: Package accounting, expenses and safe exports

**Files:** accounting routes/CSV utility, reporting SQL or authorized queries, expense/report API and integration tests.

**Interfaces:** GET `/api/accounting?from&to&packageId&eventId`, GET `/api/accounting/export`, `/api/expenses` GET/POST/PATCH/DELETE (void). Report returns receipts, refunds, net revenue, expenses, net result, outstanding, reconciliation items, transaction rows and chart series under the same filters. Dates are inclusive Manila dates represented as a half-open UTC interval.

- [ ] Write tests using actual receipt/refund/expense fixture values: net revenue = receipts - refunds; net = revenue - expenses; cancelled unpaid balances excluded; partial active bookings include only outstanding balance. Confirm Staff/Customer receive 403 and empty ranges produce zero totals/empty chart series.
- [ ] Write `csv_formula_prefixes_are_escaped` for `=`, `+`, `-`, `@`, tabs, CR, commas, quotes and embedded newlines. Test report/export share identical date/package/event filters and Manila date boundaries.
- [ ] Run `node --test tests/accounting.test.js`; confirm failures.
- [ ] Implement admin-only accounting, event-associated expense CRUD/void with audit, receipts/refunds-based aggregates and explicit reconciliation totals. Use security-invoker queries/views or restricted functions. Prevent double counting join fanout and separate booking date from receipt/refund effective date.
- [ ] Run reporting tests and `node --test tests/integration/reporting.test.js`; confirm exact fixture totals and safe downloadable CSV. Run database security/performance advisors again.
- [ ] Commit with `feat: add package accounting and expense management`.

### Task 7: Figma interface and complete user workflows

**Files:** public HTML/CSS/browser modules/assets, asset mapping, relevant API config wiring.

**Interfaces:** Browser `api(path, {method, body}?)` attaches current access token, refreshes once on expiry and displays bounded errors; view render functions consume real API data. Role comes from `/api/me`, never user-editable browser flags. Browser navigation does not override server authorization.

- [ ] Inspect full Figma context and screenshots for public home `57:191`, signin `1:3`, signup `57:121`, recovery/reset `201:98`/`201:259`, Customer home `166:2`, packages `309:47`, reservations `149:6614`, tickets `345:2`, profile `345:549`, Admin dashboard `403:57`, reservations `445:306`, ticketing `445:229`, POS `403:617`, accounting `445:127`, users `403:977` and Staff references. Fetch child contexts for sparse outputs. Download original assets using tool-provided instructions; map each file to its design slot.
- [ ] Implement local Bootstrap shell and design tokens; public home/about/contact information as supported by the design, authentication forms, signup email verification, forgot/reset password and signout. Use Supabase SDK auth events for session lifecycle. Parse recovery callbacks safely and clear transient tokens from URLs. Do not fake Google OAuth or contact delivery; configure actual integration if implemented, otherwise keep unavailable controls explicit.
- [ ] Implement Customer dashboard, package detail, event listing, real availability search, table/private/event booking forms, own reservation history/edit/cancel, staff-assistance cancellation request for paid bookings, checkout, ticket/receipt printing and profile editing. Success/empty/loading/error states must reflect server results; no decorative working-looking actions.
- [ ] Implement Staff/Admin booking management, registered-customer selector, package cart/guest count POS, partial/full cash collection, checkout initiation, receipt view, manual refund/review workflow and QR code entry/check-in. Integrate camera scanning only if supported with clear manual fallback and user-controlled camera permission.
- [ ] Implement Admin catalog/event/resource CRUD with validation and archive confirmation, role/active status management, accounting cards/charts/filter/export and event expense forms. Hide food menu/inventory navigation. Show historical records and financial adjustments without destructive deletion controls.
- [ ] Verify each visible asset exists locally and its slot/callsite/rendered dimensions match the design. Compare desktop screenshots, then test mobile navigation, forms, focus, labels, validation announcements, contrast, keyboard interactions and overflow. Reuse responsive components rather than fixed desktop coordinates.
- [ ] Exercise signup -> customer booking -> staff confirmation/payment -> ticket -> admission -> accounting using real Supabase records. Assert the same records persist after a server restart and display to the correct roles. Review browser console and server errors; do not proceed past unexplained failures.
- [ ] Commit with `feat: implement Figma reservation and package management interface`.

### Task 8: Delivery documentation, end-to-end verification and review

**Files:** README, docs/API, Postman collection, final environment example and automated test scripts.

**Interfaces:** `npm start` runs locally; `npm test` runs deterministic unit/API tests; `npm run test:integration` runs real dedicated-project tests and explicitly identifies missing configuration. README lists exact setup and verification limitations. Postman uses variables for base URL and tokens, with no embedded credentials.

- [ ] Document environment variables, Supabase project/schema setup, customer signup verification/recovery URLs, first-admin bootstrap, development seed, POS roles, Manila refund policy, reconciliation queue and PayMongo test/webhook setup. Clearly distinguish local working features from externally unverified provider behavior.
- [ ] Build a Postman collection covering auth token setup, packages/events/resources CRUD, bookings, cash/checkout/refunds, tickets/check-in, expense CRUD, reports/export, profile/users and expected unauthorized/invalid requests.
- [ ] Run `npm test`, dedicated database integration checks, `git diff --check`, database advisors, startup smoke check and full browser user flow once against the final source. Check secrets are ignored/untracked and static runtime files contain no temporary Figma URLs or privileged keys. Do not repeat passed suites without new changes or unresolved concerns.
- [ ] Request an independent whole-change review using the requesting-code-review skill, supplying approved spec, plan, test evidence and external limitations. Resolve material findings and rerun affected checks.
- [ ] Update task checkboxes/evidence in this plan, commit final docs/verification changes, and report local launch instructions, completed features, test results and any missing credentials or unverified external flows. Do not claim complete database/payment integration if its required checks remain blocked.

## Self-review

The eight tasks cover the approved visual scope, roles, catalog CRUD, atomic reservations, registered-customer POS, cash/online payment state, policy-based and manual-review refunds, tickets, expenses/reporting, security, setup, API examples and verification. The five Review Focus conditions each have an explicit test owner. Shared money/date/role/error conventions apply throughout. Financial function names and API contracts above are authoritative for task handoffs. Implementation may use smaller internal helpers without changing these public contracts.

## Execution handoff

Recommended: Native execution in this chat. These tasks share transactional database and authentication interfaces; one implementer can keep those consistent, followed by an independent whole-change review. Subagent-driven execution is also available, with a fresh implementer and reviewer for each task, at greater context cost. Await the user's plan review and execution-method selection before implementation, as required by the writing-plans skill.

## Execution record

User approved this plan and authorized both execution approaches where applicable. Shared API/integration work was implemented directly; isolated database, frontend and payment work used subagents. The package-focused scope and registered-customer-only rule were preserved.

- Tasks 1–6: implemented and verified with 65 unit/API/DOM tests, 11 real Supabase HTTP/role-view tests, and two rollback-only SQL suites. Database baseline `20261031141702_restaurant_core` is registered and matches the reproducible source schema.
- Task 7: all planned role views and original assets implemented. Public home was inspected in the browser; full rendered desktop/mobile comparison remains limited by the browser automation URL-verification failure. All role view renderers/binders were exercised against actual API data.
- Task 8: README, API guide, 50-request Postman collection, startup/admin/seed scripts and verification record supplied. Independent review produced actionable findings that were fixed with regressions, but ended before a complete final report; remaining review was performed by the author.
- Real PayMongo delivery deferred by explicit user choice: online checkout remains disabled. Cash payments and accounting are verified.
- Disposable QA users and records were removed. `.env` remains ignored and contains public connection values only; no secret payment/provider keys are configured.

See `docs/verification.md` for actual evidence, decisions and verification limits. Unchecked original steps above are retained as the original checklist rather than retroactively asserting unperformed visual/provider/independent-review checks.
