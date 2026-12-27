# Phase 6 — Accounts and cloud library sync

Naava keeps its local-only experience as the default. When Supabase credentials are configured on the server, the existing **Log In / Sign Up** buttons open real account forms and the library syncs through Naava's own server routes. When they are not configured, the client shows the existing honest "Coming soon / unavailable" placeholders and everything remains saved in `localStorage`.

> **Verification status:** the handlers, client flows, merge logic, schema/RLS rules, and browser UI have been tested with mocked Supabase responses. They have **not** been run against a live Supabase project in this workspace because no project credentials were provided. Follow the setup and manual verification checklist below after creating your project. No deployment was performed.

## Architecture

```
Browser (React, no Supabase SDK, no keys)
  │  same-origin fetch, HttpOnly session cookies
  ▼
Naava API routes (Vercel serverless functions; Vite dev middleware locally)
  ├── /api/auth/session   GET    current user (validates / refreshes tokens)
  ├── /api/auth/login     POST   email + password -> Supabase Auth
  ├── /api/auth/signup    POST   create account (sends signup OTP when confirmation is enabled)
  ├── /api/auth/verify-otp POST  verify the 6-digit signup OTP -> Supabase session cookies
  ├── /api/auth/resend-otp POST  resend the signup OTP (server-side cooldown + IP limit)
  ├── /api/auth/logout    POST   revoke session + clear cookies
  ├── /api/auth/recover   POST   send password reset email
  ├── /api/auth/password  POST   update password for authenticated session
  ├── /api/auth/google    GET    start Google OAuth with server-side PKCE S256
  ├── /api/auth/callback  GET    finish Google OAuth (PKCE code -> session cookies)
  ├── /api/auth/callback  POST   exchange email-link tokens for cookies
  └── /api/sync           GET/POST read/reconcile library via Postgres RPC
  │  server-only SUPABASE_URL + SUPABASE_ANON_KEY + user access token
  ▼
Supabase (Auth + PostgREST + PostgreSQL with Row Level Security)
```

Key implementation files:

- `server/http.js` — JSON body limits, cookies, origin checks, rate limiter, safe errors.
- `server/supabase.js` — server-only config validation, upstream fetch with timeouts, session resolution/refresh, cookie creation/clearing.
- `server/auth.js` — auth endpoint handlers (also allows dependency injection for tests).
- `server/sync.js` — authenticated sync handler; validates and sanitizes payloads before calling RPC.
- `api/auth.js`, `api/search.js`, `api/artist.js`, `api/sync.js`, `api/guest-plays.js` — the five Vercel function entry points; `vercel.json` rewrites each exact `/api/auth/*` URL to `api/auth.js` with an explicit route token, and `vite.config.js` mounts the same handlers in dev/preview. Shared server code lives in `server/` outside `api/` so Vercel does not deploy helpers as extra functions.
- `supabase/schema.sql` — tables, RLS policies, new-user trigger, `get_library()` and `sync_library()` RPCs.
- `src/lib/cloud.js` — client API wrapper, validation/sanitization, merge helper, callback hash/OAuth-marker parsers, Google start helper, status labels.
- `src/hooks/useCloudAccount.js` — session boot, OAuth marker cleanup/error handling, auth actions, debounced sync, retry, race-safe replacement of local state.
- `src/components/AccountModals.jsx`, `TopBar.jsx`, `Sidebar.jsx`, `src/App.jsx` — configured auth/sync UI and unchanged unconfigured placeholders.

## Environment variables (server-side only)

Add these to `.env.local` for local development, and to Vercel's Environment Variables for preview/production. Never prefix them with `VITE_`, never commit the values, and never use a Supabase service-role key in this app.

| Variable | Required | Purpose |
| --- | --- | --- |
| `YOUTUBE_API_KEY` | For discovery | Existing server-only YouTube Data API key. |
| `SUPABASE_URL` | For accounts/sync | Supabase project URL (`https://<project-ref>.supabase.co`; `http://localhost:...` is accepted for local Supabase). |
| `SUPABASE_ANON_KEY` | For accounts/sync | Supabase anon/public API key. Used only by server routes to call Auth/PostgREST with the signed-in user's JWT. |
| `APP_ORIGIN` | Recommended (required for Google OAuth) | Public origin used for Supabase auth redirects: password reset and the Google OAuth callback (`<APP_ORIGIN>/api/auth/callback`). For example `http://localhost:5173` or your production origin. Must match the Supabase redirect allowlist. |

