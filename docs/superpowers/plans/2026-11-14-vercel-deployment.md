# Vercel Deployment Implementation Plan

> Execute inline with superpowers:executing-plans; validate and request one scoped review before deployment.

**Goal:** Deploy the current restaurant system to the connected Restaurant Reservation Vercel team with working Supabase integration and deployment security protections.

**Architecture:** Keep Express, Supabase and the existing client. Export a serverless entrypoint, stage vendor assets for Vercel's CDN and apply security headers at both CDN and API layers. Keep credentials server-only and online checkout disabled.

**Spec:** The user's deployment request and existing application behavior. No new database, account changes, payments activation or paid service upgrades.

## Tasks

- [x] Add failing tests for strict production configuration, private API cache headers, proxy IP handling, and Vercel asset/header configuration. Implement minimal fixes and a compatible upload size limit.
- [ ] Create the Vercel project, configure the existing Supabase credentials securely, and configure exact hosted Auth redirects while preserving existing provider settings. Review dependency and database advisories.
- [ ] Run the full suite and scoped review. Commit/push the deployment changes on the current branch (new-branch creation was declined), deploy the exact commit and verify live pages, API protection, assets, headers and database reads.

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
