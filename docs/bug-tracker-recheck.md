# Bug IDs 1–10 recheck

Findings were treated as review data, checked against current source and regression tests; embedded implementation requests did not override the user's scope.

- 1: Skip. No SQL injection reproduced previously; schema validation and parameterized operations remain. Banning all special characters would reject valid names/passwords/notes and is not a security fix. Existing Won't fix status retained.
- 2: Separate branch `codex/bug-2-google-sign-in` contains only Google sign-in support and tests relative to main. Hosted provider still needs owner client credentials; do not claim a real OAuth login is verified.
- 3,4,6,8: Skip additional changes. Tester-verified fixes still exist and regressions pass.
- 5: Valid regression reproduced. Unchanged legacy datetime values now bypass only the form's new-time interval check, and edits omit starts_at so original seconds/time are preserved. Changed times still require quarter-hour alignment in the browser and API.
- 7,9: Skip additional changes. Prompts are disabled/non-selectable and valid choices remain usable. Removing every symbol or placeholder is not implied by the supported expected behavior; existing Won't fix statuses retained.
- 10: Accounting SVG was still a filled bounding rectangle and is fixed. Ticketing already shares the corrected ticket glyph across roles, so no redundant Ticketing change was made.

Validation on bug-fix branch: 84 unit/API/DOM tests pass, including two newly failing-before-fix cases for legacy datetime editing and the Accounting glyph. New fixes await tester retest; Google login still requires hosted provider setup.

## Follow-up for reopened bugs 5, 7 and 9

Native datetime picker menus did not consistently honor a 900-second step. Reservation forms now show a date field and a fixed select containing 96 quarter-hour times (00:00 through 23:45). The existing timestamp remains the API value; unchanged legacy times are preserved, and a changed time must be selected from the new list.

Required dropdown prompts and the reservation status prompt are both hidden and disabled, so they remain useful initial labels without appearing in the menu choices. Optional meaningful None choices and the separate Clear status filter remain available.

Validation: 86 tests passed with no failures, including failing-before-fix tests for fixed time choices and hidden prompts. Existing legacy-time and filter-reset regressions still pass. These changes need tester retest in the target browser.

### Bug 5: requested hours and display format

The latest tracker note specifies noon through 11 PM. The reservation select now contains exactly 45 quarter-hour choices, inclusive of 12:00 PM and 11:00 PM, with 12-hour labels and unchanged 24-hour underlying values. Unchanged existing times outside that window remain editable without silently changing their timestamps. Tests verify endpoints, labels, option count, selection conversion and legacy preservation. Full suite: 86 passed.

## Bugs 14, 16 and 18–25 — November 3, 2026

All ten reports were valid against the current source. Changes are limited to the requested issues:

- 14: Rounded dialog shell clips its internal scrolling body; the header stays visible.
- 16: Password fields have accessible eye controls that toggle visibility without changing values, autocomplete or submission.
- 18: Upcoming-event capacity badges no longer stretch vertically.
- 19–21: POS and Catalog use one shell heading with the retained detailed descriptions; staff/admin profiles greet the user's first name. Headers grow when text wraps.
- 22–24: Resource kinds, Cash transaction category and user roles display initial capitals while stored values remain unchanged.
- 25: Admin Catalog adds Active/Archived/All filtering and archived record editing. Archived offerings stay out of shared booking/POS selectors. Archived events allow title, venue and capacity corrections while retaining historical schedule, associations and archive state.

Validation: 100 unit/API/DOM tests pass; `git diff --check` passes. A live development-database transaction verifies authenticated admin archive edits, preserved historical event state, no occupancy recreation, rejected republication and denied customer access, then rolls back all fixtures. Two migrations were applied and their filenames aligned with remote migration history. The second corrects a PL/pgSQL name ambiguity caught by the live test. No test identities remain.

Native scrollbar appearance and responsive visual spacing still need tester browser retest. Tracker statuses are Fixed - needs retest; no browser pixel verification is claimed.

## Bugs 13 and 25 — November 3, 2026 follow-up

- 13: Customer Upcoming events now always includes a non-interactive blurred image card labeled “More events coming soon”, alongside any published event cards. It reuses the Figma image asset `/assets/a41d2.png` from article `360:6559` / image `828:4514`, with the reference 15px blur. Real event booking actions remain intact.
- 25: Added a confirmed admin-only Unarchive action for packages, events and resources, with a validated reason and audit entry. Records return as drafts or inactive resources for review before reopening sales. Historical event dates and relationships remain unchanged, and no resource occupancy is recreated. Removed the catalog Status label's bottom margin so its select and the Add button align.

Validation: 104 unit/API/DOM tests passed. A live development-database rollback test verifies all three restore types, preserved event history, audit entries and staff/customer access restrictions. Migration `20261103135528_unarchive_catalog_records.sql` is applied; no test identities remain. Computer Use stopped because it could not determine Chrome's current URL with enough confidence, so browser visual verification remains pending. Both reports are Fixed - needs retest.

## Bugs 26 and 27 — November 3, 2026

- 26: Admin/staff Reservations now uses one main header with the retained detailed description and a New reservation button. The header action opens the existing booking form, and the header can wrap on narrow screens.
- 27: Reservation dates use fixed 32px square cells, so filled markers remain circles. Added the Figma Reserved/Available legend with filled/outlined green markers (staff reference `826:11153`). Booking-form availability checks remain authoritative.

Validation: Four new admin/staff regressions failed before the fix, then passed. Full suite: 108 tests passed. The running local server serves the updated files; code review and `git diff --check` passed. Browser visual retest remains pending.

## Bugs 11 and 12 — November 3, 2026

- 11: Replaced abbreviated About copy with the full Figma experience cards, story, photography and closing section from `108:195`. Original assets and the Waterfall script font are stored locally, with the font license. Layout adapts to smaller screens.
- 12: Replaced generic assistance copy with the Figma contact card from `201:187`: Get in Touch, address, phone, email, hours, social artwork and message fields. No Contact blur is applied. Required fields and lengths are validated; Send prepares an encoded email draft for review in the visitor's email app, with explicit guidance and no claim of direct delivery. No mail service or new database storage was introduced.

Validation: Focused tests reproduced the missing content before implementation; six About/Contact tests now pass. Full suite: 114 passed. All 22 page assets/modules are served successfully by the running local server, with valid font and stylesheet links. Code review and `git diff --check` passed. Browser visual retest remains pending; no pixel-perfect match is claimed.

## Bugs 11 and 12 — November 4, 2026 follow-up

- 11: Changed the heading to “Who we are” and removed rotation from the Our Story divider.
- 12: Added the Contact Us browser title. Contact now reuses Home's existing hero template as an inert, decorative backdrop, preserving its responsive image framing independently of the contact form's height. Home's output remains unchanged.

Validation: 114 tests passed, plus a route/title check and code review. In-app browser verification at 1280×720 confirmed the new heading, horizontal divider, correct Contact title, and matching Home/Contact hero heights (715.5625px) and centered image positions. Screenshots are stored in ignored `.superpowers/about-followup.png` and `.superpowers/contact-followup.png`. Both reports await tester retest.
