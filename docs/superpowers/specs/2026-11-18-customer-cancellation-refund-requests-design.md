# Customer cancellations and refund requests — bugs 67/68

Approved with the user correction: direct customer cancellation is allowed only before the scheduled start. Bug 66's verified error-handling fix can proceed separately.

## Customer cancellation

Customers may directly cancel their own Pending or Confirmed table, package or event booking, including paid bookings, without administrator cancellation approval. Direct cancellation is available only before the scheduled start. Completed bookings remain historical and cannot be cancelled; already-cancelled bookings are not cancelled twice.

Require a cancellation reason. Atomically release availability, void tickets, resolve any existing pending cancellation request as superseded, calculate the existing Manila refund policy using the customer's actual cancellation time, and record an audit entry. A pending/uncertain online payment must remain tracked: cancelling does not erase it, claim it refunded, or permit duplicate collection. Late confirmed money on a cancelled booking stays subject to reconciliation.

Staff cancellation still requires Admin/Super Admin approval. Customers remain unable to cancel another customer's booking. Cancellation never transfers money automatically.

## Customer refund request

On a cancelled booking with money paid that has not all been refunded, put **Request refund** next to **Print confirmation / receipt**. Show the calculated policy entitlement (or that administrator review is required), ask for a reason, and let the customer submit an audited request. If a definitive policy allows no remaining refund, disable the action and explain why.

Allow only one open request per booking; repeated clicks/retries cannot create duplicates. Show its status and decision reason in booking details. Staff can view/assist, but only Admin/Super Admin may approve or decline. Include pending refund requests in the existing Reservations assistance filter so they can be found without a separate notification service.

Approval determines the allowed amount within the paid/unrefunded and applicable policy limits, and does not mean money has been returned. An authorized operator returns money through the existing cash/Xendit process, then records the confirmed refund. A request is marked fulfilled only when its approved amount is covered by confirmed refunds; a declined request retains its reason/history. Do not allow a new request to bypass an exhausted policy cap.

Reuse the existing manual Xendit refund verification; no automatic provider refund creation or manual-wallet-transfer recording is included. These would need separate payment workflow changes.

## Validation and release

Test owner/role checks, paid and unpaid direct cancellation, cancellation after start versus completed history, existing cancellation-request resolution, pending/late payments, occupancy/ticket release, unchanged refund-policy precedence, request duplication, review decisions, fulfillment and audit history. Use isolated SQL/API/UI fixtures; do not cancel real bookings or issue real refunds in verification. Deploy on codex/bug-tracker-fixes and update the three requested tracker rows after their respective checks.
