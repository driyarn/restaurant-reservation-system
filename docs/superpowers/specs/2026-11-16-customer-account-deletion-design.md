# Customer account deletion (bug 44)

Customers can permanently delete their own account from My profile, after a warning and current-password confirmation. Staff, Admin, and Super Admin cannot use this action.

## Approach

The user chose to delete the sign-in identity and personal profile details while retaining anonymized reservation and payment history. Active bookings and unresolved refunds must be resolved first. Automatic cancellation was considered and rejected because deletion should not silently change reservations or initiate refunds.

## Behavior and safeguards

- The warning explains permanence, anonymized history retention, and the requirement to resolve active bookings and pending refunds first.
- The server verifies the current customer's password, rejects requests for other users or operational roles, and rate limits deletion attempts.
- Database checks prevent deletion while active bookings, outstanding balances, refunds awaiting review, or online payments awaiting settlement remain. Existing booking/payment locks are respected so deletion cannot race a new booking or settlement.
- Auth identity deletion and anonymizing the profile are coordinated in the database transaction. Historical foreign keys retain a non-personal, inactive customer record. Current-role checks deny stale tokens access after deletion.
- On success the browser clears its session and returns to Sign in. A failed deletion preserves the account and displays a recoverable error.

## Validation

Use isolated database fixtures and mocked Auth responses for destructive tests. Cover wrong passwords, role/ownership checks, unresolved obligations, rollback on failure, history preservation, stale-token access denial, confirmation/cancel flow, and successful sign-out. Production verification must not delete real customer accounts or create live charges.

Implementation stays in the existing Express, vanilla JavaScript, and Supabase stack. No new dependencies or automatic cancellation behavior are proposed.
