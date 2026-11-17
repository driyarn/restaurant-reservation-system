# Invitation email delivery

Staff and Admin invitations use Supabase Auth email delivery. The Super Admin does not choose a password or receive a manual setup link. An invitation keeps its intended role but stays inactive until Supabase accepts the setup email and provisioning completes. Retry the same email and role after correcting the delivery issue; an incomplete invitation can also have its display name corrected.

## Resend SMTP setup

Resend requires a domain you own, verified through its DNS records, before sending to arbitrary recipients. The connected account had no domains on 2026-11-17. Creating a Resend account alone does not enable production delivery. The user chose to keep invitations email-only.

Once a domain is verified, configure custom SMTP in Supabase Authentication → Email → SMTP Settings:

| Field | Value |
| --- | --- |
| SMTP host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | Resend API key, entered directly into Supabase |
| Sender email | Address on the verified Resend domain |
| Sender name | `Krusty Krab` |

Do not commit credentials or put them in chat. Preserve the existing hosted Auth redirect URLs. After saving SMTP settings, retry an invitation to an address you control and verify delivery, password setup, and the intended role. SMTP sending limits still apply.

References: [Resend Supabase SMTP setup](https://resend.com/docs/send-with-supabase-smtp), [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

## Bug 57 validation

330 Node tests passed, plus disposable PostgreSQL provisioning and repair-scope assertions, and browser fixtures for invalid names, email failure, and retry. Migration `20261117090519_pending_operations_invitations` repaired four verified incomplete Customer profiles into their intended inactive Staff/Admin roles; completed invitations and unrelated accounts were preserved. No real setup email was sent during validation. Actual email delivery remains pending a verified Resend domain and SMTP configuration.
