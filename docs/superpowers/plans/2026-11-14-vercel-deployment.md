# Vercel Deployment Implementation Plan

> Execute inline with superpowers:executing-plans; validate and request one scoped review before deployment.

**Goal:** Deploy the current restaurant system to the connected Restaurant Reservation Vercel team with working Supabase integration and deployment security protections.

**Architecture:** Keep Express, Supabase and the existing client. Export a serverless entrypoint, stage vendor assets for Vercel's CDN and apply security headers at both CDN and API layers. Keep credentials server-only and online checkout disabled.

**Spec:** The user's deployment request and existing application behavior. No new database, account changes, payments activation or paid service upgrades.

## Tasks

- [x] Add failing tests for strict production configuration, private API cache headers, proxy IP handling, and Vercel asset/header configuration. Implement minimal fixes and a compatible upload size limit.
- [x] Create the Vercel project, configure the existing Supabase credentials securely, and configure exact hosted Auth redirects while preserving existing provider settings. Review dependency and database advisories.
- [x] Run the full suite and scoped review. Commit/push the deployment changes on the current branch (new-branch creation was declined), deploy the exact commit and verify live pages, API protection, assets, headers and database reads.

## Constraints and review focus

- Never print, commit or expose server secrets; deployment source must exclude local credentials and QA artifacts.
- Preserve roles, RLS, validated writes and the disabled payment configuration.
- Verify static CDN responses carry the security policy, authenticated responses are not cached, and forwarded IPs cannot bypass the expected proxy boundary.
- Check live production origin and Auth callbacks; preserve intentional no-policy RLS tables used by trusted RPC/server paths.
- No merges, database migrations or provider payments are needed for this deployment.

## Verification before release

- 225/225 tests pass, including RED-to-GREEN security regressions and the serverless entrypoint.
- Pinned vendor assets stage successfully; production dependency audit reports zero advisories.
- Fresh scoped review found no blocking code issues. Live headers, database reads and exact Auth callbacks remain deployment verification gates.
- Vercel project: restaurant-reservation-system, team Restaurant Reservation. Production URL: https://restaurant-reservation-system-chi-six.vercel.app.
- Server credentials are stored only in Vercel's Production environment. Online payment keys remain unset.

## Production result

- Runtime commit `2d9cb569fb440e4fe538123a46eccfc25f19b90d`; deployment `dpl_6BPNNkKr5fLkH2HD1DjBBXfBSN6W` is READY in Singapore.
- Live HTTP checks passed: CDN/vendor assets and headers, real database content/catalog reads, private API caching, unauthenticated protected-route denials, invalid JWT rejection, cross-origin write rejection and unavailable source/environment-file paths.
- Live browser verified Home, database-backed Packages and Sign In without console warnings/errors. Google sign-in is not configured; the UI correctly directs users to email/password.
- The user saved exact Supabase production Site URL/callback settings. Invalid verification/recovery tokens are rejected and safely redirect to the correct hosted flow; untrusted callback origins fall back to the production Site URL. No email was sent or account changed by these checks.
- There are no previously uploaded website-content images exceeding the function payload ceiling (bucket is empty). Original larger static assets are served successfully by the CDN.
- Supabase organization is on the Free plan. Its leaked-password-protection warning remains because that feature requires Pro or above. No plan upgrade was purchased. No-policy RLS information notices are intentional for server/RPC-only data paths.
- Valid email delivery, successful authenticated user workflows and payment-provider interoperability were not exercised on production; online checkout stays disabled.
