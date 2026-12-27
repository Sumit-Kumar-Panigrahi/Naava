import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAuthHandlers } from '../server/auth.js';
import { serializeCookie } from '../server/http.js';
import {
  GOOGLE_AUTH_PATH,
  parseAuthCallbackHash,
  parseOAuthCallbackQuery,
  startGoogleAuth,
} from '../src/lib/cloud.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV = {
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key-for-unit-tests-1234567890',
  APP_ORIGIN: 'https://naava.example.test',
};
const ACCESS = 'oauth-access-token-for-tests';
const REFRESH = 'oauth-refresh-token-for-tests';
const AUTH_CODE = 'oauth-auth-code-for-tests';
const USER = {
  id: 'user-123',
  email: 'Listener@Example.com',
  user_metadata: { full_name: '  Google   Listener  ' },
  extra_private_field: 'must-not-leak',
};
const SILENT_LOGGER = { warn() {}, error() {} };

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    headersSent: false,
    writableEnded: false,
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      this.body = body;
      this.writableEnded = true;
      this.headersSent = true;
    },
  };
}

function hasHeader(headers, name) {
  return Object.keys(headers).some((key) => key.toLowerCase() === name);
}

function invoke(handler, { method = 'GET', url = '/', headers = {}, body, socket = {} } = {}) {
  const mergedHeaders = { host: 'localhost:5173', ...headers };
  let payload;
  if (body !== undefined) {
    payload = JSON.stringify(body);
    if (!hasHeader(mergedHeaders, 'content-type')) {
      mergedHeaders['content-type'] = 'application/json';
    }
  }
  if (payload !== undefined && !hasHeader(mergedHeaders, 'content-length')) {
    mergedHeaders['content-length'] = String(Buffer.byteLength(payload));
  }
  const req = {
    method,
    url,
    headers: mergedHeaders,
    socket: { remoteAddress: '127.0.0.1', ...socket },
    async *[Symbol.asyncIterator]() {
      if (payload !== undefined) yield Buffer.from(payload);
    },
  };
  const res = createRes();
  return Promise.resolve(handler(req, res)).then(() => ({
    status: res.statusCode,
    headers: res.headers,
    body: res.body ? JSON.parse(res.body) : null,
    rawBody: res.body,
  }));
}

function jsonResponse(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

function makeUpstream(handler, { calls = [] } = {}) {
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(String(url));
    let parsedBody;
    try {
      parsedBody = init.body ? JSON.parse(init.body) : undefined;
    } catch {
      parsedBody = init.body;
    }
    const call = {
      url: parsed,
      method: init.method || 'GET',
      headers: init.headers || {},
      body: parsedBody,
    };
    calls.push(call);
    const result = await handler(call, parsed);
    if (result instanceof Error) throw result;
    return result;
  };
  return { fetchImpl, calls };
}

function sessionFromUser(user = USER) {
  return {
    access_token: ACCESS,
    refresh_token: REFRESH,
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}

function parseSetCookie(setCookie, name) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.find((cookie) => cookie.startsWith(`${name}=`)) || '';
}

function cookieValue(cookie) {
  const match = /^[^=]+=([^;]*)/.exec(cookie);
  return match ? decodeURIComponent(match[1]) : '';
}

async function startGoogle(handlers, { headers = {} } = {}) {
  const response = await invoke(handlers.google, {
    method: 'GET',
    url: '/api/auth/google',
    headers,
  });
  assert.equal(response.status, 302);
  const location = new URL(response.headers.location);
  const verifierCookie = parseSetCookie(response.headers['set-cookie'], 'naava_oauth_verifier');
  return { response, location, verifierCookie, verifier: cookieValue(verifierCookie) };
}

// ---------------------------------------------------------------------------
// Server: OAuth start / PKCE
// ---------------------------------------------------------------------------

