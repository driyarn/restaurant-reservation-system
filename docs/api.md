# REST API

Base URL: `http://localhost:3000/api`. JSON responses are `{data, meta?}`; errors are `{error:{code,message,fields?}}`. Send `Authorization: Bearer <Supabase access token>` on protected endpoints and `Content-Type: application/json` on JSON requests. Tokens are verified against Supabase and active database profiles; browser-provided role claims do not grant access.

| Endpoint | Method | Access / purpose |
| --- | --- | --- |
| `/health`, `/config` | GET | Public health/public configuration; no server secrets. |
| `/packages`, `/events`, `/resources` | GET | Public published/active catalog; Admin can see drafts. Bounded `limit`/`offset`. |
| `/packages`, `/resources` | POST | Admin catalog creation. |
| `/events` | POST | Admin event creation with atomic resource occupancy. |
| `/packages/:id`, `/events/:id`, `/resources/:id` | PATCH, DELETE | Admin partial update/archive. Existing bookings/history remain. |
| `/availability` | GET | Public safe capacity/occupancy; no customer details. |
| `/me` | GET, PATCH | Own profile; PATCH only `display_name`/`phone`. |
| `/dashboard` | GET | Counts scoped to caller. |
| `/bookings` | GET, POST | Own or operational bookings; creation uses trusted catalog prices. |
| `/bookings/:id` | GET, PATCH | Visible booking detail including payments/tickets; eligible unpaid update. |
| `/bookings/:id/cancel` | POST | Customer unpaid cancellation or staff-assisted cancellation. `{reason}`. |
| `/bookings/:id/cancel-request` | POST | Customer own upcoming paid booking. `{reason}`. |
| `/bookings/:id/confirm`, `/complete` | POST | Staff/Admin lifecycle; completion requires settlement. |
| `/customers` | GET | Staff/Admin registered active customer selector. |
| `/bookings/:id/payments/cash` | POST | Staff/Admin. `{amount_centavos,idempotency_key}`. |
| `/bookings/:id/checkout` | POST | Owner or operational roles. `{idempotency_key}`; configured test provider required. |
| `/payments` | GET | Visible payments and refunds. |
| `/payments/:id/refunds` | POST | Authorized operational role; `{amount_centavos,reason,idempotency_key,provider_refund_id?}`. Online/manual-review refunds require Admin. |
| `/webhooks/paymongo` | POST | Provider raw JSON + `paymongo-signature`; signed test checkout paid event. |
| `/tickets`, `/tickets/:id`, `/tickets/:id/qr` | GET | Owner/operational roles; QR endpoint returns PNG. |
| `/tickets/check-in` | POST | Staff/Admin. `{code,event_id}`; one successful admission. |
| `/users`, `/users/:id` | GET, PATCH | Admin list/change `role`/`active` with `reason`. |
| `/expenses` | GET, POST | Admin event/package expense entries. |
| `/expenses/:id` | PATCH, DELETE | Admin update/void. |
| `/accounting`, `/accounting/export` | GET | Admin. Inclusive Manila `from`, `to`, optional `packageId`, `eventId`; maximum 366 days. |

Authentication signup/signin/recovery use the Supabase JavaScript SDK, not custom password-storage endpoints. The Postman collection includes the standard Supabase password-token request for existing confirmed test accounts.

## Creation examples

```json
{"kind":"event","event_id":"event-uuid","guests":1,"notes":"Anniversary","idempotency_key":"unique-request-uuid"}
```

```json
{"kind":"package","package_id":"package-uuid","resource_id":"resource-uuid","starts_at":"2026-12-20T10:00:00Z","guests":4,"idempotency_key":"unique-request-uuid"}
```

Staff POS must additionally send `customer_id` of an active registered Customer. Table bookings omit package/event IDs and select a resource/date. Private packages use catalog duration; default table duration is two hours. Do not send prices, payment status, role or protected ownership fields.

Packages use `title`, `description`, `inclusions` array, local `image_url`, `unit_price_centavos`, `min_guests`, `max_guests`, `duration_minutes`, `published`. Events use `package_id`, optional `resource_id`, `title`, `venue`, `starts_at`, `ends_at`, `capacity`, `published`. Resources use `label`, `kind` (`table`/`private_room`), `location`, `capacity`, `active`.

Expense POST uses `event_id` and/or `package_id`, `category`, `description`, positive integer `amount_centavos`, and `incurred_on` calendar date. Accounting returns `summary` centavo totals, `transactions`, monthly `series`, expense `categories`, `bookings`, and separate reconciliation entries.

Errors: 400 invalid input, 401 missing/expired identity, 403 insufficient access, 404 unavailable object, 409 state/capacity conflict, 422 review/provider eligibility failure, 429 rate limit, 503 missing/unavailable external integration. Preserve a request's idempotency key across retries. A browser return URL is never proof of payment.
