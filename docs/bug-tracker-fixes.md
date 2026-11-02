# Bug tracker fixes — 2026-11-02

Source: Restaurant System Bug Tracker, Bug tracker rows9–17.

| Bug | Result |
| --- | --- |
| 1 | No injection reproduced. Malformed UUID identifiers fail schema validation. A rollback-only authenticated database regression stores SQL-looking profile text literally without modifying tables or roles. Symbols remain legitimate text. |
| 2 | Google OAuth button, provider discovery and redirect handling implemented with8 regression cases. Hosted provider is disabled; owner Google client credentials and Supabase configuration are still required. See google-sign-in.md. |
| 3 | Guest min/max follows resource capacity, package bounds and remaining event places; edits account for the booking's existing places. Database constraints remain authoritative. |
| 4 | Auth callback parameters are consumed even if session restoration fails. Old error notices clear on navigation, retry, submit and refresh; a genuinely recurring error can still appear. |
| 5 | Reservation datetime inputs use900-second steps with quarter-hour-aligned minimums. Client and Express validation reject off-interval times; correcting a value clears custom invalidity. |
| 6 | Scheduled event field label clarified. The two development seed event titles were corrected in source and in the connected database. User-created event titles are preserved. |
| 7 | Required dropdown prompts are disabled; optional None choices remain valid selections. |
| 8 | The ticket SVG was a filled bounding rectangle; replaced with a16×16 ticket outline. |
| 9 | Status dropdown prompt is disabled. A separate Clear status filter button restores all records. |

Verification:82 unit/API/DOM tests passed, zero failures. SQL injection regression passed and rolled back. Hosted event title readback confirmed Season Tasting and Chef's Table. Google Auth settings readback confirmed external.google=false; no real OAuth round trip was claimed. Bug3–9 remain pending tester retest rather than asserting manual browser verification.