test('Google OAuth start issues a browser-bound PKCE S256 verifier cookie and redirects to Supabase', async () => {
  const { fetchImpl, calls } = makeUpstream(async () => {
    throw new Error('start must not call upstream');
  });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const first = await startGoogle(handlers);
  assert.equal(calls.length, 0);
  assert.equal(first.location.origin, ENV.SUPABASE_URL);
  assert.equal(first.location.pathname, '/auth/v1/authorize');
  assert.equal(first.location.searchParams.get('provider'), 'google');
  assert.equal(first.location.searchParams.get('redirect_to'), `${ENV.APP_ORIGIN}/api/auth/callback`);
  assert.equal(first.location.searchParams.get('code_challenge_method'), 's256');
  assert.match(first.verifier, /^[A-Za-z0-9_-]{43,128}$/);
  const expectedChallenge = createHash('sha256').update(first.verifier).digest('base64url');
  assert.equal(first.location.searchParams.get('code_challenge'), expectedChallenge);
  assert.equal(first.location.searchParams.has('client_secret'), false);
  assert.equal(first.response.headers['cache-control'], 'no-store');
  assert.equal(first.response.headers['referrer-policy'], 'no-referrer');
  assert.match(first.verifierCookie, /Path=\/api\/auth\/callback/);
  assert.match(first.verifierCookie, /HttpOnly/);
  assert.match(first.verifierCookie, /SameSite=Lax/);
  assert.match(first.verifierCookie, /Max-Age=600/);
  assert.doesNotMatch(first.verifierCookie, /Domain=/);
  assert.doesNotMatch(first.verifierCookie, /Secure/);
  assert.equal(first.response.headers['set-cookie'].length, 1);

  const second = await startGoogle(handlers, { headers: { 'x-forwarded-proto': 'https' } });
  assert.notEqual(second.verifier, first.verifier);
  assert.match(second.verifierCookie, /Secure/);
  assert.equal((await startGoogle(handlers)).response.headers['set-cookie'].length, 1);
});

