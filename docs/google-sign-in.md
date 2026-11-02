# Google sign-in setup

The frontend checks the project's public `/auth/v1/settings` endpoint using the configured publishable key. “Continue with Google” becomes available only when `external.google` is `true`. Missing configuration or failed discovery leaves email/password sign-in available. No fake account or session is created.

The hosted project currently reports `external.google: false`. Production Google login remains blocked on owner configuration; the frontend change does not enable the hosted provider.

## Owner configuration

1. In Google Cloud / Google Auth Platform, configure the consent screen and create an OAuth client of type **Web application**. Add the application's actual origins as authorized JavaScript origins.
2. Add this exact authorized redirect URI:

   `https://fcjjpywssysclmntbdqh.supabase.co/auth/v1/callback`

3. The owner must obtain the **Google OAuth client ID and client secret**, then enter them in this project's Supabase Authentication → Sign In / Providers → Google settings and enable Google. Keep the client secret in provider configuration; do not add it to browser code, source control, screenshots, or chat.
4. In Supabase Authentication → URL Configuration, set the production Site URL and allow each intended application root redirect URL, including the local development origin when used. The app requests `location.origin + '/'` after OAuth.
5. Reload sign-in, confirm Google is enabled, and complete a real Google login. Verify return to the app, an authenticated account, and reservations access. While Google consent is in testing mode, use an allowed test user.

References: [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).

Local regression coverage: `node --test tests/tracker-oauth.test.js`. It covers provider availability, missing configuration, request failures, the OAuth request, safe errors, and navigation during pending requests. A live Google round trip requires the owner's credentials and consent.
