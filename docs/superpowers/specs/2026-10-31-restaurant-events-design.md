# Restaurant Reservation with Event Registration and Ticketing System

Date: 2026-10-31
Status: Approved by the user. Unspecified refund timing cases require administrator review, as confirmed after approval.

## Intent and agreed scope

Build a working restaurant reservation and event registration application, with database persistence, CRUD, validation, security, and Customer, Staff, and Admin roles. POS and accounting operate on event packages and associated bookings rather than individual food items. The supplied Figma file is the visual reference.

Use the supplied stack: HTML, CSS, JavaScript, Bootstrap, Node.js with Express, Supabase, REST APIs, and PayMongo. Supply Git-ready source, VS Code setup instructions, and a Postman collection. Live payment collection and public deployment are not required for the initial locally runnable delivery.

Success means a customer can register, sign in, browse packages and events, reserve a table or register for an event, pay through a configured test checkout, and retrieve a ticket; staff can manage bookings, sell packages, record cash payments, and check tickets; administrators can manage offerings and users and see accounting totals derived from actual records.

## Approaches

The selected approach is one Express application serving a Bootstrap frontend and a REST API, with Supabase Auth and Postgres. It matches the prescribed stack and keeps access control, payment integration, and accounting in one application.

A separate frontend application and backend service would add deployment and authentication coordination without a current requirement. A browser-only Supabase application would omit the required Express backend and complicate trusted checkout and receipt processing. These alternatives were not selected.

## Visual implementation

Figma file: https://www.figma.com/design/W5E08KkbtWpykLlkKqdNxH

