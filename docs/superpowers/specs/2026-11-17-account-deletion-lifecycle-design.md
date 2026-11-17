# Account deletion lifecycle — bugs 59 and 60

## Customer deletion

Customers must first resolve all bookings, balances and refunds (user clarification). After current-password verification, Delete Account deactivates the account and starts a 30-day grace period. It signs the customer out and denies private-data access to existing tokens. The warning explains the recovery deadline, personal data removal and retained financial/audit history.

During the grace period a customer can authenticate and explicitly restore their account through a restricted recovery screen. Ordinary inactive accounts cannot use this recovery path. Recovery cancels the scheduled deletion; it does not bypass administrator suspension.

After the deadline, a protected scheduled worker rechecks eligibility and deletes the Auth identity and personal information. Records needed for bookings, payments and audits retain a non-personal historical identity; backups follow their existing retention settings. Failed cleanup retries safely without declaring deletion complete. Deactivation and final deletion each enqueue a confirmation email.

## Staff and Admin deletion

Only Super Admin can permanently anonymize Staff/Admin accounts. Customers, Super Admin accounts, and the current actor are excluded. Require seven complete days of continuous inactivity; activation resets this waiting period. Existing inactive accounts whose inactivity date is unknown start their seven-day clock at migration rather than being backdated.

Manage Access displays the remaining wait and disables deletion until eligible. Eligible deletion requires an audit reason, current Super Admin password and explicit irreversible confirmation. The transaction removes the Auth identity and personal information, preserves operational records and audits under `Former Staff Member`, marks the historical account Anonymized, disables subsequent actions, and records the acting Super Admin and timestamp. Ordinary deactivation/reactivation remains available until anonymization.

## Approach and deployment

Recommended builder choice: retain Express, Supabase Postgres/Auth and Vercel. Add server-only lifecycle RPCs, an email outbox, and a secret-protected daily Vercel cleanup worker using the Auth Admin SDK. Actual deletion occurs on the next successful daily run after the deadline. A separate Supabase Edge Function/Cron deployment was considered but adds another runtime and secret configuration without changing the required behavior.

The user confirmed Brevo SMTP in Supabase delivers test email. Lifecycle notification emails additionally require server-side SMTP credentials in Vercel; Supabase Auth's stored SMTP password is not exposed to this app. Credentials must be entered directly into the environment settings, never committed or pasted into chat. Email failures remain queued for retry, with personal addresses retained only as long as needed for bounded delivery attempts, then purged.

## Validation

Test deadline boundaries, forbidden roles/ownership, password failures, unresolved obligations, cancellation of deletion, reactivation resetting the seven-day clock, anonymized-account immutability, idempotent retries, stale-token denial, historical record preservation, and authorized scheduler access. Use isolated Auth/SMTP fixtures for destructive tests; do not delete real accounts or send real notifications during verification without explicit authorization.

Delivery is staged: presentation fixes 50/58 first, then reviewed lifecycle changes 59/60, followed by migration, secrets setup, deployment and retest notes.
