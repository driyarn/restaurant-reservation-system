# System-wide 10-record pagination design

## Goal

Show at most 10 records in each full record list/table at a time, with accessible pagination that does not reload the application. Every record remains reachable. Search, filters, sorting, and CRUD actions continue to apply to the full matching result set.

## Recommended approach

Use server-side pagination for record-heavy collections, with the existing Audit Logs controls as the interaction and styling reference. Keep the existing `api()` behavior for legacy callers and introduce a paged API helper that returns both `data` and `meta`. Paged views send explicit `limit=10` and `offset` values and render only the current page.

## Views in scope

- Reservations: Staff, Admin, and Super Admin Reserved List; Customer My Reservations.
- Ticketing: operational Guest Admission and customer My Tickets.
- User Management directory.
- Catalog: Packages, Events, and Resources tables.
- Accounting: All Transactions, reconciliation review rows, and Event Expenses.
- Announcements and Boosting management lists.
- Audit Logs / General Logs, retaining the current 25-record page size.
- Any other full record table/list found during implementation that loads an unbounded record collection.

Small dashboard summaries, charts/stat cards, and intentionally abbreviated “Recent” sections are not full record lists; they remain summaries and retain their existing limits. Reservation calendars and booking-form option lists remain functional reference/availability data, rather than paged historical lists.

## API and filtering behavior

- Reuse existing `limit`/`offset` and exact count support where it already exists (bookings, tickets, users, catalog, expenses, audit).
- Add query filters/search at the server for paged list views where filtering currently runs only in the browser. The server applies filters before calculating totals and selecting the page, so matching records beyond the current page remain discoverable.
- For collections currently assembled in the Accounting report or promotion settings, add focused paginated read endpoints that preserve the existing report totals, exports, CRUD, and authorization rules.
- Use stable ordering with a unique tie-breaker to avoid duplicates or skipped rows while navigating pages.
- Return `{data, meta: {total, limit, offset}}`; do not silently fetch additional pages in paged views.
- Keep exports and calculations based on the complete filtered dataset; pagination only limits on-screen rows.

## UI behavior

- Add reusable previous/next pagination controls below each applicable full list, with “X–Y of Z” and disabled boundary buttons, following Audit Logs.
- Keep current filters/search values when moving pages. Any search or filter change resets to the first page.
- Clamp the page to the last available page after deletions or other total reductions. After create/update/delete, refresh the current result set and total; if the current page becomes empty, move to the previous valid page.
- Preserve current list/table structure and styling; do not show pagination when there is only one page.
- Customer ticket status tabs and operational ticket search/event filters continue to work over the full matching dataset.

## Security and performance

- Preserve existing role checks, Row Level Security, and customer ownership constraints. Do not trust client-provided totals, filters, or offsets beyond existing validated paging rules.
- Database filtering and limits happen before rows are sent to the browser. Only the current 10 records are rendered.
- Summary/statistics must continue to use complete aggregates rather than just the current page.

## Failure handling

On request failure, keep the previous page visible, announce the error, and allow retry. Avoid stale responses overwriting a newer search/filter/page request. CRUD refreshes should not duplicate rows.

## Acceptance criteria

1. Each in-scope view other than Audit Logs / General Logs renders no more than 10 rows/cards at once and provides navigation for the full result set. Audit Logs / General Logs retain 25 records per page.
2. Search, status/role/kind/event filters and date filters apply before paging and reset to page one.
3. Page navigation does not reload the document or duplicate/skip records under stable data.
4. Creating, editing, archiving, voiding, and deleting records refreshes totals and keeps pagination valid.
5. Exports, accounting metrics, role boundaries, and customer data isolation retain their current behavior.
6. Automated tests cover paging metadata, filters across page boundaries, page clamping after deletion, and relevant authorization.

## Risks / decisions

- Accounting currently builds its transactions from a complete report. A dedicated paginated transaction query must stay consistent with its report filters and full-dataset export.
- Some filters (such as assistance-only bookings) span related records; implementation must verify the existing database relationships and query support instead of approximating matches from only the current page.
- Promotion counts and status filters must be computed for the full result set, not only the visible page.
