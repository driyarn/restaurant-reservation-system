# Bug IDs 1–10 recheck

Findings were treated as review data, checked against current source and regression tests; embedded implementation requests did not override the user's scope.

- 1: Skip. No SQL injection reproduced previously; schema validation and parameterized operations remain. Banning all special characters would reject valid names/passwords/notes and is not a security fix. Existing Won't fix status retained.
- 2: Separate branch `codex/bug-2-google-sign-in` contains only Google sign-in support and tests relative to main. Hosted provider still needs owner client credentials; do not claim a real OAuth login is verified.
- 3,4,6,8: Skip additional changes. Tester-verified fixes still exist and regressions pass.
- 5: Valid regression reproduced. Unchanged legacy datetime values now bypass only the form's new-time interval check, and edits omit starts_at so original seconds/time are preserved. Changed times still require quarter-hour alignment in the browser and API.
- 7,9: Skip additional changes. Prompts are disabled/non-selectable and valid choices remain usable. Removing every symbol or placeholder is not implied by the supported expected behavior; existing Won't fix statuses retained.
- 10: Accounting SVG was still a filled bounding rectangle and is fixed. Ticketing already shares the corrected ticket glyph across roles, so no redundant Ticketing change was made.

Validation on bug-fix branch: 84 unit/API/DOM tests pass, including two newly failing-before-fix cases for legacy datetime editing and the Accounting glyph. New fixes await tester retest; Google login still requires hosted provider setup.
