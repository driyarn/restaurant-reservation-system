# Database contract

All IDs are UUIDs, money integer PHP centavos, timestamps UTC ISO strings. Caller-scoped Supabase clients use public `app_command(p_action text,p_payload jsonb)`; returns one JSON object (the affected row, except checkout preparation returns a payment row). Error messages begin `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INVALID`, `REVIEW_REQUIRED`. Direct financial/booking/role writes are revoked. `apply_provider_payment(p_payload)` is service-role only.

Tables (standard `id`, `created_at` on all business rows):

- `profiles`: id references auth.users, display_name, phone, role(customer/staff/admin), active, updated_at. Signup ignores role metadata. Own display_name/phone PATCH allowed.
- `packages`: title, description, inclusions(text[]), image_url, unit_price_centavos, min_guests, max_guests, duration_minutes, published, archived, updated_at.
- `resources`: label, kind(table/private_room), location, capacity, active, archived, updated_at.
- `events`: package_id, resource_id nullable, title, venue, starts_at, ends_at, capacity, published, archived, updated_at. Writes through upsert_event so exclusive occupancy stays atomic.
- `bookings`: customer_id, created_by, source(customer/pos), kind(table/event/package), package_id/event_id/resource_id nullable, starts_at, ends_at, guests, notes, status(pending/confirmed/completed/cancelled), package_title, unit_price_centavos, total_centavos, currency(PHP), hold_expires_at nullable, cancelled_at, refund_percent(nullable), refund_requires_review, reconciliation_required, idempotency_key, updated_at.
- `occupancy`: resource_id, booking_id/event_id, starts_at, ends_at; exclusion prevents overlap. Anonymous availability reads contain only occupancy identifiers/times, no customer information.
- `payments`: booking_id, amount_centavos, currency, method(cash/paymongo), status(creating/pending/paid/failed), idempotency_key, provider_checkout_id, provider_payment_id, checkout_url, expires_at, paid_at, reconciliation_required, created_by.
- `refunds`: payment_id, booking_id, amount_centavos, method, reason, provider_refund_id(nullable), created_by. Rows represent confirmed money returned.
- `tickets`: booking_id, event_id, guest_number, code(opaque UUID), status(valid/used/void), checked_in_at, checked_in_by.
- `expenses`: event_id or package_id required, category, description, amount_centavos, incurred_on(date), voided, created_by, updated_at.
- `audit_log`: actor_id, action, entity_type, entity_id, details(jsonb).
- `webhook_events`: provider_event_id unique, payment_id, processed_at.

Read nested joins use actual foreign keys: bookings -> profiles via customer_id (explicit `profiles!bookings_customer_id_fkey`); bookings -> packages/events/resources; payments/refunds/tickets -> bookings; refunds -> payments; events -> packages/resources. Staff can SELECT active customer profiles for POS. Staff can read payments and refunds needed for operational bookings; only Admin reads expenses/audit/webhooks.

Action payloads:

| Action | Payload |
| --- | --- |
| create_booking | kind, guests, idempotency_key, notes?; event_id for event; resource_id + starts_at for table; package_id + resource_id + starts_at for package; ends_at? for table only; customer_id required for staff POS |
| update_booking | id, guests?, starts_at? (non-event), resource_id? (non-event), notes?; unpaid before start only |
| cancel_booking | id, reason (required staff); customers unpaid before start only; returns booking with refund quote |
| request_cancellation | id, reason; customer own upcoming paid booking; persists cancellation_requested_at and cancellation_reason for staff queue |
| confirm_booking / complete_booking | id; staff/admin only |
| record_cash_payment | booking_id, amount_centavos, idempotency_key; staff/admin only |
| record_refund | payment_id, amount_centavos, reason, idempotency_key; cash only; undefined-policy review requires Admin |
| check_in_ticket | code, event_id; staff/admin only |
| update_user | id, role?, active?, reason; admin only |
| archive_record | table(packages/events/resources), id, reason?; admin only |
| upsert_event | id? plus event fields above; admin only; complete fields on update |
| create_checkout_attempt | booking_id, idempotency_key; owner/staff; trusted outstanding balance saved, expires in 30m |
| finish_checkout_attempt | Denied. Use trusted service-only finalize_provider_checkout after provider API response. |
| release_checkout_attempt | Denied. Checkout failures may be ambiguous; release_provider_checkout requires verified expiry. |

`apply_provider_payment`: provider_event_id, booking_id, provider_checkout_id, provider_payment_id, amount_centavos, currency(`PHP`). Server verifies signed provider event and retrieved checkout metadata booking_id before calling. Matches saved booking, checkout and amount. Replayed events/payment IDs are no-ops. Late/extra receipts are stored with reconciliation_required and never oversell or issue extra tickets.

