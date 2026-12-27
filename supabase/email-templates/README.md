# NAAVA authentication email templates

These templates are designed to be pasted into Supabase Dashboard → **Authentication → Email Templates**. They are static source files and contain only Supabase template variables such as `{{ .Token }}` and `{{ .ConfirmationURL }}`; no real OTPs, tokens, or secrets are stored here.

## Template mapping

| Supabase template | Subject | Files |
| --- | --- | --- |
| Confirm signup | `Verify your NAAVA email address` | `verify-email.html`, `verify-email.txt` |
| Reset password | `Reset your NAAVA password` | `password-reset.html`, `password-reset.txt` |
| Password changed (security notification) | `Your NAAVA password has been changed` | `password-changed.html`, `password-changed.txt` |

The HTML uses the official full horizontal NAAVA logo from the public production asset URL:

`https://naava-eta.vercel.app/brand/naava-logo-email.png`

Deploy the Phase 8 assets before sending live email so that image URL resolves publicly.

## Required Supabase Dashboard configuration

1. **Authentication → Providers → Email**
   - Enable the Email provider.
   - Enable **Confirm email** so new accounts must verify with the emailed code.
   - Configure custom SMTP before production use.
2. **Authentication → Settings / Email**
   - Set **Email OTP length** to **6**.
   - Set **Email OTP expiration** to **600 seconds** (10 minutes) so it matches the copy in the signup verification email, password reset email, and in-app verification screen. Supabase's Email OTP expiration setting also governs password recovery link validity.
3. **Authentication → URL Configuration**
   - Set **Site URL** to `https://naava-eta.vercel.app`.
   - Add the production origin and any local development origin to **Redirect URLs**.
   - Keep server env `APP_ORIGIN` aligned with the origin used for password-reset redirects.
4. **Authentication → Email Templates**
   - **Confirm signup:** use subject `Verify your NAAVA email address`, paste `verify-email.html` into the HTML body (and `.txt` if a plain-text field is available). The body must include `{{ .Token }}`; do not put `{{ .ConfirmationURL }}` in this template if the signup experience should be OTP-only.
   - **Reset password:** use subject `Reset your NAAVA password`, paste `password-reset.html`. This keeps the existing secure Supabase reset-link flow used by `/api/auth/recover` and `/api/auth/callback`.
   - **Password changed:** use subject `Your NAAVA password has been changed`, paste `password-changed.html`. Enable Supabase's password-change security notification for this template to be sent after `/api/auth/password` updates a password.
5. **No welcome or invite templates are required by the current app flow.** Signup verification, password recovery, and password-changed notification are the account emails that correspond to implemented features. Invite, magic link, email-change, and reauthentication flows are not implemented.

## Sender identity and domain verification

Supabase's default shared sender is not a verified NAAVA sender identity. For production delivery:

- Configure a custom SMTP provider in Supabase (for example, a transactional email provider supported by Supabase Auth).
- Verify a domain you control with that provider and add the required DNS records (SPF, DKIM, and DMARC) before sending.
- Use a sender address on the verified domain; do not use an unverified `@naava...` address or invent an address in the templates.
- Run a live test email to verify inbox placement, logo rendering, and the 6-digit code before launch.

No production email delivery or provider-side configuration was performed or verified in this repository.