Preserve the Krusty Krab brand, dark green sidebar (#083c32), gold accents (#d5b878), warm neutral surfaces, serif headings, card layouts, tables, and role-specific navigation. Adapt layouts responsively using Bootstrap. Use original exported assets locally; do not embed design screenshots as UI. Inspect full design context for each implemented screen, including child nodes when a response is sparse.

Reference screens include public home and authentication; Customer home, packages, reservations/events, tickets and profile; Admin dashboard, reservations, ticketing, POS, accounting and user management; Staff dashboard, reservations, ticketing, POS and profile. Food menu navigation and inventory screens are omitted from the operational application. Package inclusions can describe dining experiences without introducing food sales.

POS retains the Figma shell and sales layout, replacing food products with event packages. Accounting retains summary cards, charts, transactions, filters and export, using event-related categories. Sample Figma balances, reviews and user names are not represented as real production data. Empty states and any development fixtures are explicitly identified.

## Roles and authorization

| Role | Allowed actions |
| --- | --- |
| Customer | Manage own profile; read published packages/events; create, read, edit and cancel eligible own bookings; initiate own checkout; view own receipts and tickets. |
| Staff | Read operational bookings and customer contact details needed for service; create package sales for registered customers; confirm or complete bookings; record cash payments; validate and check in tickets; view own profile. No role management or accounting-wide access. |
| Admin | Staff capabilities plus CRUD of packages, scheduled events and tables; manage booking overrides with audit reasons; view accounting; record event expenses; export reports; manage user roles and account access. |

New accounts always receive Customer privileges. Role changes occur through an admin-only server operation and cannot be set through signup metadata or profile edits. Bootstrap the first administrator through an explicit documented trusted administrative step. Prevent removal or demotion of the final active administrator. Supabase Auth passwords remain managed by Supabase.

## Application and data boundaries

Express serves static frontend files and /api routes. Frontend requests carry a Supabase access token; backend validates the token with Supabase before authorization. Use user-scoped database clients and RLS for ordinary reads/writes. Narrow trusted database operations handle atomic bookings, payments, tickets, and role changes; authorize these server-side and restrict database execution grants. Privileged keys never reach browser code.

Core tables:

- profiles: auth user ID, display name, phone, role, active flag, timestamps.
- packages: title, description, inclusions, image, per-person price in integer centavos, minimum/maximum guests, duration, published/archive state.
- events: package reference, title, venue, optional exclusive resource reference, start/end, capacity, published/archive state.
- dining_tables: bookable resource with kind (table/private room), label, location, capacity, active state. Use a clearer resource-oriented table name during implementation if appropriate.
- bookings: owner, source (customer/staff POS), type (table/event/private package), event/package/table references as appropriate, start/end, guests, notes, lifecycle state, currency and immutable pricing snapshot.
- payments: booking, amount, cash/PayMongo method, pending/paid/refunded state, provider checkout/payment IDs, idempotency reference and timestamps.
- tickets: booking, opaque random code, event, valid/used/void state, check-in timestamp and staff identity; one ticket per admitted guest for event registrations.
- expenses: event or package association, category, description, amount, incurred date, void state and audit metadata.
- audit_log: actor, operation, record reference, timestamp and relevant non-secret change details.
- webhook_events: provider event ID, processing status and timestamps for duplicate protection.

Use foreign keys, check constraints, unique provider references, indexes, UTC timestamps and database-enforced business rules. Display times in Asia/Manila and amounts in PHP. Store transaction data durably; browser storage is not the database.

## Reservation and registration rules

Builder proposals for initial policy: table and private-package bookings require staff confirmation; published event registration reserves capacity immediately. Table/private-package bookings have no automatic expiry and require staff resolution. An unpaid paid-event registration holds capacity for 30 minutes. Availability queries and booking transactions expire stale holds even if a scheduled cleanup job is delayed.

Booking states are pending, confirmed, completed and cancelled; payment state is separate. Event registrations become confirmed after full payment, or immediately for a free event. Table and private-package bookings are confirmed by staff after availability review. No ticket is issued for table-only reservations. Private-package bookings provide receipts and confirmation details; admission tickets belong to scheduled event registrations.

All booking creation and changes recheck capacity atomically in Postgres. Prevent overlapping assignments to the same dining table or private room using time-range constraints or equivalent locked transactions. Proposed resource policy: a private-package booking must select an available table or private room and exclusively reserves that resource for its duration, including while pending confirmation. A scheduled event requiring exclusive space blocks its selected resource once when published; attendee registrations consume event capacity rather than reserving that resource again. Event resource blocks and table/private-package bookings share one conflict-enforced occupancy model. Administrators must define resources at independently reservable granularity; nested room/table resource layouts are outside the initial build. Scheduled event registrations cannot exceed event capacity, including active unpaid holds. Match guest counts to package/resource limits. Reject past dates, invalid date ranges, unpublished offerings and unavailable slots. A default two-hour table reservation duration is a builder proposal.

Customers may edit dates/guest count or cancel an unpaid booking before its start; edits revalidate availability and recalculate the unpaid quote. Paid bookings require staff assistance for changes, cancellations and refunds. Staff can cancel with an audit reason; cancellation voids tickets and releases capacity, but does not imply that money has been refunded. Completed records remain in history.

Snapshot package name, unit price and totals when a booking is created. Later package price changes do not alter existing bookings. Deposits are supported as partial staff-recorded cash payments; outstanding balances remain visible and tickets require full payment. Online checkout collects only the outstanding balance. Do not add tax, service-charge or discount calculations without an explicit configured policy; show the package total clearly.

## POS, checkout and ticketing

Staff choose a package/event, registered customer, date and guest count; the server calculates the price, saves the booking and accepts a cash payment or initiates PayMongo test checkout. Walk-ins are not supported; staff may create bookings only for registered customers with authenticated accounts. Bookings are visible to their customer owner and authorized operational roles.

PayMongo secret keys stay on the server. Checkouts are created server-side with trusted amounts and identifiers. Verify webhook signatures against the raw request body using current provider documentation; verify the provider payment belongs to the expected checkout and has the expected currency/amount. Browser return URLs never mark a booking paid. Repeated checkout requests and webhook deliveries must not double-record payment or issue duplicate tickets.

If a hold expires before payment succeeds, process the payment under a booking lock: restore confirmation only if capacity remains available; otherwise record the received payment and flag the booking for admin resolution/refund without overselling or issuing tickets. Prevent simultaneous cash and online collection from silently exceeding the balance; conflicting provider payments require an explicit reconciliation record.

Ticket QR codes contain an unguessable ticket identifier, not customer details. An authenticated staff/admin check-in operation checks event, payment, cancellation and ticket state and atomically marks the ticket used. A second scan reports already used. Printable tickets and receipts are accessible only to the owner or authorized operational roles.

For paid reservations and event registrations, customers who cancel on the calendar day after booking receive a 100% refund, except when the cancellation falls within three calendar days before the scheduled date, when a 50% refund applies, or on the scheduled date itself, when no refund applies. Scheduled-date cancellation takes precedence over all other refund rules. Calculate calendar dates in Asia/Manila and refund percentages against the amount paid. Other cancellation timing cases require administrator review; never silently assign a refund percentage to those cases.

Refunds are recorded only after a confirmed provider refund or a staff-recorded cash refund with a reason. The initial UI supports cash refund recording and reconciliation of externally completed PayMongo refunds; automatic online refund initiation is outside this first build. Preserve the original payment and use linked adjustment records rather than deleting financial history.

## Accounting and CRUD

Use an operational cash-basis reporting view: revenue equals confirmed receipts minus confirmed refunds, expenses equal active event expense entries, net equals revenue minus expenses, and outstanding equals balances on eligible active bookings. These are management reports rather than a full statutory accounting ledger. Group reports by date and package/event, with revenue/expense trend and expense-category charts. CSV export uses the same authorized filters and protects against spreadsheet formula injection.

Administrators can create/read/update/archive packages, events and tables; customers can create/read/update/cancel their bookings within policy; staff/admin can manage bookings and payment records within their permissions. Expenses support create/read/update/void with an audit trail. Deletion archives or voids referenced business records; hard deletion is limited to unused drafts. User management supports role and active-status changes rather than erasing authentication and financial history.

## Validation and security

Validate all inputs on the server using explicit schemas, with matching browser feedback. Bound string lengths, guest counts, numeric values, pagination and request body size; reject unknown sensitive fields. Use parameterized database operations and safe DOM text rendering. Return consistent API errors without secrets or internal SQL. Require authentication and object-level ownership checks on every protected operation, including receipts and exports.

Enable RLS on application tables with tested owner/role policies. Prevent direct client writes to payment status, pricing snapshots, ticket use state and role fields. Review definer functions, views, grants and search paths. Restrict CORS to configured origins, apply security headers and rate limiting, and keep secrets in ignored environment files. Avoid authentication tokens in URLs or logs. Protect credentials and personal data in audit records and fixtures.

## Configuration and delivery

The workspace currently has no application source. The connected Supabase tool returned no projects. Do not silently substitute an in-memory database for the required integration. Provide schema/setup scripts, a safe seed path, .env.example, startup instructions, tests, and a Postman collection. A usable Supabase project and API configuration are required to verify persistent workflows. Project creation requires the user's organization selection, and any quoted nonzero cost requires agreement. PayMongo test credentials and webhook configuration are required for verified provider checkout.

Develop and run locally first. Hosting must support a Node.js Express server. Sites hosting runs Cloudflare Workers, so it is not the deployment target for this selected architecture. Git/GitHub publishing and public production deployment are left for a separately configured destination. Never commit credentials.

## Verification and acceptance

Verify signup/login/session handling and recovery; CRUD persistence across restart; role boundaries and cross-customer denials; malformed inputs; concurrent table/event booking attempts; expired holds; pricing snapshots; cash partial/full payments; checkout idempotency and signed webhook replay; free/paid ticket issuance; duplicate check-in; cancellation/refund accounting; date-filtered reporting and CSV export. Use meaningful integration tests against a dedicated configured test database, plus focused automated unit/API tests. Avoid tests that contact live payment endpoints.

Compare implemented desktop screens with full Figma context/screenshots, inspect responsive layouts and local assets, and exercise the complete customer-to-staff workflow in a browser. Clearly report checks blocked by missing external configuration; do not describe untested live integrations as complete.

## Decisions left to the builder

Choose maintained pinned dependency versions after checking current official documentation, module layout, schema filenames through the supported Supabase workflow, API route names, accessible Bootstrap components, reporting chart implementation and test tooling. Preserve the agreed stack and behaviors. The initial booking policies, exclusive private-package resource policy, two-hour table duration, cash-basis reporting, manual online refund reconciliation and test-mode-first payment setup above are proposed defaults for approval, not earlier user instructions.