Service-only `finalize_provider_checkout(p_payload)`: payment_id, booking_id, provider_checkout_id, checkout_url, expires_at?. Requires an existing creating attempt and HTTPS checkout.paymongo.com URL. Returns pending payment. Service-only `release_provider_checkout(p_payload)`: provider_checkout_id, status(`expired`) after retrieved provider status confirms expiry. Returns failed payment; cannot release paid receipts. Both wrappers are SECURITY INVOKER with private implementations and service_role execution grants only.

Online refunds require service-only `finalize_provider_refund(p_payload)`: payment_id, amount_centavos, reason, idempotency_key, provider_refund_id, actor_id (active Admin). Server first retrieves and verifies the completed provider refund. The caller app_command `record_refund` handles cash only. A creating checkout without a saved provider ID cannot be automatically released after an ambiguous provider timeout; investigate it through trusted operational access.

Admin direct INSERT/UPDATE allowed for packages/resources/expenses under RLS and invariant/audit triggers. Events use upsert_event. Profiles expose UPDATE(display_name,phone) only. Catalog deletion uses archive_record. Expense deletion is UPDATE voided=true. No hard financial deletion.

Bootstrap first Admin from trusted SQL/service role by updating profiles after authenticating a real account. App update_user prevents final active administrator removal. Seed contains clearly marked development catalog only. The verified existing-project baseline is registered as `20261031141702_restaurant_core`.

Review refinements: the first customer cancellation request timestamp is immutable and controls the refund calendar when staff honor it. Completion requires full settlement. Reconciliation receipts do not contribute to `private.paid`; an extra payment does not block an already funded legitimate booking. Service-verified excess-payment refunds may be recorded without cancelling that booking, and remain separate from ordinary package revenue/refunds. Booking totals are bounded to 1,000,000,000 centavos.

Read RPCs (SECURITY INVOKER wrapper, private authorized implementation):

- `availability(p_payload jsonb='{}')`, public: optional event_id/resource_id. Returns `{events:[{event_id,capacity,reserved_guests,available_guests}],occupancy:[{resource_id,starts_at,ends_at}]}`. Expires stale event holds before counting without leaking customer rows.
- `app_read('summary',{})`, authenticated: `{bookings,upcoming,tickets,pending_cancellations}` complete caller-visible counts, independent of list pagination.
- `app_read('accounting',{from,to,package_id?,event_id?})`, Admin: inclusive Manila dates, max 366 days; returns `{totals,receipts,refunds,expenses,reconciliation,bookings}`. Totals fields: receipts_centavos (excludes reconciliation), refunds_centavos, expenses_centavos, outstanding_centavos (active booking start dates in range), reconciliation_centavos, net_revenue_centavos, net_centavos. Arrays hold actual rows; receipt/refund rows add package_id,event_id,package_title for grouping. Receipt effective date is paid_at, refund date created_at, expense date incurred_on. Unlimited by UI pagination for correct export/totals.

Booking additions: `hold_expired` distinguishes automatic expiry from an explicit cancellation; `cancellation_requested_at` and `cancellation_reason` store the staff-assistance queue. Refund rows also require `idempotency_key`, unique per payment.

Accounting refunds linked to reconciliation receipts are returned in `reconciliation_refunds`, excluded from regular refunds/revenue, and deducted from reconciliation_centavos in the same selected date range. This keeps returning unallocated money from reducing package revenue.

The canonical clean-project migration is `supabase/migrations/20261031141702_restaurant_core.sql`, assembled from schema.sql + reads.sql and matched to the native migration service's registered baseline version. Run migration before seed.sql. Tests `tests/integration/database.sql` require trusted SQL access on a dedicated project; all fixture identities, bookings and financial data roll back. It does not require or embed passwords, API tokens or provider credentials.

Verification on 2026-10-31: initial command-existence assertion failed before implementation. The final rollback-only SQL harness passed against the connected project: RLS/grants, role spoofing, ownership, idempotency, free/partial/full tickets, duplicate admission, resource overlap/adjacency, capacity, expired holds, cash/refunds, late online receipt reconciliation, service-only finalization, redirect/booking mismatch and refund-accounting adjustments. Security advisors reported no schema/RLS/function findings; the final project advisory reports [Auth leaked-password protection is disabled](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection), a dashboard Auth configuration setting. Missing foreign-key indexes were fixed; remaining performance notices report unused indexes on the new database. The application test suite passed 63/63 after allowing HTTP tests to access loopback ports. Real provider API/webhook delivery requires configured test credentials and was not performed by these SQL tests.

The connected project was provisioned through execute_sql while iterating; its verified baseline has now been registered through the native migration service. The source migration is intended for a clean Supabase project and is not an idempotent schema installer. Development seeding is idempotent by catalog ID.
