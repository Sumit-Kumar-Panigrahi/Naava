# Phase 8 — Branding, SEO, social preview, and authentication emails

This phase adds the official NAAVA logos, complete metadata/social preview assets, and a secure Supabase email-OTP signup flow. It does not change the approved cinematic intro, site layout, theme, player, or existing session/cookie architecture.

> **Verification status:** metadata, assets, email templates, and OTP handlers are covered by automated tests and a local production-build browser smoke test. Live Supabase email delivery, dashboard configuration, and the new production URLs/assets were **not** verified because Phase 8 was not deployed and dashboard/provider changes were not made. Do not treat production email delivery as confirmed until the checklist below is completed and a real inbox test passes.

## Brand assets

Original attachments are preserved byte-for-byte in `public/brand/`:

- `naava-logo-full.jpg` — full horizontal logo, 2000 × 702 JPEG.
- `naava-logo-square.jpg` — square logo, 1254 × 1254 JPEG.

The originals have black backgrounds. Derived runtime assets only remove that black backdrop (with edge un-premultiplication) and resize proportionally; they never crop, stretch, redraw, or re-typeset the artwork.

| Asset | Use |
| --- | --- |
| `public/brand/naava-logo-full.webp` (1000 × 351) | Sidebar and footer brand identity; preloaded in `index.html`. |
| `public/brand/naava-logo-email.png` (600 × 211) | Public PNG used by the email templates. |
| `public/brand/naava-icon-16.png`, `-32.png`, `-48.png`, `-192.png`, `-512.png` | Favicon and application icons generated from the square logo. |
| `public/brand/naava-apple-touch-icon.png` (180 × 180) | Apple touch icon. |
| `public/favicon.ico` | Multi-resolution favicon (16/32/48). |
| `public/brand/naava-og-image.jpg` (1200 × 630) | Social preview image using the full horizontal logo. |

`src/components/CinematicIntro.jsx` and `public/intro/` were intentionally left untouched.

## SEO and social metadata

Production origin used for canonical and absolute URLs: `https://naava-eta.vercel.app` (verified in the existing README; no custom domain is configured in the repository).

- **Title (exact):** `NAAVA – Discover Music Beyond the Sound`
- **Meta description (exact):** `Discover music, explore trending songs, find new artists and enjoy your favourite tracks with NAAVA. Beyond the Sound.`
- Canonical: `https://naava-eta.vercel.app/`
- Open Graph: `og:type=website`, `og:site_name=NAAVA`, exact title/description, `og:url`, `og:image`, image type/size/alt.
- Twitter/X: `twitter:card=summary_large_image`, exact title/description, absolute `twitter:image`, image alt.
- Robots: public app `index, follow, max-image-preview:large`; auth/API responses send `X-Robots-Tag: noindex, nofollow`; `robots.txt` disallows `/api/`.
- `public/sitemap.xml` lists only the public root URL. The app is a single-page React/Vite app without separate server-rendered routes; account screens are modal views, not indexable URLs.
- Structured data is limited to a factual `WebSite` object (name, URL, description, language). No invented address, ratings, social profiles, or company details are included.
- Main headings remain semantic (`h1` per current view), and the visible brand `<img>` elements carry descriptive alt text.

The social preview image is `public/brand/naava-og-image.jpg` (served at `https://naava-eta.vercel.app/brand/naava-og-image.jpg` after deployment), exactly 1200 × 630, and includes the complete uncropped full logo, the headline `MUSIC. DISCOVERY. EXPERIENCE.`, and the line `Discover artists. Explore music. Find your sound.`

## Signup OTP flow

The existing same-origin server routes, HttpOnly cookies (`naava_at`, `naava_rt`), and server-only Supabase configuration are preserved.

1. `POST /api/auth/signup` creates the account in Supabase as before. When confirmation is required, Supabase sends its real signup email containing a 6-digit OTP; the response remains `{ configured: true, user: null, requiresEmailConfirmation: true }`.
2. The signup modal changes to a responsive **Verify Your Email** screen with a six-digit input, 10-minute expiry copy, resend button with a 60-second cooldown, and error/loading/success states. A successful verification shows an **Email Verified** confirmation with a **Continue to NAAVA** action.
3. `POST /api/auth/verify-otp` accepts only `{ email, token }`, verifies the code server-side with Supabase `POST /auth/v1/verify` (`type: signup`), and on success sets the existing HttpOnly session cookies and returns only `{ configured: true, user }`.
4. `POST /api/auth/resend-otp` accepts only `{ email }`, calls Supabase `POST /auth/v1/resend` (`type: signup`), and returns a generic account-safe message. The server enforces a 60-second per-email cooldown (started when signup sends the first code) and a per-IP limit of 5 requests per 15 minutes.
5. Invalid, expired, and already-used OTP responses are mapped to `INVALID_OTP` (400), `OTP_EXPIRED` (410), and `OTP_ALREADY_USED` (410). Upstream 429/5xx/network failures map to safe `RATE_LIMITED`/`AUTH_UNAVAILABLE` errors.
6. Duplicate signup is rejected with `EMAIL_IN_USE` (409), including Supabase's obfuscated `identities: []` response used to hide existing accounts. The modal also blocks double submits.
7. OTPs are never generated in the browser, never stored in `localStorage`/`sessionStorage`, and are not included in API success responses. Login, logout, password recovery, callback exchange, and session persistence remain on the existing cookie architecture.

