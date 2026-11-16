# Customer Account Deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Implement bug 44 safely, alongside validation and deployment of bugs 15, 48, and 49.

**Architecture:** Express verifies the current customer's password using a fresh isolated Auth client, then calls the server-only Auth delete API. A database Auth deletion trigger checks obligations and anonymizes the historical profile atomically. The browser displays a confirmation dialog, submits only the password, and clears its session after success.

**Tech Stack:** Existing Express 5, vanilla JavaScript, Supabase Auth/Postgres, Node tests/JSDOM; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-16-customer-account-deletion-design.md` (approved).

## Global Constraints

- Only customers can delete their own accounts; no client-supplied target ID.
- Retain anonymized reservation/payment history. Resolve active bookings and pending refunds first.
- Do not delete real production accounts or initiate payments during validation.
- Use `codex/bug-tracker-fixes`, preserve deployed credentials, deploy the exact pushed commit.

## Review Focus

- Auth failures and identity mismatch must never reach privileged deletion.
- Concurrent bookings/settlement must share the existing database lock with deletion.
- Old JWTs must lose private data access after profile anonymization.
- Failed Auth deletion must roll back profile changes and preserve customer access.
- UI cancellation, failed passwords, and retries must preserve user/session state.

### Task 1: Database deletion safeguards

Files: new CLI-generated migration and `tests/integration/customer-account-deletion.sql`; disposable local SQL harness as needed.
Interface: Auth `BEFORE DELETE` trigger; no public deletion RPC. `private.check_customer_deletion(uuid)` may be exposed through a service-only preflight wrapper to provide actionable errors before Auth wraps trigger exceptions.

- [x] Write isolated SQL assertions for active obligations, history retention, rollback, operational-role denial, and stale-JWT RLS denial; verify failure before migration.
- [x] Keep profile UUIDs for historical FKs while removing their direct Auth FK. Add the guarded Auth deletion trigger, inactive/anonymized profile state, and non-personal history scrubbing. Keep new functions private/service-only.
- [x] Respect advisory lock 7281941; recheck active role after acquiring locks in mutation functions where necessary.
- [x] Run isolated SQL assertions and review migration against live schema without mutating production users.

### Task 2: Secure endpoint

Files: `src/features/auth/routes.js`, new `src/features/auth/delete-account.js`, `src/lib/supabase.js`, `src/app.js`, `tests/account-deletion.test.js`.
Interface: `DELETE /api/me`, strict `{password:string}` body, returns `{data:{deleted:true}}`; customer-only, authenticated, rate limited.

- [x] Write failing route/service tests for anonymous/operational denial, invalid body, wrong password, identity mismatch, unavailable server client, obligations, Auth failure, and successful deletion.
- [x] Implement isolated password verification (never mutate the shared anonymous client), service-only preflight, global sign-out of verified session, and Auth hard deletion. Do not log passwords or return SDK sessions.
- [x] Run tests, verify error messages contain no credentials, ensure failure preserves account state.

### Task 3: Customer UI

Files: `public/js/views/account.js`, new `public/js/account-deletion.js` if useful, `tests/account-deletion-ui.test.js`.
Interface: customer-only button, current-password confirmation form, DELETE /me request, local session cleanup and Sign in destination on success.

- [x] Write UI tests for role visibility, warning, cancel, invalid password, backend failure, and success.
- [x] Implement with existing modal, form, loaders, password toggle and notification helpers; disable double submits, keep password out of URLs/storage.
- [x] Validate UI in browser fixtures and run tests.

### Task 4: Release

- [x] Review all changes independently and run complete tests plus build.
- [ ] Apply reviewed migration, align local migration version with hosted history, commit and push exact branch.
- [ ] Deploy exact commit to existing production Vercel project; check READY state, public endpoints, security headers and shipped source.
- [ ] Update only targeted tracker statuses/notes with actual evidence; bug 15 remains explicitly not reproduced if still passing.

## Verification record

- 2026-11-16: 280/280 Node tests passed; Vercel vendor build passed.
- Disposable PostgreSQL assertions observed RED then GREEN for deletion eligibility, history preservation, rollback, stale JWT access and immutable deleted profiles. The fixture omits the unrelated unsupported occupancy GiST constraint. No multi-session concurrency execution was performed; shared-lock and row-trigger interleavings were reviewed.
- Browser fixture: cancellation and incorrect password preserve the account; confirmed mock deletion clears the session and opens Sign in. Staff/Admin/Super Admin Home to My account uses the existing `page-enter` animation. Bug 15 was not reproduced; regression tests cover each role and both operational requests. Xendit label and reservation filter alignment were verified.
- Ruling: rely on Auth's transactional session cascade and inactive-profile RLS when hard deleting, rather than globally signing out before deletion. This preserves legitimate sessions when a deletion transaction fails. The temporary password-verification session is signed out locally in every verified outcome. Live schema inspection confirmed `auth.sessions.user_id` cascades on Auth user deletion.
- Review found and fixed a profile-update race by rejecting every update to an already-deleted profile; sequential regression observed RED then GREEN. Final independent review has no remaining verified blockers.
- Hosted migration applied as `20261116130430_customer_account_deletion`; local filename aligned. Read-only production checks confirmed active triggers, service-only preflight and unchanged customer profiles. Existing Supabase advisor notices remain unchanged.
