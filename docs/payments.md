# PayMongo test checkout and reconciliation

The server accepts test secret keys only. Configure `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, and the server-only Supabase secret in the ignored local environment file. Without all required configuration, checkout returns HTTP 503 before preparing a payment. No provider credentials are sent to the browser.

Checkout requests accept only an `idempotency_key` (8–128 letters, numbers, underscores or hyphens). The database authorizes the booking and snapshots its outstanding balance into a payment attempt. The server sends that amount in integer PHP centavos to PayMongo, with `metadata.booking_id` and `reference_number` set to the trusted booking UUID. The payment attempt UUID is the provider idempotency key. Only the service client can finalize the returned checkout ID and URL.

The hosted checkout return URLs are `/?payment=success` and `/?payment=cancelled`; visiting either URL does not change financial state. Checkout creation uses `POST /v2/checkout_sessions`; retrieval uses `GET /v1/checkout_sessions/{id}`. These versions follow the current [Hosted Checkout guide](https://docs.paymongo.com/docs/payment-channels-hosted-checkout) and [retrieval reference](https://docs.paymongo.com/reference/get_checkout_sessions).

Register one test-mode webhook endpoint at the publicly reachable HTTPS version of `/api/webhooks/paymongo`, subscribing to `checkout_session.payment.paid`. Localhost alone cannot receive provider deliveries. Preserve the request bytes: Express raw-body parsing is registered before ordinary JSON parsing. Verification follows the provider's [signature format](https://docs.paymongo.com/docs/developer-tools-webhook-setup-management): HMAC-SHA256 of `timestamp.rawBody`, test signature `te`, constant-time comparison, and a five-minute timestamp tolerance. Live-mode events are rejected.

After verification, the server retrieves the checkout and matches its booking metadata, paid payment ID, amount, PHP currency, and test mode to the signed event. A service-only database transaction applies the receipt, deduplicates provider event/payment IDs, and handles capacity/ticket issuance. Both the legacy event wrapper and the current `send.webhook` wrapper are accepted. The current documented wrapper omits an event ID, so identical bodies use a SHA-256 digest as their event key; the provider payment ID independently prevents duplicate receipts.

## Interrupted and expired checkouts

An HTTP timeout can leave an actual provider checkout behind. The server keeps the database attempt in `creating` and blocks other online/cash collection. Retry with the original request key while the attempt is less than 23 hours old; the provider receives the same payment UUID key. PayMongo [expires idempotency keys after 24 hours](https://docs.paymongo.com/reference/idempotent-requests), so older unfinished attempts require administrator reconciliation and cannot blindly retry.

A booking's 30-minute seat hold and PayMongo checkout status are separate. Hosted sessions [do not expire automatically](https://docs.paymongo.com/docs/payment-channels-key-concepts). An administrator can explicitly expire an unused session in PayMongo. Before a pending session is released for cash collection or replaced, the server retrieves it and verifies that its status is `expired` and that it belongs to the same booking. A paid or active session cannot be released based on browser input. An unfinished attempt without a known provider ID needs administrator investigation; it is never silently treated as a failed payment.

## Refunds

Staff can record a cash refund with a reason, centavo amount and stable idempotency key. The database checks cancellation, entitlement, previous refunds and authority for policy exceptions. These rows represent cash actually returned.

Online refunds are initiated externally in the provider dashboard for this initial version. An administrator enters the provider refund ID, amount, reason and idempotency key. The server retrieves the refund and requires `succeeded`, test mode, PHP, the exact amount, and the original provider payment ID. It records the confirmed adjustment through service-only `finalize_provider_refund`, preserving the original receipt and enforcing cumulative limits.

The current [Retrieve a Refund API reference](https://docs.paymongo.com/reference/retrieve-a-refund) specifies `GET /refunds/{id}`, which this adapter uses. The [refund guide](https://docs.paymongo.com/docs/payment-acceptance-refunds) still shows `/v1/refunds` for creation; this difference should be verified with configured test credentials before treating real provider reconciliation as exercised.

## Verification limits

The automated tests use local HTTP/provider fixtures; they never contact live payment endpoints. A real test checkout and publicly reachable signed webhook require the user's PayMongo test credentials and endpoint registration. Passing fixture tests does not establish that an account has enabled each configured payment method or that live provider delivery has been tested.
