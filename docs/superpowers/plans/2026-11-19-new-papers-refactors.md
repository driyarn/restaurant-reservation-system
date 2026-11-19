# New papers refactoring implementation plan

**Goal:** Supply verified, behavior-preserving SOLID refactors for the six new academic papers.

**Authorization:** The user approved minimal tested refactors on a new branch. Preserve all existing business rules, HTTP responses, permissions, RLS scope, financial calculations, and user-facing wording. Do not deploy or modify production data.

**Source baseline:** be450c4195cbc39fd4cc8406d87f7559f776596a.

**Architecture:** Retain the application's functional module and dependency-injection conventions. Extract cohesive presentation concerns, introduce a narrow export serializer contract, and separate booking-read policy from its authenticated storage adapter. Keep existing entry points compatible.

## Tasks

1. Establish baseline checks and inspect actual before code.
2. SRP: Extract booking-kind filter and Manila calendar concerns from the package-pricing presentation module. Preserve exports through a compatibility facade. Add focused behavior checks before extraction.
3. OCP: Replace export-format selection in the accounting route with an injected serializer registry. Default CSV/XLSX behavior, headers, and payload remain unchanged. Prove an additional serializer can be supplied without changing the route algorithm, and unknown formats remain rejected.
4. DIP: Separate booking lookup policy and totals from a token-scoped database reader contract. Wire the existing route through the reader; preserve selection, missing-row errors, RLS scope, and existing consumers. Test the high-level policy with a controlled reader and retain API regression tests.
5. Run focused checks, full existing test suite, and Vercel build. Review the diff for scope and security regressions.
6. Commit only the approved refactors, their tests, and this plan on codex/new-papers-refactors. Push the branch so the papers can link to actual code. Do not merge or deploy.
7. Write the papers from the implemented source and verified before revision. Distinguish actual implementation from permitted explanatory pseudocode; cite exact repository revisions. Render each paper separately, review all pages, and upload to New Papers.