Rate limiting reuses the existing in-memory limiter. On serverless deployments it is best-effort per instance; Supabase Auth's own rate limits and edge/provider controls remain the global backstop.

## Required Supabase Dashboard configuration (not applied in this repo)

Apply these in the Supabase Dashboard for the production project:

1. **Authentication → Providers → Email:** enable Email; enable **Confirm email**.
2. **Authentication → Settings → Auth / Email:** set email OTP length to **6** and OTP expiry to **600 seconds** (10 minutes). The signup verification screen, signup verification email, and password reset email state 10 minutes; Supabase's Email OTP expiration setting also governs password recovery link validity. If you choose a different expiry, update all copy strings and this documentation.
3. **Authentication → URL Configuration:** set Site URL to `https://naava-eta.vercel.app` (or the verified custom domain) and add it plus any local dev origin to Redirect URLs. For Google sign-in, ensure these exact callback URLs are allowlisted: `https://naava-eta.vercel.app/api/auth/callback` and (for local dev) `http://localhost:5173/api/auth/callback`. Keep server `APP_ORIGIN` aligned.
4. **Authentication → Email Templates:**
   - **Confirm signup:** subject `Verify your NAAVA email address`; HTML `supabase/email-templates/verify-email.html`; plain text `verify-email.txt`. It uses `{{ .Token }}` and intentionally does not use `{{ .ConfirmationURL }}`.
   - **Reset password:** subject `Reset your NAAVA password`; HTML `password-reset.html`; plain text `password-reset.txt`. Uses `{{ .ConfirmationURL }}`.
   - **Password changed:** subject `Your NAAVA password has been changed`; HTML `password-changed.html`; plain text `password-changed.txt`. Enable Supabase's password-change security notification so it sends after `/api/auth/password`.
5. **Authentication → Providers → Google:** enable Google, enter the Web Client ID and Client Secret in Supabase (never in this repo or Vercel app env), and keep the default `openid email profile` scopes. In Google Cloud, create a Web OAuth client with authorized JavaScript origins `https://naava-eta.vercel.app` (plus `http://localhost:5173` for local dev) and authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback` (Supabase's callback, not NAAVA's `/api/auth/callback`). See `docs/phase6-auth-cloud-sync.md` for PKCE/cookie/linking details.
6. Configure custom SMTP for production delivery; the default Supabase sender is not a verified NAAVA sender identity.

See `supabase/email-templates/README.md` for the template mapping and sender-domain notes.

## Sender/domain verification requirements

- Configure a custom SMTP provider in Supabase and verify a domain controlled by NAAVA/the project owner.
- Add the provider's required DNS records — SPF, DKIM, and DMARC — before production sending.
- Use a sender address on that verified domain. No business sender address is invented in this repo; do not use an unverified `@naava...` address.
- After deployment, send real test emails for signup OTP, resend, password reset, and password changed, and verify inbox placement, logo loading from `https://naava-eta.vercel.app/brand/naava-logo-email.png`, expiry copy, and code entry.

## Local verification

- `tests/phase6.test.mjs` plus `tests/google-oauth.test.mjs` cover the existing flows, Google OAuth PKCE/callback security, and static route/UI wiring. Google Cloud/Supabase provider setup and live Google sign-in tests remain owner-side external steps.
- `npm run lint`
- `npm run build`
- Local production-build browser smoke test (mock auth backend) covers signup → OTP screen → invalid code → disabled resend countdown → successful verification → Email Verified confirmation → signed-in session persistence across reload and cloud sync, plus full-logo rendering. Local Vite dev-server checks cover the new API route mounting and static asset status/content types/`X-Robots-Tag`.
- Live Supabase signup/OTP delivery, dashboard settings, custom sender, and post-deployment URLs remain pending external configuration and deployment.
