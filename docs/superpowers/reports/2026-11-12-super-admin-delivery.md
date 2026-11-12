# Super Admin delivery — 2026-11-12

Delivered on `codex/super-admin` using the approved staged design and subagent-driven implementation. All eight tasks passed task review, followed by a whole-branch review and one final fix/re-review. The final re-review accepted all seven findings with no residual finding.

## Delivered behavior

- Super Admin inherits operational/accounting access and owns Catalog, Staff/Admin provisioning and access management, and System Settings. Admin retains a read-only user directory and operational catalog data. Customer signup and account roles remain protected.
- Admin Audit Logs show Staff changes. Super Admin General Logs show Staff and Admin changes. Audits retain the actor's role at the time of the action; exports use the same scope.
- Website text/image drafts, preview, and publication; private, decoded image uploads; scheduled announcements and package/event boosts. Promotions do not alter prices.
- Season Tasting: ₱10,000/30 included guests. Chef's Table: ₱20,000/12. Private Celebration: ₱30,000/40. Extras are ₱1,000 each and require room capacity. Existing booking terms and independent event admission prices are preserved. Customer package dates must be after the current Manila date.
- Transactions replaces the visible Point of Sale label. Operational dashboards and reservation lists have persistent Table/Event/Package filters.
- Only new table reservations have a ₱500 fee and a 30-minute unpaid hold. Confirmation requires payment. Packages/events have no added reservation fee. Late payments retain a receipt and cannot confirm an overlapping booking.
- New online checkout uses Xendit; historical PayMongo receipts/refunds and existing-attempt recovery remain. Refund reconciliation records money already returned by the provider after server verification; it does not send refunds automatically.
- Staff cancellation requires an Admin/Super Admin decision. Requests preserve inventory/tickets until a decision or independent hold expiry. History stores request and decision reasons separately. Refund eligibility uses the approved request's submission time under the existing Manila policy.

The verified existing account `enriquezadrian1661@gmail.com` has the active Super Admin role. Its password was not changed or stored in Git. The separate Admin account remains active.

## Verification

| Check | Result |
| --- | --- |
| JavaScript/API/DOM suite | 194 passed, 0 failed |
| Isolated PostgreSQL SQL suites | All 15 passed |
| Payment migration drift checks | 32 missing/duplicate fragments rejected; 12 LF/CRLF installations passed |
| Chrome fixture checks | Audit, content, promotions, pricing, table payments, and cancellation passed, including desktop/mobile checks |
| Hosted development SQL | Pricing, table settlement, cancellation and actual authenticated history RLS passed in rollback transactions |
| Hosted API | Flat catalog, event admission, availability, cancellation-history embedding and disabled checkout passed |
| Hosted private image storage | Service upload/download passed; anonymous/draft exposure denied; temporary image removed |

The hosted pricing rollback check compares kind-scoped counts with the current existing-data count. Its isolated counterpart expects only its own fixtures. The initial hosted run exposed this fixture assumption, not a pricing failure; production code was unchanged.

The browser harnesses use controlled API fixtures. Two reruns initially inherited Customer from persistent Chrome test profiles; explicit initial Staff selection plus a full reload made the harnesses repeatable. No product workaround was added.

## Applied development migrations

| Migration | Hosted version |
| --- | --- |
| super_admin_roles | 20261110183855 |
| user_provisioning | 20261110183859 |
| audit_actor_roles | 20261110183904 |
| website_content | 20261111042517 |
| promotional_content | 20261111042612 |
| flat_package_pricing | 20261112012355 |
| table_fees_xendit | 20261112012419 |
| staff_cancellation_approval | 20261112012431 |

After rollout and rollback-test cleanup, the project retained 23 bookings, 17 tickets, 5 payments and 0 refunds. The before/after hash of existing booking ID, total, saved unit rate and guests remained `879d24f4c6d3e0d474da4741094bd6fd`. One active Super Admin and one active Admin remain.

## Verification limits and configuration

- New online checkout remains disabled: `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, and a reachable HTTPS application/callback configuration are absent. Actual provider checkout, callback delivery and refund retrieval have not been verified. See [payment setup](../../payments.md).
- The optional real Auth HTTP workflow explicitly skips because disposable QA credentials are absent. Its skip is not counted as a passing test. Hosted SQL/RLS checks and controlled browser checks are separate evidence.
- No independent multi-connection load/stress certification or production deployment was performed. Database locking, exclusion constraints and idempotency were reviewed and exercised by transactional regressions.
- The existing Supabase Auth leaked-password-protection warning remains unchanged. [Supabase password protection configuration](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
- The four service-only tables intentionally have RLS without client policies and revoked client table access; the advisor's informational notices do not indicate a new public read grant.

## Rulings made during execution

1. Use the verified identity explicitly supplied by the user for bootstrap; do not elevate an inferred account. If a separate identity was intended, separate account provisioning would be required.
2. Preserve existing authorized Staff/Admin operational and historical Catalog reads while moving management, archive browsing and mutations to Super Admin. Removing those reads would require new operational projections and could break linked history/accounting.
3. Extend the existing provider-completed refund reconciliation workflow to Xendit without adding automatic refund sending. Automatic refunds would require a separate provider initiation workflow.
4. Cancellation requests do not extend independent unpaid holds. Suspending holds while requests are pending would require changing the expiry and capacity contract.

The requested feature branch is retained for review; this delivery does not merge it into another branch.
