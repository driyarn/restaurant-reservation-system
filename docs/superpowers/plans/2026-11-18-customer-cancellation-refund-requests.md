# Customer cancellation and refund requests implementation plan

> Use superpowers:subagent-driven-development for independent database/UI tasks; root integrates API and release.

Goal: bugs 67/68 per approved spec, with direct customer cancellation only before scheduled start. Existing Express, vanilla JS, Supabase and Xendit stack; no automatic payout or real financial mutations in tests.

Spec: docs/superpowers/specs/2026-11-18-customer-cancellation-refund-requests-design.md.

## Database task
- [ ] Migration 20261118055530_customer_cancellation_refund_requests.sql: permit owners to directly cancel Pending/Confirmed bookings before starts_at regardless payment; resolve existing pending cancellation assistance, preserve Staff approval rule, payment attempts/reconciliation, policy, occupancy/tickets/audit atomically under global command lock.
- [ ] New public.refund_requests table: id, booking_id, requested_by, requested_at, request_reason, status (pending/approved/declined/fulfilled), decided_by/at, decision_reason, approved_amount_centavos, baseline_refunded_centavos, fulfilled_at. One unresolved pending/approved per booking; RLS read-only own active Customer and operational roles, no direct client writes.
- [ ] RPC public.refund_request_command(p_action text,p_payload jsonb), active verified auth.uid roles. request_refund payload {id,reason}; approve_refund_request {id,request_id,reason,amount_centavos}; decline_refund_request {id,request_id,reason}. Owner requests only cancelled/unrefunded eligible/review bookings, no definite exhausted policy. Decisions Admin/Super Admin only; positive approval amount <= remaining paid/receipt/policy entitlement. Return booking/request data as useful; HTTP UI refreshes actual booking.
- [ ] Capture baseline confirmed refunds at approval, trigger fulfilled when confirmed refunds cover baseline+approved amount. Never mark financial settlement at approval. Pending/approved requests block account deletion; anonymization scrubs request/decision notes. Keep historical audit references and no broadened privileges.
- [ ] RED/GREEN isolated SQL coverage: owner/roles, paid cancellation/before-start boundary, pending assistance resolution, pending provider attempts/late money retained, policy precedence, duplicates, approval limits/status transitions, refund fulfillment, deletion gate and PII handling.

## UI task
- [ ] reservations.js: Customer cancellation direct before start regardless paid; Staff retains request approval. Request refund button next to Print on cancelled bookings with gross paid > confirmed refunds; disable definite exhausted entitlement. New focused refund request UI module with request/history/review actions.
- [ ] New module exports refundRequestSection(booking), bindRefundRequests(dialog,booking,onRefresh), hasOpenRefundRequest(booking). Use booking.refund_requests nested array. Customer reason-only request; Admin approve amount/reason or decline reason; show approved awaiting return versus fulfilled. Do not initiate payouts. Existing confirmed-refund recording remains.
- [ ] Assistance requests filter includes unresolved refunds. Tests meaningful DOM/API fixtures for roles, action placement, dialogs, duplicates/state, visibility and rejection errors.

## Root API/release
- [ ] Add nested refund_requests(*) to bookings select. Add POST /bookings/:id/refund-request, POST /bookings/:id/refund-requests/:requestId/approve or decline with strict validated payload and trusted auth-role context; call RPC above, no service-role authorization bypass.
- [ ] Run isolated API RED/GREEN, complete npm suite, SQL suites and build; independent review. Apply migration, align hosted filename, push exact branch, deploy, check live anonymous denials/assets. Preserve unrelated QA guide and never cancel/refund real bookings during verification. Update requested tracker rows with precise evidence.