test('Google OAuth start rejects unconfigured, invalid origin, wrong method, and cross-origin requests', async () => {
  const { fetchImpl, calls } = makeUpstream(async () => {
    throw new Error('no upstream');
  });

  const unconfigured = createAuthHandlers({ env: {}, fetchImpl, logger: SILENT_LOGGER });
  const noConfig = await invoke(unconfigured.google, { url: '/api/auth/google' });
  assert.equal(noConfig.status, 503);
  assert.equal(noConfig.body.error.code, 'CONFIGURATION_ERROR');
  assert.equal(noConfig.headers['set-cookie'], undefined);

  const noAppOrigin = createAuthHandlers({
    env: { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: ENV.SUPABASE_ANON_KEY },
    fetchImpl,
    logger: SILENT_LOGGER,
  });
  const missingOrigin = await invoke(noAppOrigin.google, { url: '/api/auth/google' });
  assert.equal(missingOrigin.status, 503);
  assert.equal(missingOrigin.body.error.code, 'CONFIGURATION_ERROR');

  const badAppOrigin = createAuthHandlers({
    env: { ...ENV, APP_ORIGIN: 'https://naava.example.test/?redirect=evil' },
    fetchImpl,
    logger: SILENT_LOGGER,
  });
  assert.equal((await invoke(badAppOrigin.google, { url: '/api/auth/google' })).status, 503);

  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });
  const wrongMethod = await invoke(handlers.google, { method: 'POST', url: '/api/auth/google' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, 'GET');

  const crossOrigin = await invoke(handlers.google, {
    url: '/api/auth/google',
    headers: { origin: 'https://evil.example' },
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.body.error.code, 'CROSS_ORIGIN_REQUEST');
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------------------
// Server: GET callback success and failures
// ---------------------------------------------------------------------------

test('Google OAuth GET callback exchanges code with PKCE, verifies user, sets session cookies, and clears verifier', async () => {
  const calls = [];
  const logs = [];
  const logger = {
    warn: (event, details) => logs.push({ event, details }),
    error: (event, details) => logs.push({ event, details }),
  };
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/token' && call.url.searchParams.get('grant_type') === 'pkce') {
      return jsonResponse(sessionFromUser());
    }
    if (call.url.pathname === '/auth/v1/user' && call.method === 'GET') {
      if (call.headers.Authorization === `Bearer ${ACCESS}`) return jsonResponse(USER);
      return jsonResponse({ msg: 'invalid token' }, { ok: false, status: 401 });
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger });

  const started = await startGoogle(handlers);
  const callback = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${encodeURIComponent(AUTH_CODE)}`,
    headers: {
      cookie: `naava_oauth_verifier=${encodeURIComponent(started.verifier)}; naava_at=stale`,
      'x-forwarded-proto': 'https',
    },
  });

  assert.equal(callback.status, 302);
  assert.equal(callback.headers.location, `${ENV.APP_ORIGIN}/`);
  assert.equal(callback.headers['cache-control'], 'no-store');
  assert.equal(callback.headers['referrer-policy'], 'no-referrer');
  assert.equal(callback.headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(callback.rawBody, '');
  assert.doesNotMatch(callback.headers.location, /oauth-access|oauth-refresh|oauth-auth-code|naava_oauth_verifier/);

  assert.equal(calls.length, 2);
  const tokenCall = calls[0];
  assert.equal(tokenCall.url.pathname, '/auth/v1/token');
  assert.equal(tokenCall.url.searchParams.get('grant_type'), 'pkce');
  assert.equal(tokenCall.method, 'POST');
  assert.equal(tokenCall.headers.apikey, ENV.SUPABASE_ANON_KEY);
  assert.deepEqual(tokenCall.body, {
    auth_code: AUTH_CODE,
    code_verifier: started.verifier,
  });
  const userCall = calls[1];
  assert.equal(userCall.url.pathname, '/auth/v1/user');
  assert.equal(userCall.method, 'GET');
  assert.equal(userCall.headers.Authorization, `Bearer ${ACCESS}`);

  const cookies = callback.headers['set-cookie'];
  assert.equal(cookies.length, 3);
  assert.match(cookies[0], /^naava_at=/);
  assert.match(cookies[0], /HttpOnly/);
  assert.match(cookies[0], /SameSite=Lax/);
  assert.match(cookies[0], /Path=\//);
  assert.match(cookies[0], /Max-Age=3600/);
  assert.match(cookies[0], /Secure/);
  assert.match(cookies[1], /^naava_rt=/);
  assert.match(cookies[1], /Max-Age=2592000/);
  assert.match(cookies[2], /^naava_oauth_verifier=;/);
  assert.match(cookies[2], /Path=\/api\/auth\/callback/);
  assert.match(cookies[2], /Max-Age=0/);
  assert.match(cookies[2], /Secure/);

  // The resulting cookies must authenticate through the existing session route.
  const session = await invoke(handlers.session, {
    headers: { cookie: `naava_at=${ACCESS}; naava_rt=${REFRESH}` },
  });
  assert.equal(session.status, 200);
  assert.equal(session.body.user.id, USER.id);
  assert.equal(session.body.user.displayName, 'Google Listener');
  assert.ok(!session.rawBody.includes('extra_private_field'));

  const serializedLogs = JSON.stringify(logs);
  assert.ok(!serializedLogs.includes(AUTH_CODE));
  assert.ok(!serializedLogs.includes(started.verifier));
  assert.ok(!serializedLogs.includes(ACCESS));
  assert.ok(!serializedLogs.includes(REFRESH));
});

test('Google OAuth callback maps cancellation and failures to fixed markers without setting sessions', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/token') {
      if (call.body?.auth_code === 'bad-exchange') {
        return jsonResponse({ error: 'invalid_grant', error_description: 'sensitive upstream detail' }, { ok: false, status: 400 });
      }
      if (call.body?.auth_code === 'missing-tokens') {
        return jsonResponse({ user: USER });
      }
      if (call.body?.auth_code === 'network-failure') {
        return new Error('socket failure');
      }
      return jsonResponse(sessionFromUser());
    }
    if (call.url.pathname === '/auth/v1/user') {
      if (call.headers.Authorization === `Bearer ${ACCESS}`) return jsonResponse(USER);
      return jsonResponse({ msg: 'invalid' }, { ok: false, status: 401 });
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });
  const verifier = (await startGoogle(handlers)).verifier;
  const validCookie = `naava_oauth_verifier=${encodeURIComponent(verifier)}`;

  const cancelled = await invoke(handlers.callback, {
    method: 'GET',
    url: '/api/auth/callback?error=access_denied&error_code=access_denied&error_description=cancelled',
    headers: { cookie: validCookie },
  });
  assert.equal(cancelled.status, 302);
  assert.equal(cancelled.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_cancelled`);
  assert.equal(cancelled.headers['set-cookie'].length, 1);
  assert.match(cancelled.headers['set-cookie'][0], /^naava_oauth_verifier=;/);
  assert.match(cancelled.headers['set-cookie'][0], /Max-Age=0/);
  assert.equal(calls.length, 0);

  const upstreamError = await invoke(handlers.callback, {
    method: 'GET',
    url: '/api/auth/callback?error_code=provider_disabled&error_description=secret-detail',
    headers: { cookie: validCookie },
  });
  assert.equal(upstreamError.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
  assert.doesNotMatch(upstreamError.headers.location, /secret-detail|provider_disabled/);
  assert.equal(upstreamError.headers['set-cookie'].length, 1);
  assert.equal(calls.length, 0);

  const missingCookie = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${AUTH_CODE}`,
  });
  assert.equal(missingCookie.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
  assert.match(missingCookie.headers['set-cookie'][0], /^naava_oauth_verifier=;/);
  assert.equal(calls.length, 0);

  const invalidCookie = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${AUTH_CODE}`,
    headers: { cookie: 'naava_oauth_verifier=too-short' },
  });
  assert.equal(invalidCookie.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
  assert.equal(calls.length, 0);

  const missingCode = await invoke(handlers.callback, {
    method: 'GET',
    url: '/api/auth/callback',
    headers: { cookie: validCookie },
  });
  assert.equal(missingCode.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
  assert.equal(calls.length, 0);

  for (const [code, expectedCalls] of [
    ['bad-exchange', 1],
    ['missing-tokens', 1],
    ['network-failure', 1],
  ]) {
    calls.length = 0;
    const failed = await invoke(handlers.callback, {
      method: 'GET',
      url: `/api/auth/callback?code=${code}`,
      headers: { cookie: validCookie },
    });
    assert.equal(failed.status, 302);
    assert.equal(failed.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
    assert.match(failed.headers['set-cookie'][0], /^naava_oauth_verifier=;/);
    assert.equal(failed.headers['set-cookie'].some((cookie) => cookie.startsWith('naava_at=')), false);
    assert.doesNotMatch(failed.headers.location, /sensitive|upstream|socket/);
    assert.equal(calls.length, expectedCalls);
  }
});

test('Google OAuth callback rejects invalid user responses, cross-origin requests, wrong methods, and unconfigured mode', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/token') return jsonResponse(sessionFromUser());
    if (call.url.pathname === '/auth/v1/user') {
      return jsonResponse({ msg: 'invalid user' }, { ok: false, status: 401 });
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });
  const verifier = (await startGoogle(handlers)).verifier;
  const validCookie = `naava_oauth_verifier=${encodeURIComponent(verifier)}`;

  const invalidUser = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${AUTH_CODE}`,
    headers: { cookie: validCookie },
  });
  assert.equal(invalidUser.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
  assert.equal(calls.length, 2);
  assert.equal(invalidUser.headers['set-cookie'].some((cookie) => cookie.startsWith('naava_at=')), false);

  const crossOrigin = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${AUTH_CODE}`,
    headers: { cookie: validCookie, origin: 'https://evil.example' },
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.body.error.code, 'CROSS_ORIGIN_REQUEST');

  const wrongMethod = await invoke(handlers.callback, {
    method: 'PUT',
    url: '/api/auth/callback',
    body: {},
  });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, 'GET, POST');

  const unconfigured = createAuthHandlers({ env: {}, fetchImpl, logger: SILENT_LOGGER });
  const noConfig = await invoke(unconfigured.callback, {
    method: 'GET',
    url: '/api/auth/callback?code=anything',
  });
  assert.equal(noConfig.status, 503);
  assert.equal(noConfig.body.error.code, 'CONFIGURATION_ERROR');
});

