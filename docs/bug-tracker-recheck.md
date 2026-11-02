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
