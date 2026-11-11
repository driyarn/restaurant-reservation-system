# Xendit checkout and payment reconciliation

New online payments use Xendit hosted Payment Sessions. Configure server-only `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, `SUPABASE_SECRET_KEY` and an HTTPS `APP_URL`. Use Xendit test credentials during development and register the reachable `/api/webhooks/xendit` callback. Missing credentials or HTTP `APP_URL` disables checkout before preparing an attempt. Secrets never appear in `/api/config` or browser JavaScript.

New table reservations cost **₱500 total**, independent of guest count, and hold the table for 30 minutes. Full verified payment or recorded cash confirms the booking. Partial cash does not confirm. Packages and events have no table fee; old table reservations retain their saved totals. Event full-payment ticket rules and package pricing snapshots remain unchanged. Holds and booking dates display in Asia/Manila.

## Provider contract

The authenticated checkout endpoint accepts only a request key. SQL calculates the outstanding balance and stores it in a local payment attempt. A service-only atomic claim permits **one** remote creation call. `POST /sessions` uses Basic authentication, `PAY`, `PAYMENT_LINK`, `AUTOMATIC` capture, disabled payment-method saving, country `PH`, currency `PHP`, and the attempt UUID as `reference_id`. Stored integer centavos are converted to PHP major units only at this adapter boundary. The returned HTTPS URL must use an exact documented Xendit checkout hostname (including test hosts).

Session expiry follows the remaining booking hold, or 30 minutes when the booking has no hold. Xendit requires an expiry at least 10 minutes ahead. New attempts are refused with fewer than 11 minutes remaining, leaving a one-minute transport margin; staff can still record cash before expiry. This does not extend the reservation hold.

The browser's `/?payment=success` and `/?payment=cancelled` return URLs only report status. They never record payment or confirm a reservation.

The callback token is compared in constant time. The server retrieves `GET /sessions/{session_id}`, matches the stored attempt/session/reference/amount/currency and PAY contract, then retrieves `GET /v3/payments/{payment_id}` with `api-version: 2024-11-11`. Settlement requires the same payment/request IDs, `SUCCEEDED`, automatic capture, PHP and PH, exact request amount and captured total. A completed session alone is insufficient. Expiry callbacks also require matching server retrieval before releasing a checkout.

## Interrupted creation, expiry and late payment

Xendit's documented create-session API does not promise an idempotency header. A timeout, lost response, or crash after the claim leaves the attempt in `creating`. Retrying the same or a different request key **cannot** create another session or take cash against that booking. The UI retains the original attempt key. A successful response lost only to the browser is safely reused from the stored pending checkout.

For an uncertain remote result, an administrator must locate the session in the Xendit Dashboard using the local payment UUID/reference, obtain its `ps-…` session ID, and have a trusted server operator retrieve that exact ID with the adapter. There is no assumed API search by reference. Check its PAY/automatic contract, local reference, amount, PHP currency, expiry and hosted URL. Only after those checks should the trusted service call `finalize_provider_checkout` with the existing payment ID, booking ID, retrieved session ID, URL and expiry. Re-delivery of the verified callback then settles it; an expired session can be released after retrieval. If no session can be established, keep the claim blocked until provider investigation resolves it. Do not clear claims or blindly issue another POST.

An unresolved payment attempt does not extend inventory occupancy. Availability and every booking mutation expire elapsed table holds under the same transaction advisory lock used by booking/payment commands. Expiry cancels the unpaid hold and removes occupancy, allowing another booking. All table confirmation paths share one helper; it checks full payment, booking state/date, active resource/capacity and overlapping occupancy. Late confirmed payments reacquire a free slot atomically. When the slot is unavailable, the receipt is retained once for administrator reconciliation and never displaces another booking. An exclusion constraint independently prevents overlaps. Provider event and payment IDs deduplicate repeated deliveries; an unexpected distinct extra receipt is retained separately as reconciliation money.

## PayMongo history

Keep `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET` for outstanding legacy attempts and refunds. `/api/webhooks/paymongo` still verifies raw-body test signatures and retrieves the matching checkout before settlement. Existing pending sessions can be read/reused and verified expired; unfinished legacy creation requires administrator investigation. No new PayMongo session is created. Historical receipt methods and references remain readable.

## Refunds

This app records **money already returned**; it never sends a refund automatically. Staff can record cash returns. Admin and Super Admin can record a completed online refund after server retrieval verifies its provider ID, original payment, amount, currency and succeeded status. SQL preserves attribution, reason, idempotency, policy entitlement and cumulative refund caps.

Xendit uses `GET /v3/refunds/{refund_id}`, version `2024-11-11`, a `rfd-…` reference and `SUCCEEDED`. Legacy Xendit refund IDs are not supported by this V3 endpoint. Historical PayMongo uses `GET /refunds/{id}`, `ref_…`, `succeeded` and test-mode verification. The original receipt remains intact.

## Official references and verification limits

Checked November 11, 2026: [create session](https://docs.xendit.co/apidocs/create-session), [retrieve session](https://docs.xendit.co/apidocs/get-session), [session webhooks](https://docs.xendit.co/apidocs/webhook-notification-sent-defined-webhook-url-updates-payment-session), [webhook handling](https://docs.xendit.co/docs/handling-webhooks), [retrieve payment](https://docs.xendit.co/apidocs/get-payment), [retrieve refund](https://docs.xendit.co/apidocs/get-a-refund), [PayMongo checkout retrieval](https://docs.paymongo.com/reference/get_checkout_sessions), [PayMongo refunds](https://docs.paymongo.com/reference/retrieve-a-refund).

Automated HTTP/provider fixtures and isolated PostgreSQL tests exercise the contract without remote provider actions. Browser fixtures verify fee, hold, reconciliation and refund presentation. Current development credentials/webhook configuration are absent and `APP_URL` is HTTP; no real Xendit checkout, refund retrieval or callback delivery has been verified. A configured test account and reachable HTTPS webhook are required for that separate integration check. No live migration is applied by these tests.