If `SUPABASE_URL` or `SUPABASE_ANON_KEY` is missing or invalid, `/api/auth/session` returns `{ "configured": false, "user": null }`, `/api/auth/*` signup/login/recover return `503 CONFIGURATION_ERROR`, `/api/sync` returns `503 CONFIGURATION_ERROR`, and the UI stays in local mode with its existing placeholders.

## Authentication flow

1. **Boot / session check:** on load the client calls `GET /api/auth/session`. If configured, the server reads the HttpOnly `naava_at` (access) and `naava_rt` (refresh) cookies, validates the access token with Supabase `/auth/v1/user`, and refreshes via `/auth/v1/token?grant_type=refresh_token` when needed. Refreshed tokens are written back as HttpOnly cookies. Tokens never appear in JSON responses or browser storage.
2. **Sign up:** `POST /api/auth/signup` with `{ fullName, email, password }`. Password must be 8–128 characters. If Supabase returns a session (email confirmation disabled), cookies are set and the user is logged in. If email confirmation is required, the response is `{ configured: true, user: null, requiresEmailConfirmation: true }` and Supabase emails a 6-digit signup OTP. Duplicate emails are rejected with `EMAIL_IN_USE` (including Supabase's obfuscated `identities: []` response).
3. **Verify signup OTP:** the modal collects the 6-digit code and posts `{ email, token }` to `POST /api/auth/verify-otp`. The server calls Supabase `/auth/v1/verify` with `{ type: "signup", email, token }`, then sets the existing HttpOnly session cookies and returns the sanitized user. Invalid, expired (410 `OTP_EXPIRED`), and already-used (410 `OTP_ALREADY_USED`) codes are mapped to safe messages. `POST /api/auth/resend-otp` calls Supabase `/auth/v1/resend` with `{ type: "signup", email }`, always returns a generic response for account privacy, and enforces a 60-second per-email cooldown plus a per-IP limit (5 per 15 minutes).
4. **Log in:** `POST /api/auth/login` with `{ email, password }`; success sets HttpOnly cookies and returns only `{ id, email, displayName }`. Errors are mapped to safe messages (`INVALID_CREDENTIALS`, `EMAIL_NOT_CONFIRMED`, `RATE_LIMITED`, `AUTH_UNAVAILABLE`, ...).
5. **Log out:** `POST /api/auth/logout` calls Supabase logout for the current access token, clears cookies, and the client returns to logged-out local mode **without deleting the local library**.
6. **Password reset:** `POST /api/auth/recover` with `{ email }` sends a Supabase recovery email using `APP_ORIGIN` as `redirect_to`. The response is always generic (does not reveal whether an account exists). The email link returns to the app with Supabase tokens in the URL fragment (`#access_token=...&refresh_token=...&type=recovery`). The client immediately clears the fragment, exchanges the tokens at `POST /api/auth/callback` (verified against Supabase `/auth/v1/user`), sets session cookies, and opens the "Set a New Password" form. `POST /api/auth/password` updates the password for the authenticated session.
7. **Auth callback links:** the callback exchange still handles any Supabase link that returns to `APP_ORIGIN` with tokens in the fragment; the client clears the fragment and establishes the session. Signup itself uses the 6-digit OTP flow above instead of a confirmation link.
8. **Google sign-in:** the Login and Signup forms include a "Continue with Google" button that navigates to `GET /api/auth/google`. The BFF generates a random PKCE verifier, stores it only in an HttpOnly `naava_oauth_verifier` cookie scoped to `Path=/api/auth/callback` (10-minute max-age, host-only, `SameSite=Lax`, `Secure` on HTTPS), and redirects to Supabase `/auth/v1/authorize?provider=google&redirect_to=<APP_ORIGIN>/api/auth/callback&code_challenge=...&code_challenge_method=s256`. No code, token, secret, or verifier is exposed to browser JS or URL fragments. Supabase redirects back to `GET /api/auth/callback?code=...` (or a fixed provider error); the handler binds the short-lived code to the browser verifier cookie, exchanges it via `POST /auth/v1/token?grant_type=pkce` with `{ auth_code, code_verifier }`, verifies the user with `/auth/v1/user`, sets the existing `naava_at`/`naava_rt` cookies, clears the verifier cookie, and redirects to the fixed validated `APP_ORIGIN` with no tokens. Failures redirect to `APP_ORIGIN` with fixed `auth_error=google_cancelled` or `auth_error=google_failed`; the client removes the marker, shows a notice, and opens the existing login modal. Supabase Auth owns the OAuth `state` handling on its provider callback, so NAAVA relies on the browser-bound PKCE verifier cookie rather than a custom state round-trip.
9. **Account linking:** when Google returns an email that matches an existing verified Supabase account, Supabase can link the Google identity to the same `auth.users.id`, preserving the existing profile, library, likes, playlists, and RLS-scoped rows. Unconfirmed identities may be removed during linking. Google-only accounts can establish a password later through the existing Forgot Password flow. Provider access/refresh tokens are not requested for app use and are never stored or returned by NAAVA.

Cookie/session properties:

- Session cookies (`naava_at`, `naava_rt`) are `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when the request is HTTPS or arrives with `X-Forwarded-Proto: https`.
- Access cookie max-age follows Supabase `expires_in` (clamped to 1 hour; default 1 hour); refresh cookie max-age is 30 days.
- The OAuth PKCE verifier cookie (`naava_oauth_verifier`) is `HttpOnly`, `SameSite=Lax`, host-only, `Path=/api/auth/callback`, `Max-Age=600`, and `Secure` on HTTPS; it is cleared on both success and failure.
- POST/PUT routes require `Content-Type: application/json`, reject cross-origin `Origin` headers, and reject unknown body fields. JSON body limits: 16 KB for auth, 2 MB for sync. OAuth GET start/callback reject cross-origin `Origin` headers as well.
- OAuth tokens, authorization codes, callback provider error details, and the PKCE verifier are never placed in JSON responses, redirect locations, or browser storage. Auth logs contain only fixed event names/statuses.

### Supabase Auth settings

- Enable the Email provider in Authentication settings.
- Set **Site URL** to `https://naava-eta.vercel.app` (or the verified custom origin) and add it (plus local dev origin if used) to **Redirect URLs**.
- Enable **Confirm email** for the OTP flow, set the email OTP length to **6**, and use the templates in `supabase/email-templates/` as described in **[phase8-branding-seo-auth.md](phase8-branding-seo-auth.md)**.
- For Google sign-in, enable the **Google** provider in Authentication > Providers and enter the Google OAuth Web Client ID and Client Secret in Supabase. Keep the secret in Supabase/Google Cloud, never in Vercel app env or this repo.
- Add these exact **Redirect URLs** in Supabase (adjust host for local/custom domains and keep them aligned with `APP_ORIGIN`):
  - `https://naava-eta.vercel.app/api/auth/callback`
  - `http://localhost:5173/api/auth/callback`
- Configure Google Cloud (APIs & Services > Credentials > OAuth client ID, type **Web application**):
  - Authorized JavaScript origins: `https://naava-eta.vercel.app` (and `http://localhost:5173` for local development).
  - Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback` (Supabase's own callback, **not** NAAVA's `/api/auth/callback`). For local Supabase, use `http://127.0.0.1:54321/auth/v1/callback` if applicable.
  - Default scopes `openid email profile` are sufficient; NAAVA does not consume Google provider tokens.
- Magic-link request UI, MFA, and account deletion are not implemented.

## Database schema and RLS

`supabase/schema.sql` is idempotent and creates:

| Table | Key / notes |
| --- | --- |
| `public.profiles` | `user_id` PK → `auth.users.id`; display name (≤ 80 chars). Created/backfilled for existing users. |
| `public.likes` | PK `(user_id, video_id)`; song metadata; `liked_at`; soft-delete tombstone `deleted_at`. |
| `public.playlists` | PK `(user_id, id)`; name/description/cover; `created_at`/`updated_at`; soft-delete `deleted_at`. |
| `public.playlist_songs` | PK `(user_id, playlist_id, video_id)`; ordered `position`; FKs to playlist; metadata. |
| `public.recent_plays` | PK `(user_id, video_id)`; metadata + `played_at`; capped to 50 newest rows. |
| `public.user_preferences` | PK `user_id`; `volume` 0–100; `recent_cleared_at` tombstone for "Clear history"; `updated_at`. |

Every table has **Row Level Security enabled**. Policies restrict `SELECT/INSERT/UPDATE/DELETE` to `auth.uid() = user_id` for the `authenticated` role. `profiles` exposes only own-row select/update; rows are created by a trigger (`handle_new_user`, `security definer` with a fixed search path) on new `auth.users`. No `anon` policies exist.

RPCs:

- `public.get_library()` returns the caller's library as JSON in the same shape as local storage (`version`, `likedSongs`, `playlists`, `recentlyPlayed`, `preferences`, `tombstones`, `updatedAt`).
- `public.sync_library(p_library jsonb)` reconciles an incoming library into the caller's rows and returns `get_library()`.
- Both are `security invoker`, have `EXECUTE` revoked from `public`, and are granted only to `authenticated`. PostgREST runs them with the user's access token so `auth.uid()` and RLS isolate accounts.
- Input is sanitized in the server route and again in SQL (IDs, timestamps, lengths, durations, URL/thumbnail checks, duplicate/ordering handling). Playlist songs are capped at 500 and recent plays at 50.

### Merge / tombstone rules

The browser (`mergeLibraries` in `src/lib/library.js`) and SQL (`sync_library`) use the same rules so repeated syncs are deterministic and idempotent:

- Likes: union by `video_id`. Newer timestamp wins; for equal active timestamps the **server** copy wins. A delete tombstone (`deleted_at`) wins ties against an active record and is never resurrected unless a strictly newer like arrives.
- Playlists: union by playlist `id`; compare `updatedAt` to existing row; tombstones win equal timestamps and remove songs. Playlist songs are replaced only when the incoming playlist is newer.
- Recently played: union by `video_id` keeping newest `playedAt`, then drop entries at or before the latest clear tombstone (`recent_cleared_at`), then keep the newest 50.
- Preferences: `volume` is last-write-wins by library `updatedAt`; recent-clear is latest tombstone.
- Absence of a record in a payload never deletes server data; only explicit tombstones delete. Soft-deleted rows remain as tombstones to propagate across devices.
- Version is `1`; server rejects payloads that do not match the full library shape.

## Client sync flow (safe local → cloud migration)

1. Local state is loaded/sanitized/migrated from `naava_library_v1` (with legacy `rhythmflow_liked` / `rhythmflow_recent` mirrors) independently of auth. The app works fully in local mode when unconfigured or logged out.
2. After login, signup-with-session, callback, or restored session, the client sends the current local library with `POST /api/sync`. The server merges it with the account's rows using the rules above and returns the canonical merged library. This is the local→cloud migration path; no local data is uploaded before the user signs in.
3. Only after a successful response does the client merge the **current** local library again with the server result (so edits made while the request was in flight are preserved), replace local state with the merged result, and persist it to `localStorage`. On failure, local data is untouched.
4. While signed in, local library changes mark the state as pending immediately (derived from `library.updatedAt`) and schedule a debounced sync (900 ms). If the library changes during an in-flight request, a follow-up sync is queued. This prevents duplicate data and lost edits.
5. Failed syncs keep local data and show "Sync failed" with a **Retry sync** button. Retryable failures (network, 429, 5xx) also auto-retry after 3 s, 8 s, and 20 s. A 401 session expiry returns the UI to logged-out state with local data preserved and a notice to log in again.
6. Logging out clears only session cookies/client session state, never the local library. Local data is device-level; signing into an account on a device merges that device's local library into that account. Use separate browser profiles if you do not want device data merged into another account.
7. Search history (`rhythmflow_search_history`) and player volume (`rhythmflow_volume`) remain device-local. The library's `preferences.volume` field is preserved in schema/sync for future use but is not wired to the player slider in this phase.

## Local setup checklist

1. Create a Supabase project (or run local Supabase) and open the SQL editor.
2. Run the contents of `supabase/schema.sql`. If re-running after changes, it replaces policies/functions/triggers idempotently.
3. In Supabase Authentication settings: enable Email, set Site URL and redirect URLs to your app origin(s), and decide on email confirmation.
4. Create `.env.local` in the repo root (already gitignored):
   ```bash
   YOUTUBE_API_KEY=your_existing_key
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_ANON_KEY=<your-anon-key>
   APP_ORIGIN=http://localhost:5173
   ```
5. Run `npm install` (if needed), `npm run dev`, and open `http://localhost:5173`.
6. Verify manually:
   - With Supabase vars removed: Login/Sign Up/Forgot still show the exact disabled "Coming soon" placeholders; local likes/playlists/recent still work.
   - With Supabase vars set: Sign up, enter the 6-digit email OTP sent by Supabase (confirm email enabled), then see your name and sync status in the header, like a song/create a playlist, wait for "Synced". Also test resend cooldown and an invalid code.
   - Sign in with a second account in a private window: it must see only its own library (RLS isolation).
   - Log in as the same account on a second browser/device: local data merges without duplicates; deleting a like/playlist propagates after sync.
   - Stop network / return 500 from sync (e.g., temporarily break the env or use devtools offline): UI shows Sync failed + Retry; local data remains; restore and retry succeeds.
   - Log out: local library remains; log back in: data is reconciled.
   - Forgot password: request reset, open the email link (fragment tokens), set a new password, confirm login with it.
7. For Vercel, add `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `APP_ORIGIN` to the project environment variables for the desired environments. No deployment is done by this phase.

## Automated tests

- `tests/phase6.test.mjs` covers server config validation, unconfigured session/auth/sync behavior, signup/login/session/refresh/logout/recover/password/callback handlers with mocked Supabase fetch, cookie flags, origin/content-type/rate-limit/body-limit checks, token non-exposure, sync validation/error mapping, client API wrappers and fallback-to-unconfigured behavior, callback hash parsing, merge/tombstone/idempotency rules, and static schema/RLS/secret-placement assertions.
- `tests/google-oauth.test.mjs` covers the Google start handler (PKCE S256 challenge/verifier cookie scope/flags, exact Supabase redirect URL, configuration/method/origin rejection), GET OAuth callback success and failure paths (PKCE exchange request shape, `/auth/v1/user` verification, session cookie flags, verifier clearing, fixed error markers, no token/code/verifier leakage, rate limiting, unconfigured/cross-origin/wrong-method handling), POST callback regression, client start/marker helpers, and static route/UI/wiring/secrecy assertions.
- `tests/phase8.test.mjs` covers the signup OTP verify/resend handlers (success, invalid, expired, already-used, cooldown, rate limits, duplicate signup, cookie flags, token non-exposure), client OTP helpers, exact SEO/social metadata, logo/icon dimensions, sitemap/robots/manifest, email templates, and browser-storage secrecy assertions.
- `tests/serverless-routing.test.mjs` covers the consolidated Vercel function layout (5 deployable files under `api/`, shared helpers outside `api/`), the exact `/api/auth/*` rewrite mapping to `api/auth.js`, explicit auth route dispatch for every handler, duplicate/unknown/missing route rejection, and method/parameter passthrough.
- The temporary configured-mode browser suite mounts the real auth/sync handlers behind an in-memory fake Supabase and verifies signed-out form validation, signup email-confirmation state, login with local→cloud merge, HttpOnly cookie handling, pending→synced edits, failed-sync Retry recovery, logout preservation, recovery callback/password update, session expiry with re-login migration without duplicates, and a 320px mobile account drawer. The separate unconfigured UI suite verifies the existing disabled "Coming soon" placeholders and local-only flows.
- Run `npm test`, `npm run lint`, `npm run build`, and scan `src/`, `api/`, `dist/` for secrets or `VITE_` API keys.

## Known limitations

- Live Supabase verification (real signup, signup OTP delivery/verification/resend email, reset email, Postgres RPC execution, two-account RLS isolation) is **pending** until Supabase project credentials and email delivery are configured and tested; all verification so far uses mocked upstream responses and static checks.
- Live Google OAuth verification is **pending** until Google Cloud OAuth credentials, the Supabase Google provider, redirect allowlists, and `APP_ORIGIN` are configured by the project owner and a real Google sign-in/linking/error/cancellation test is run. This repository change does not modify dashboards, deploy, or claim production readiness for Google sign-in.
- Magic-link UI, MFA, account deletion, email change, and admin UI are not implemented.
- Password recovery relies on Supabase returning tokens in the redirect URL fragment (implicit flow) so the client can POST them to `/api/auth/callback`; ensure your email templates/redirect configuration use that flow. Sites that require PKCE code exchange would need an additional exchange endpoint.
- Rate limiting is in-memory per serverless instance and best-effort; use Supabase's built-in rate limits/edge controls for strict global limits.
- Auto-retry timers live only for the open page; unsynced edits stay in localStorage and sync on the next login/page load/retry.
- `recentlyPlayed` sync is capped at 50 entries; playlist songs at 500 per playlist. Payload size limit is 2 MB.
- Supabase Auth email delivery, redirect allowlist, and confirmation settings are project-side configuration outside this repo.
- This phase did not deploy anything or push commits.