test('POST callback remains the email-link token exchange and is unaffected by GET OAuth handling', async () => {
  const calls = [];
  const logs = [];
  const logger = {
    warn: (event, details) => logs.push({ event, details }),
    error: (event, details) => logs.push({ event, details }),
  };
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/user' && call.method === 'GET') {
      if (call.headers.Authorization === `Bearer ${ACCESS}`) return jsonResponse(USER);
      return jsonResponse({ msg: 'invalid' }, { ok: false, status: 401 });
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger });

  const callback = await invoke(handlers.callback, {
    method: 'POST',
    url: '/api/auth/callback',
    body: { access_token: ACCESS, refresh_token: REFRESH, type: 'recovery' },
  });
  assert.equal(callback.status, 200);
  assert.equal(callback.body.configured, true);
  assert.equal(callback.body.recovery, true);
  assert.equal(callback.body.user.id, USER.id);
  assert.equal(callback.headers['set-cookie'].length, 2);
  assert.match(callback.headers['set-cookie'][0], /^naava_at=/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, '/auth/v1/user');

  const rejectedType = await invoke(handlers.callback, {
    method: 'POST',
    url: '/api/auth/callback',
    body: { access_token: ACCESS, refresh_token: REFRESH, type: 'oauth' },
  });
  assert.equal(rejectedType.status, 200);
  assert.equal(rejectedType.body.recovery, false);
});

