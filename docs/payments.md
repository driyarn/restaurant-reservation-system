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

## Refunds

For a cancelled booking, a customer requests a refund and Admin/Super Admin reviews and approves its amount. In the booking receipt, select **Process Xendit refund**, review the amount and original receipt, check the authorization box, then confirm. The server uses the saved original payment ID; no provider ID needs to be typed. Approval alone never transfers money. Staff cannot initiate online refunds.

The attempt appears as Processing, Needs verification, Refund succeeded or Refund failed. **Check status** retrieves the existing attempt without creating another refund. The daily authenticated scheduler also checks a bounded number of outstanding attempts. Only a verified SUCCEEDED result records money returned, updates Accounting and fulfills the approved request when its amount is met. Unknown outcomes reserve the amount and must be checked rather than blindly retried. A verified FAILED attempt permits a fresh attempt. If an interruption occurs before the server claims submission, **Resume Xendit refund** reuses that existing attempt with its fixed original amount and reference, after explicit confirmation. Once claimed, only status checks are available while the result is unresolved. Database checks enforce approval, original payment ownership, policy entitlement and cumulative refund caps across receipts and manual returns.

**Record confirmed refund** remains available for refunds already completed outside this workflow. Staff can record cash returns; Admin and Super Admin can record online returns only after server retrieval verifies their provider reference, payment, amount, currency and succeeded status. Unresolved processing attempts reserve money against both paths.

Xendit uses `GET /v3/refunds/{refund_id}`, version `2024-11-11`, a `rfd-…` reference and `SUCCEEDED`. Legacy Xendit refund IDs are not supported by this V3 endpoint. The original receipt remains intact.

The server creates refunds using `POST /v3/refunds`, lists them with `GET /v3/refunds?payment_id=py-…`, and verifies the matching reference by retrieval. All use API version `2024-11-11` and server-only credentials. Refund processing needs the Xendit secret key and administrator database connection, independently of checkout availability. Eligibility and supported refund timing depend on Xendit and the payment channel.

## Official references and verification limits

Refund create/list contract checked November 18, 2026: [create refund](https://docs.xendit.co/apidocs/create-a-refund), [list refunds](https://docs.xendit.co/apidocs/list-refunds-for-a-payment). Checkout references checked November 11, 2026: [create session](https://docs.xendit.co/apidocs/create-session), [retrieve session](https://docs.xendit.co/apidocs/get-session), [session webhooks](https://docs.xendit.co/apidocs/webhook-notification-sent-defined-webhook-url-updates-payment-session), [webhook handling](https://docs.xendit.co/docs/handling-webhooks), [retrieve payment](https://docs.xendit.co/apidocs/get-payment), [retrieve refund](https://docs.xendit.co/apidocs/get-a-refund).

Automated HTTP/provider fixtures and isolated PostgreSQL tests exercise the contract without remote provider actions. Browser fixtures verify fee, hold, reconciliation and refund presentation. Real Xendit checkout, refund retrieval and callback delivery need a separate integration check with a configured test account and reachable HTTPS webhook. No live migration is applied by these tests.

### Protected refund diagnostics

Refund provider failures emit structured `xendit_refund_diagnostic` warnings to Vercel runtime logs. In the project Logs view, filter Production and search that event name immediately after an administrator clicks Check status. Entries identify list/create/retrieve, HTTP method/status, a recognized provider error code, a validated request ID when present, and HTTP/network/invalid-response failure category. These logs are server-only; browser responses retain sanitized explanations. Raw provider messages/bodies, authentication headers, keys, payment references and customer details are excluded. Unknown codes or oversized/malformed error bodies are recorded as UNKNOWN. Existing uncertain attempts remain reserved; diagnostic collection does not retry submission or mark refunds successful.
