# Account deletion lifecycle implementation plan

> Use superpowers:subagent-driven-development for the independent database, customer and staff tasks, then review their integration before release.

Spec: `docs/superpowers/specs/2026-11-17-account-deletion-lifecycle-design.md` (approved). Existing Express/Supabase/Vercel stack; password confirmation satisfies password-or-OTP. No real email/account deletion during tests.

## Interfaces and tasks

### 1. Database lifecycle and outbox

- [ ] Generate a migration with the Supabase CLI. Add customer deletion-request/deadline fields and continuously tracked inactivity timestamps; existing inactive operations accounts begin their clock at migration time. Final anonymization uses existing `deleted_at`, immutable historical records and neutral labels.
- [ ] Service-only RPCs: `request_customer_deletion(p_user_id uuid)` returns `{deactivated:true,delete_after:timestamp}` after obligation checks; `restore_customer_account(p_user_id uuid)` returns profile only for pending deletion before deadline; `request_operations_deletion(p_actor_id uuid,p_user_id uuid,p_reason text)` validates actor/target, seven days inactivity and records authorized pending purge.
- [ ] Service-only worker RPCs: `claim_account_deletions(p_limit integer)` returns rows with `id,role,claim_id`; `finish_account_deletion(p_user_id uuid,p_claim_id uuid,p_success boolean)` records/retries cleanup. Auth deletion trigger must recheck customer deadlines/obligations or authorized staff purge, anonymize PII atomically and preserve records; never disable triggers or globally loosen guards. Customer recovery cancels claims.
- [ ] Outbox RPCs: `claim_lifecycle_emails(p_limit integer)` returns `id,claim_id,recipient,kind,created_at,delete_after`; `finish_lifecycle_email(p_id uuid,p_claim_id uuid,p_success boolean)` retries with bounded lifetime and removes addresses after delivery/expiration. The Auth deletion transaction enqueues final confirmation before removing identity. Customer deactivation enqueues first confirmation. No notification email for staff deletion required.
- [ ] SQL RED→GREEN fixtures cover permissions, deadline boundaries, ownership, stale JWTs, history preservation, reset of inactivity, jobs/claims/idempotency and email retention. RPC names/interfaces must be coordinated before changes.

### 2. Customer endpoint and UI

- [ ] Change `DELETE /api/me` to verify current password then request deactivation, revoke sessions and return deadline. No immediate hard delete.
- [ ] Add public `POST /api/account/restore` with strict `{email,password}`, isolated Auth verification, rate limiting and service-only restore RPC; never restore ordinary suspended/operations accounts. Return only success, not credentials.
- [ ] Customer warning/confirmation describes obligation gate, 30-day grace, retained history and recovery. Add a recovery entry in Sign in (focused module imported/bound by app), preserve ordinary auth flows. Sign out after deactivation/restoration; restored customer signs in normally.
- [ ] Tests: failures preserve state, requests idempotent, no target spoofing, public recovery scope, deadline and inactive-account denial.

### 3. Staff/Admin endpoint and UI

- [ ] `DELETE /api/users/:id` Super Admin-only; strict `{password,reason}`, verifies current actor password using isolated client; calls request RPC then Auth Admin hard delete. Auth trigger preserves history and labels `Former Staff Member`. Failure must remain retryable.
- [ ] Manage Access section is absent for unsupported/self targets and disabled while active or inactive <7 days. Show remaining wait, require password/reason/explicit confirmation when eligible. Anonymized status replaces actions; GET /users must not expose credentials.
- [ ] Tests: role/ownership/last-Super-Admin denial, waiting period, reactivation, stale controls, safe errors, anonymized action lockout and retained history.

### 4. Scheduler and delivery (root)

- [ ] Add secret-authenticated daily `GET /api/cron/account-lifecycle`; validate scheduler secret in constant time. Use service claims, Auth SDK deletion and finish RPCs with bounded batches; retry failures without claiming completion.
- [ ] Add pinned SMTP library, server-only `SMTP_HOST,SMTP_PORT,SMTP_USER,SMTP_PASSWORD,SMTP_FROM,SMTP_FROM_NAME` configuration and `CRON_SECRET`; no secrets in browser config/logs. Send only approved lifecycle templates; delivery failure queues/retries independently of deletion.
- [ ] Configure Vercel cron daily. User enters SMTP/cron secrets directly in environment settings; preserve Supabase Auth SMTP and existing credentials. Missing config fails closed, with explicit operational response.

### 5. Verification and staged release

- [ ] Deploy reviewed presentation fixes 50/58 first. Then finish/review lifecycle tasks, run complete Node/SQL/browser checks, apply migration, align hosted version, commit/push exact requested branch and deploy.
- [ ] Verify scheduler authorization, database guards, unchanged payment settings and shipped assets without live destruction. Tracker notes distinguish deployed code, remaining secrets configuration and external/manual delivery verification.