test('OAuth callback exchange is rate limited per client IP without exposing JSON errors', async () => {
  let calls = 0;
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/token') {
      calls += 1;
      return jsonResponse(sessionFromUser());
    }
    if (call.url.pathname === '/auth/v1/user') return jsonResponse(USER);
    return jsonResponse({}, { ok: false, status: 500 });
  });
  const handlers = createAuthHandlers({
    env: ENV,
    fetchImpl,
    logger: SILENT_LOGGER,
    rateLimitMax: 1,
  });
  const verifier = (await startGoogle(handlers)).verifier;
  const headers = { cookie: `naava_oauth_verifier=${encodeURIComponent(verifier)}` };
  const first = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${AUTH_CODE}`,
    headers,
  });
  assert.equal(first.status, 302);
  assert.equal(first.headers.location, `${ENV.APP_ORIGIN}/`);
  const second = await invoke(handlers.callback, {
    method: 'GET',
    url: `/api/auth/callback?code=${AUTH_CODE}`,
    headers,
  });
  assert.equal(second.status, 302);
  assert.equal(second.headers.location, `${ENV.APP_ORIGIN}/?auth_error=google_failed`);
  assert.equal(calls, 1);
});

// ---------------------------------------------------------------------------
// Cookie serialization and client helpers
// ---------------------------------------------------------------------------

test('serializeCookie supports a scoped path and rejects unsafe path values', () => {
  const scoped = serializeCookie('naava_oauth_verifier', 'abc', {
    maxAge: 600,
    secure: true,
    path: '/api/auth/callback',
  });
  assert.match(scoped, /^naava_oauth_verifier=abc; Path=\/api\/auth\/callback; HttpOnly; SameSite=Lax; Max-Age=600; Secure$/);
  const unsafe = serializeCookie('x', 'y', { path: '/api; Domain=evil.example' });
  assert.match(unsafe, /Path=\/;/);
  assert.doesNotMatch(unsafe, /evil/);
  const defaults = serializeCookie('x', 'y');
  assert.match(defaults, /Path=\//);
  assert.match(defaults, /HttpOnly/);
  assert.match(defaults, /SameSite=Lax/);
});

test('client Google helpers navigate to the BFF start route and parse fixed callback markers', () => {
  assert.equal(GOOGLE_AUTH_PATH, '/api/auth/google');
  const assigned = [];
  const fakeLocation = { assign: (value) => assigned.push(value) };
  assert.equal(startGoogleAuth({ location: fakeLocation }), true);
  assert.deepEqual(assigned, ['/api/auth/google']);
  assert.equal(startGoogleAuth({ location: null }), false);

  assert.deepEqual(parseOAuthCallbackQuery(''), { handled: false, error: '', cleanSearch: '' });
  assert.deepEqual(parseOAuthCallbackQuery('?tab=search'), {
    handled: false,
    error: '',
    cleanSearch: '',
  });
  assert.deepEqual(parseOAuthCallbackQuery('?auth_error=google_cancelled'), {
    handled: true,
    error: 'Google sign-in was cancelled.',
    cleanSearch: '',
  });
  assert.deepEqual(parseOAuthCallbackQuery('?auth_error=google_failed'), {
    handled: true,
    error: 'Google sign-in could not be completed. Please try again.',
    cleanSearch: '',
  });
  const arbitrary = parseOAuthCallbackQuery('?q=night&auth_error=unexpected_marker#ignored-fragment');
  assert.equal(arbitrary.handled, true);
  assert.equal(arbitrary.error, 'Google sign-in could not be completed. Please try again.');
  assert.equal(arbitrary.cleanSearch, '?q=night');
  assert.doesNotMatch(arbitrary.error, /unexpected_marker/);

  // Existing hash parser remains unchanged for recovery/email link tokens.
  assert.deepEqual(parseAuthCallbackHash(''), { tokens: null, error: '' });
  const recovery = parseAuthCallbackHash('#access_token=header.payload.sig&refresh_token=refresh&type=recovery');
  assert.equal(recovery.tokens?.type, 'recovery');
});

// ---------------------------------------------------------------------------
// Integration wiring and static security assertions
// ---------------------------------------------------------------------------

test('Google OAuth routes, UI buttons, and client wiring are mounted without adding secrets or client token storage', () => {
  assert.ok(existsSync(join(ROOT, 'api', 'auth.js')));
  const route = readFileSync(join(ROOT, 'api', 'auth.js'), 'utf8');
  assert.match(route, /createAuthHandlers/);
  assert.match(route, /google: 'google'/);
  assert.match(route, /export default createAuthRouteHandler\(\)/);

  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  assert.ok(
    vercel.rewrites.some(
      (rewrite) =>
        rewrite.source === '/api/auth/google' &&
        rewrite.destination === '/api/auth?__naava_route=google',
    ),
  );

  const vite = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  assert.ok(vite.includes("'/api/auth/google', handler: authHandlers.google"));

  const hook = readFileSync(join(ROOT, 'src', 'hooks', 'useCloudAccount.js'), 'utf8');
  assert.ok(hook.includes('parseOAuthCallbackQuery'));
  assert.ok(hook.includes('startGoogleAuth'));
  assert.ok(hook.includes('onOAuthErrorRef'));
  assert.ok(hook.includes('history.replaceState'));
  assert.ok(!hook.includes('localStorage'));
  assert.ok(!hook.includes('sessionStorage'));
  assert.ok(!hook.includes('code_verifier'));
  assert.ok(!hook.includes('naava_oauth_verifier'));

  const app = readFileSync(join(ROOT, 'src', 'App.jsx'), 'utf8');
  assert.ok(app.includes('onGoogle={cloud.startGoogle}'));
  assert.ok(app.includes("onOAuthError: () => setActiveModal('login')"));

  const modals = readFileSync(join(ROOT, 'src', 'components', 'AccountModals.jsx'), 'utf8');
  assert.equal((modals.match(/Continue with Google/g) || []).length, 2);
  assert.ok(modals.includes('onGoogle={onGoogle}'));
  // Existing flows remain present.
  for (const expected of [
    'Welcome Back',
    'Join Naava',
    'Verify Your Email',
    'Resend code',
    'The code expires in 10 minutes.',
    'Reset Password',
    'Set a New Password',
    'Signed In',
  ]) {
    assert.ok(modals.includes(expected), `AccountModals should still include ${expected}`);
  }

  const cloud = readFileSync(join(ROOT, 'src', 'lib', 'cloud.js'), 'utf8');
  assert.ok(cloud.includes("'/api/auth/google'"));
  assert.ok(cloud.includes('/api/auth/verify-otp'));
  assert.ok(cloud.includes('/api/auth/resend-otp'));
  assert.ok(!cloud.includes('localStorage'));
  assert.ok(!cloud.includes('sessionStorage'));
  assert.ok(!cloud.includes('code_verifier'));
  assert.ok(!cloud.includes('client_secret'));
  assert.ok(!cloud.includes('provider_token'));
  assert.ok(!cloud.includes('provider_refresh_token'));

  const authServer = readFileSync(join(ROOT, 'server', 'auth.js'), 'utf8');
  assert.ok(authServer.includes('/auth/v1/authorize'));
  assert.ok(authServer.includes("provider', 'google'"));
  assert.ok(authServer.includes("code_challenge_method', 's256'"));
  assert.ok(authServer.includes('/auth/v1/token?grant_type=pkce'));
  assert.ok(authServer.includes('naava_oauth_verifier'));
  assert.ok(!authServer.includes('provider_token'));
  assert.ok(!authServer.includes('service_role'));

  const packageJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(packageJson.dependencies?.['@supabase/supabase-js'], undefined);
  assert.equal(packageJson.dependencies?.supabase, undefined);

  const envExample = readFileSync(join(ROOT, '.env.example'), 'utf8');
  assert.match(envExample, /^APP_ORIGIN=/m);
  assert.doesNotMatch(envExample, /^(VITE_[A-Z0-9_]+)=/m);
  assert.doesNotMatch(envExample, /GOOGLE_CLIENT_SECRET|client_secret/i);
});
