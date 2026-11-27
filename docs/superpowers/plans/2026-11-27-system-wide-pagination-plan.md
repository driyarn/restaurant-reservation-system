# System-wide 10-record pagination implementation plan

> **For Codex:** Execute this plan in order. Keep the approved design in `docs/superpowers/specs/2026-11-27-system-wide-pagination-design.md` authoritative. Do not change Audit Logs / General Logs from 25 rows per page.

**Goal:** Add server-first pagination to every full record-heavy table/list, with 10 records per page except Audit Logs / General Logs (25), while preserving authorization, search, filters, exports, and CRUD behavior.

**Architecture:** Retain `api()` legacy semantics for existing callers. Add a paginated API helper that preserves `{data, meta}`. Reuse validated server `limit`/`offset` support; add focused list routes/filters for any full collections currently loaded by the browser. Each paged UI owns its filters, page offset, response generation counter, and page-refresh/clamping behavior. Use stable database ordering with a unique tie-breaker.

**Stack:** Express, Supabase/Postgres, browser-native ES modules, existing `table()` and Audit Logs pagination patterns.

## Work 1 — Establish paged API and shared controls

1. Inspect `paging()` validation and current query helpers.
2. Add a `pagedApi(path, options)` helper that returns rows and metadata without auto-fetching additional pages. Preserve session refresh, error fields, loading behavior, and blob handling as applicable.
3. Add a reusable pagination renderer/control helper matching Audit Logs (“X–Y of Z”, Previous/Next, no controls for one page); leave Audit Logs’ existing 25-row logic unchanged.
4. Ensure the helper handles zero rows, zero totals, malformed metadata safely, offsets at boundaries, and stale requests at each view.

## Work 2 — Reservations and dashboards

1. Update Staff/Admin/Super Admin Reserved List and Customer My Reservations to request 10 rows from `/bookings` with exact totals.
2. Add server search/filter query parameters for booking ID, occasion/title, customer name where permitted, status, kind, and assistance-only matches. Verify related-table query support for cancellation, reconciliation, and refund requests before using it.
3. Keep booking kind filters, customer ownership, and role checks intact; apply all filtering before pagination.
4. Retain Recent Reservations as its deliberately abbreviated dashboard snippet; ensure it remains below 10.
5. Reset page to 0 when search or filters change. Re-fetch and clamp after create, edit, cancel, confirm, completion, or deletion-related refresh.

## Work 3 — Tickets and User Management

1. Update customer My Tickets and operational Guest Admission to fetch 10 records at a time.
2. Add server-side ticket search (guest/ticket code), event, and status filters as needed by existing role-specific views; keep customer ticket ownership enforced by existing RLS/auth policies.
3. Paginate User Management at 10; move name/email and role filtering to the server so matching users outside the first page are searchable. Preserve full-dataset statistics using an aggregate/count query rather than current-page rows.
4. Ensure check-in, user access changes, and other updates refresh the visible page and total without duplicates.

## Work 4 — Catalog and promotions

1. Paginate Packages, Events, and Resources management tables at 10. Keep archive status and tabs working, with status filters applied server-side.
2. Paginate Announcements and Boosting lists at 10; preserve status, archive, and title/message search filters and full-list counts.
3. Keep promotion target selection populated with all eligible published packages/events using a focused option endpoint or an explicit nonpaged options fetch (not the paginated table endpoint).
4. Preserve create/edit/archive operations and refresh totals/page after writes.

## Work 5 — Accounting and remaining full record lists

1. Keep report summary, charts, and exports based on the complete filtered dataset.
2. Add a paginated All Transactions read path using the same date/event/package filters and deterministic order as the report. Do not derive transaction page totals from only loaded report data.
3. Paginate reconciliation rows at 10 while preserving full reconciliation count and review links.
4. Paginate Event Expenses at 10; preserve existing edit/void operations and refresh/clamp after changes.
5. Search code for other full record collections and either paginate them at 10 or document why they are bounded reference/options data rather than full lists.

## Work 6 — Verification and review

1. Inspect all changed paths and ensure no unrelated/untracked files are included.
2. Validate server response shapes and paging parameters, then run the project’s appropriate build/static validation. Do not change behavior of nonpaged legacy callers.
3. Review search/filter/reset behavior, table row limits, page totals, empty states, CRUD page clamping, role checks, and export completeness.
4. Summarize changed files, validation performed, and any deployment/remote constraints.

## Implementation notes

- Any query changes must use the project’s parsing/validation utilities and preserve Supabase RLS.
- Server filters must be applied before `.range()` and exact counts must reflect the filtered dataset.
- Add unique tie-breakers (usually `.order('id')`) when sorting by non-unique columns.
- For concurrent filter/page requests, discard older responses using a monotonically increasing request version.
- If deletion empties the current page, fetch the previous page; otherwise stay on the current offset.
- Search inputs may debounce, but select/date filters should reset immediately.
- Never calculate lifetime stats from the current page.
- Exports remain independent from visible pagination and continue to include every matching row.
