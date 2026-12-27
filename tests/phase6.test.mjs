import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAuthHandlers } from '../api/_lib/auth.js';
import { createSyncHandler } from '../api/_lib/sync.js';
import { getSupabaseConfig } from '../api/_lib/supabase.js';
import {
  exchangeAuthCallback,
  fetchCloudLibrary,
  fetchSession,
  isLibrarySnapshot,
  librarySignature,
  loginAccount,
  logoutAccount,
  mergeCloudLibrary,
  parseAuthCallbackHash,
  pushCloudLibrary,
  recoverAccount,
  requestJson,
  signupAccount,
  syncStatusLabel,
  updateAccountPassword,
} from '../src/lib/cloud.js';
import {
  LIBRARY_VERSION,
  addSongToPlaylist,
  createEmptyLibrary,
  createPlaylist,
  mergeLibraries,
  recordRecentSong,
  sanitizeLibrary,
  toggleLikedSong,
} from '../src/lib/library.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV = {
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key-for-unit-tests-1234567890',
  APP_ORIGIN: 'https://naava.example.test',
};
const ACCESS = 'access-token-for-tests';
const REFRESH = 'refresh-token-for-tests';
const USER = {
  id: 'user-123',
  email: 'Listener@Example.com',
  user_metadata: { full_name: '  Test   Listener  ' },
  extra_private_field: 'must-not-leak',
};
const SONG_A = {
  videoId: 'aaaaaaaaaaa',
  title: 'Song A',
  channel: 'Channel A',
  channelId: 'UCabcdefghijklmnopqrstuv',
  thumbnail: 'https://i.ytimg.com/vi/aaaaaaaaaaa/hq.jpg',
  publishedAt: '2024-01-01T00:00:00.000Z',
  durationSeconds: 180,
};
const SONG_B = {
  ...SONG_A,
  videoId: 'bbbbbbbbbbb',
  title: 'Song B',
};
const SONG_C = {
  ...SONG_A,
  videoId: 'ccccccccccc',
  title: 'Song C',
};
const SONG_D = {
  ...SONG_A,
  videoId: 'ddddddddddd',
  title: 'Song D',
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

function invoke(handler, { method = 'GET', headers = {}, body, rawBody, socket = {} } = {}) {
  const mergedHeaders = { host: 'localhost:5173', ...headers };
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
  } else if (body !== undefined) {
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
    url: '/',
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
    user,
  };
}

function makeLibrary() {
  let library = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  library = toggleLikedSong(library, SONG_A, '2026-01-02T00:00:00.000Z');
  const created = createPlaylist(library, { name: 'Road Trip', description: 'Drive' }, '2026-01-03T00:00:00.000Z');
  library = addSongToPlaylist(created.library, created.playlist.id, SONG_A, '2026-01-04T00:00:00.000Z').library;
  library = recordRecentSong(library, SONG_A, '2026-01-05T00:00:00.000Z');
  return library;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test('Supabase config accepts only valid server-only project settings', () => {
  assert.deepEqual(getSupabaseConfig({}), { configured: false });
  assert.deepEqual(getSupabaseConfig({ SUPABASE_URL: ENV.SUPABASE_URL }), { configured: false });
  assert.deepEqual(getSupabaseConfig({ SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: 'short' }), {
    configured: false,
  });
  assert.deepEqual(
    getSupabaseConfig({ SUPABASE_URL: 'http://project.supabase.co', SUPABASE_ANON_KEY: ENV.SUPABASE_ANON_KEY }),
    { configured: false },
  );
  assert.deepEqual(
    getSupabaseConfig({
      SUPABASE_URL: `${ENV.SUPABASE_URL}?x=1`,
      SUPABASE_ANON_KEY: ENV.SUPABASE_ANON_KEY,
    }),
    { configured: false },
  );
  assert.deepEqual(
    getSupabaseConfig({
      SUPABASE_URL: ENV.SUPABASE_URL,
      SUPABASE_ANON_KEY: `${ENV.SUPABASE_ANON_KEY} bad`,
    }),
    { configured: false },
  );
  const valid = getSupabaseConfig(ENV);
  assert.equal(valid.configured, true);
  assert.equal(valid.url, ENV.SUPABASE_URL);
  assert.equal(valid.anonKey, ENV.SUPABASE_ANON_KEY);
  const local = getSupabaseConfig({
    SUPABASE_URL: 'http://localhost:54321/',
    SUPABASE_ANON_KEY: ENV.SUPABASE_ANON_KEY,
  });
  assert.equal(local.configured, true);
  assert.equal(local.url, 'http://localhost:54321');
});

// ---------------------------------------------------------------------------
// Auth handlers
// ---------------------------------------------------------------------------

test('unconfigured auth handlers keep local mode and honest session response', async () => {
  const handlers = createAuthHandlers({ env: {}, logger: SILENT_LOGGER });
  const session = await invoke(handlers.session);
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, { configured: false, user: null });
  assert.equal(session.headers['cache-control'], 'no-store');
  assert.equal(session.headers['set-cookie'], undefined);

  const login = await invoke(handlers.login, {
    method: 'POST',
    body: { email: 'a@example.com', password: 'password123' },
  });
  assert.equal(login.status, 503);
  assert.equal(login.body.error.code, 'CONFIGURATION_ERROR');

  const recover = await invoke(handlers.recover, {
    method: 'POST',
    body: { email: 'a@example.com' },
  });
  assert.equal(recover.status, 503);

  const callback = await invoke(handlers.callback, {
    method: 'POST',
    body: { access_token: ACCESS, refresh_token: REFRESH, type: 'recovery' },
  });
  assert.equal(callback.status, 503);
});

test('login validates requests, maps upstream errors safely, and sets HttpOnly cookies', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/token') {
      return jsonResponse(sessionFromUser());
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const wrongMethod = await invoke(handlers.login, { method: 'GET' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, 'POST');

  const crossOrigin = await invoke(handlers.login, {
    method: 'POST',
    headers: { origin: 'https://evil.example' },
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.body.error.code, 'CROSS_ORIGIN_REQUEST');

  const wrongType = await invoke(handlers.login, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    rawBody: '{}',
  });
  assert.equal(wrongType.status, 415);

  const extraField = await invoke(handlers.login, {
    method: 'POST',
    body: { email: 'listener@example.com', password: 'password123', admin: true },
  });
  assert.equal(extraField.status, 400);
  assert.equal(extraField.body.error.code, 'INVALID_BODY');

  const invalidEmail = await invoke(handlers.login, {
    method: 'POST',
    body: { email: 'not-an-email', password: 'password123' },
  });
  assert.equal(invalidEmail.status, 400);

  const tooLarge = await invoke(handlers.login, {
    method: 'POST',
    body: { email: 'listener@example.com', password: 'x'.repeat(17000) },
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(calls.length, 0);

  const success = await invoke(handlers.login, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173' },
    body: { email: '  Listener@Example.com ', password: 'password123' },
  });
  assert.equal(success.status, 200);
  assert.deepEqual(success.body, {
    configured: true,
    user: { id: USER.id, email: 'listener@example.com', displayName: 'Test Listener' },
  });
  assert.ok(!success.rawBody.includes(ACCESS));
  assert.ok(!success.rawBody.includes(REFRESH));
  assert.ok(!success.rawBody.includes('extra_private_field'));
  const cookies = success.headers['set-cookie'];
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /^naava_at=/);
  assert.match(cookies[0], /HttpOnly/);
  assert.match(cookies[0], /SameSite=Lax/);
  assert.match(cookies[0], /Max-Age=3600/);
  assert.doesNotMatch(cookies[0], /Secure/);
  assert.match(cookies[1], /^naava_rt=/);

  assert.equal(calls.length, 1);
  const tokenCall = calls[0];
  assert.equal(tokenCall.url.pathname, '/auth/v1/token');
  assert.equal(tokenCall.url.searchParams.get('grant_type'), 'password');
  assert.equal(tokenCall.method, 'POST');
  assert.equal(tokenCall.headers.apikey, ENV.SUPABASE_ANON_KEY);
  assert.deepEqual(tokenCall.body, { email: 'listener@example.com', password: 'password123' });

  const secure = await invoke(handlers.login, {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https' },
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(secure.status, 200);
  assert.match(secure.headers['set-cookie'][0], /Secure/);
});

test('login error mapping does not leak upstream details', async () => {
  async function loginWithResponse(response) {
    const { fetchImpl } = makeUpstream(async () => response);
    const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });
    return invoke(handlers.login, {
      method: 'POST',
      body: { email: 'listener@example.com', password: 'wrong-password' },
    });
  }

  const badCredentials = await loginWithResponse(
    jsonResponse({ error_description: 'Invalid login credentials' }, { ok: false, status: 400 }),
  );
  assert.equal(badCredentials.status, 401);
  assert.equal(badCredentials.body.error.code, 'INVALID_CREDENTIALS');
  assert.doesNotMatch(badCredentials.rawBody, /Invalid login credentials/);

  const unconfirmed = await loginWithResponse(
    jsonResponse({ error_code: 'email_not_confirmed', msg: 'Email not confirmed' }, { ok: false, status: 400 }),
  );
  assert.equal(unconfirmed.status, 403);
  assert.equal(unconfirmed.body.error.code, 'EMAIL_NOT_CONFIRMED');

  const upstreamRate = await loginWithResponse(jsonResponse({ message: 'slow down' }, { ok: false, status: 429 }));
  assert.equal(upstreamRate.status, 429);
  assert.equal(upstreamRate.body.error.code, 'RATE_LIMITED');

  const upstreamDown = await loginWithResponse(jsonResponse({}, { ok: false, status: 503 }));
  assert.equal(upstreamDown.status, 502);
  assert.equal(upstreamDown.body.error.code, 'AUTH_UNAVAILABLE');

  const network = await loginWithResponse(new Error('socket failure'));
  assert.equal(network.status, 502);
  assert.equal(network.body.error.code, 'AUTH_UNAVAILABLE');

  let calls = 0;
  const limitedHandlers = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    rateLimitMax: 1,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ error_description: 'Invalid login credentials' }, { ok: false, status: 400 });
    },
  });
  await invoke(limitedHandlers.login, { method: 'POST', body: { email: 'a@example.com', password: 'bad' } });
  const limited = await invoke(limitedHandlers.login, {
    method: 'POST',
    body: { email: 'a@example.com', password: 'bad' },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
  assert.ok(Number(limited.headers['retry-after']) >= 1);
  assert.equal(calls, 1);
});

test('signup handles immediate sessions, email confirmation, and duplicate accounts', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.body.email === 'confirm@example.com') {
      return jsonResponse({ user: USER, session: null });
    }
    if (call.body.email === 'taken@example.com') {
      return jsonResponse({ msg: 'User already registered' }, { ok: false, status: 422 });
    }
    return jsonResponse(sessionFromUser());
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const weak = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: 'Test Listener', email: 'listener@example.com', password: 'short' },
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.error.code, 'WEAK_PASSWORD');

  const immediate = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: '  Test   Listener  ', email: 'Listener@Example.com', password: 'password123' },
  });
  assert.equal(immediate.status, 200);
  assert.equal(immediate.body.configured, true);
  assert.equal(immediate.body.requiresEmailConfirmation, false);
  assert.equal(immediate.body.user.displayName, 'Test Listener');
  assert.equal(immediate.headers['set-cookie'].length, 2);
  assert.ok(!immediate.rawBody.includes(ACCESS));
  const signupCall = calls[0];
  assert.equal(signupCall.url.pathname, '/auth/v1/signup');
  assert.equal(signupCall.url.searchParams.get('redirect_to'), ENV.APP_ORIGIN);
  assert.deepEqual(signupCall.body, {
    email: 'listener@example.com',
    password: 'password123',
    data: { full_name: 'Test Listener' },
  });

  const confirmation = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: 'Confirm Listener', email: 'confirm@example.com', password: 'password123' },
  });
  assert.equal(confirmation.status, 200);
  assert.deepEqual(confirmation.body, { configured: true, user: null, requiresEmailConfirmation: true });
  assert.equal(confirmation.headers['set-cookie'], undefined);

  const duplicate = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: 'Taken Listener', email: 'taken@example.com', password: 'password123' },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'EMAIL_IN_USE');
});

test('session handler validates access cookies, refreshes expired tokens, and clears invalid sessions', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/user') {
      if (call.headers.Authorization === `Bearer ${ACCESS}`) return jsonResponse(USER);
      return jsonResponse({ msg: 'invalid token' }, { ok: false, status: 401 });
    }
    if (call.url.pathname === '/auth/v1/token' && call.url.searchParams.get('grant_type') === 'refresh_token') {
      if (call.body.refresh_token === REFRESH) {
        return jsonResponse({
          access_token: 'access-token-rotated',
          refresh_token: 'refresh-token-rotated',
          expires_in: 7200,
          user: USER,
        });
      }
      return jsonResponse({ error: 'invalid_grant' }, { ok: false, status: 400 });
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const anonymous = await invoke(handlers.session);
  assert.equal(anonymous.status, 200);
  assert.deepEqual(anonymous.body, { configured: true, user: null });
  assert.equal(calls.length, 0);

  const valid = await invoke(handlers.session, {
    headers: { cookie: `naava_at=${ACCESS}; naava_rt=${REFRESH}` },
  });
  assert.equal(valid.status, 200);
  assert.equal(valid.body.user.id, USER.id);
  assert.equal(valid.body.user.displayName, 'Test Listener');
  assert.equal(valid.headers['set-cookie'], undefined);
  assert.equal(calls[0].url.pathname, '/auth/v1/user');
  assert.equal(calls[0].headers.Authorization, `Bearer ${ACCESS}`);
  assert.equal(calls[0].headers.apikey, ENV.SUPABASE_ANON_KEY);

  calls.length = 0;
  const refreshed = await invoke(handlers.session, {
    headers: {
      'x-forwarded-proto': 'https',
      cookie: 'naava_at=expired-access; naava_rt=' + REFRESH,
    },
  });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.body.user.id, USER.id);
  assert.equal(refreshed.body.configured, true);
  assert.ok(!refreshed.rawBody.includes('rotated'));
  const refreshedCookies = refreshed.headers['set-cookie'];
  assert.equal(refreshedCookies.length, 2);
  assert.match(refreshedCookies[0], /^naava_at=access-token-rotated/);
  assert.match(refreshedCookies[0], /Max-Age=7200/);
  assert.match(refreshedCookies[0], /Secure/);
  assert.match(refreshedCookies[1], /^naava_rt=refresh-token-rotated/);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, { refresh_token: REFRESH });

  const invalid = await invoke(handlers.session, {
    headers: { cookie: 'naava_at=expired-access; naava_rt=bad-refresh' },
  });
  assert.equal(invalid.status, 200);
  assert.deepEqual(invalid.body, { configured: true, user: null });
  assert.equal(invalid.headers['set-cookie'].length, 2);
  assert.match(invalid.headers['set-cookie'][0], /Max-Age=0/);

  const networkHandlers = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  const unavailable = await invoke(networkHandlers.session, {
    headers: { cookie: `naava_at=${ACCESS}` },
  });
  assert.equal(unavailable.status, 502);
  assert.equal(unavailable.body.error.code, 'AUTH_UNAVAILABLE');
});

test('logout calls upstream with the access token, clears cookies, and rejects extra fields', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/logout') return jsonResponse({});
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const extra = await invoke(handlers.logout, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}` },
    body: { all: true },
  });
  assert.equal(extra.status, 400);
  assert.equal(calls.length, 0);

  const success = await invoke(handlers.logout, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}; naava_rt=${REFRESH}` },
    body: {},
  });
  assert.equal(success.status, 200);
  assert.deepEqual(success.body, { configured: true, user: null });
  assert.equal(success.headers['set-cookie'].length, 2);
  assert.match(success.headers['set-cookie'][0], /Max-Age=0/);
  assert.ok(!success.rawBody.includes(ACCESS));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, '/auth/v1/logout');
  assert.equal(calls[0].url.searchParams.get('scope'), 'local');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, `Bearer ${ACCESS}`);

  const unconfigured = createAuthHandlers({ env: {}, logger: SILENT_LOGGER });
  const localLogout = await invoke(unconfigured.logout, { method: 'POST', body: {} });
  assert.equal(localLogout.status, 200);
  assert.deepEqual(localLogout.body, { configured: false, user: null });
  assert.equal(localLogout.headers['set-cookie'].length, 2);
});

test('password recovery response is generic and never reveals whether an email exists', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.body.email === 'missing@example.com') {
      return jsonResponse({ msg: 'User not found' }, { ok: false, status: 400 });
    }
    return jsonResponse({});
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const existing = await invoke(handlers.recover, {
    method: 'POST',
    body: { email: 'listener@example.com' },
  });
  const missing = await invoke(handlers.recover, {
    method: 'POST',
    body: { email: 'missing@example.com' },
  });
  assert.equal(existing.status, 200);
  assert.equal(missing.status, 200);
  assert.deepEqual(existing.body, missing.body);
  assert.match(existing.body.message, /If an account exists/i);
  assert.equal(calls[0].url.pathname, '/auth/v1/recover');
  assert.equal(calls[0].url.searchParams.get('redirect_to'), ENV.APP_ORIGIN);
  assert.deepEqual(calls[0].body, { email: 'listener@example.com' });

  const networkHandlers = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  const unavailable = await invoke(networkHandlers.recover, {
    method: 'POST',
    body: { email: 'listener@example.com' },
  });
  assert.equal(unavailable.status, 502);

  const invalid = await invoke(handlers.recover, { method: 'POST', body: { email: 'bad' } });
  assert.equal(invalid.status, 400);
});

test('callback and password handlers verify tokens before setting cookies or changing passwords', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/user' && call.method === 'GET') {
      if (call.headers.Authorization === `Bearer ${ACCESS}`) return jsonResponse(USER);
      return jsonResponse({ msg: 'invalid' }, { ok: false, status: 401 });
    }
    if (call.url.pathname === '/auth/v1/user' && call.method === 'PUT') {
      assert.deepEqual(call.body, { password: 'new-password-123' });
      assert.equal(call.headers.Authorization, `Bearer ${ACCESS}`);
      return jsonResponse(USER);
    }
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const missing = await invoke(handlers.callback, {
    method: 'POST',
    body: { access_token: ACCESS },
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, 'INVALID_SESSION');

  const callback = await invoke(handlers.callback, {
    method: 'POST',
    body: { access_token: ACCESS, refresh_token: REFRESH, type: 'recovery' },
  });
  assert.equal(callback.status, 200);
  assert.equal(callback.body.configured, true);
  assert.equal(callback.body.recovery, true);
  assert.equal(callback.body.user.id, USER.id);
  assert.equal(callback.headers['set-cookie'].length, 2);
  assert.ok(!callback.rawBody.includes(ACCESS));

  const invalidCallback = await invoke(handlers.callback, {
    method: 'POST',
    body: { access_token: 'bad-access', refresh_token: 'bad-refresh', type: 'signup' },
  });
  assert.equal(invalidCallback.status, 401);
  assert.equal(invalidCallback.body.error.code, 'INVALID_SESSION');
  assert.equal(invalidCallback.headers['set-cookie'], undefined);

  calls.length = 0;
  const noSession = await invoke(handlers.password, {
    method: 'POST',
    body: { password: 'new-password-123' },
  });
  assert.equal(noSession.status, 401);
  assert.equal(noSession.body.error.code, 'UNAUTHENTICATED');
  assert.equal(calls.length, 0);

  const weak = await invoke(handlers.password, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}` },
    body: { password: 'short' },
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.error.code, 'WEAK_PASSWORD');
  assert.equal(calls.length, 0);

  const updated = await invoke(handlers.password, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}` },
    body: { password: 'new-password-123' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.user.id, USER.id);
  assert.ok(calls.some((call) => call.method === 'PUT' && call.url.pathname === '/auth/v1/user'));
});

// ---------------------------------------------------------------------------
// Sync handler
// ---------------------------------------------------------------------------

test('sync endpoint requires configuration and authentication', async () => {
  const unconfigured = createSyncHandler({ env: {}, logger: SILENT_LOGGER });
  const noConfig = await invoke(unconfigured);
  assert.equal(noConfig.status, 503);
  assert.equal(noConfig.body.error.code, 'CONFIGURATION_ERROR');

  const invalidConfig = createSyncHandler({
    env: { SUPABASE_URL: 'not-a-url', SUPABASE_ANON_KEY: 'something-long-enough' },
    logger: SILENT_LOGGER,
  });
  assert.equal((await invoke(invalidConfig)).status, 503);

  const calls = [];
  const { fetchImpl } = makeUpstream(async () => {
    throw new Error('should not be called');
  }, { calls });
  const handler = createSyncHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const anonymous = await invoke(handler, { method: 'GET' });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.error.code, 'UNAUTHENTICATED');
  assert.equal(calls.length, 0);

  const wrongMethod = await invoke(handler, { method: 'PUT' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, 'GET, POST');
});

test('sync GET reads through the user-scoped RPC and never exposes tokens', async () => {
  const library = makeLibrary();
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/user') return jsonResponse(USER);
    if (call.url.pathname === '/rest/v1/rpc/get_library') return jsonResponse(library);
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handler = createSyncHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER, now: () => Date.parse('2026-02-01T00:00:00.000Z') });

  const result = await invoke(handler, {
    method: 'GET',
    headers: { cookie: `naava_at=${ACCESS}; naava_rt=${REFRESH}` },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.configured, true);
  assert.equal(result.body.syncedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(result.body.library.version, LIBRARY_VERSION);
  assert.equal(Object.keys(result.body.library.likedSongs).length, 1);
  assert.equal(result.body.library.playlists[0].name, 'Road Trip');
  assert.ok(!result.rawBody.includes(ACCESS));
  assert.ok(!result.rawBody.includes(REFRESH));

  const rpcCall = calls.find((call) => call.url.pathname === '/rest/v1/rpc/get_library');
  assert.equal(rpcCall.method, 'POST');
  assert.equal(rpcCall.headers.apikey, ENV.SUPABASE_ANON_KEY);
  assert.equal(rpcCall.headers.Authorization, `Bearer ${ACCESS}`);
  assert.deepEqual(rpcCall.body, {});
});

test('sync POST validates the library shape and sends sanitized data to sync_library', async () => {
  const local = makeLibrary();
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/user') return jsonResponse(USER);
    if (call.url.pathname === '/rest/v1/rpc/sync_library') return jsonResponse(call.body.p_library);
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handler = createSyncHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const crossOrigin = await invoke(handler, {
    method: 'POST',
    headers: { origin: 'https://evil.example', cookie: `naava_at=${ACCESS}` },
    body: { library: local },
  });
  assert.equal(crossOrigin.status, 403);

  const wrongType = await invoke(handler, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', cookie: `naava_at=${ACCESS}` },
    rawBody: '{}',
  });
  assert.equal(wrongType.status, 415);

  const invalidShape = await invoke(handler, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}` },
    body: { library: { version: 1, likedSongs: {} } },
  });
  assert.equal(invalidShape.status, 400);
  assert.equal(invalidShape.body.error.code, 'INVALID_LIBRARY');

  const extraKey = await invoke(handler, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}` },
    body: { library: local, extra: true },
  });
  assert.equal(extraKey.status, 400);
  assert.equal(extraKey.body.error.code, 'INVALID_LIBRARY');

  const dirty = JSON.parse(JSON.stringify(local));
  dirty.likedSongs['aaaaaaaaaaa'].title = '  Updated   Title  ';
  dirty.likedSongs['not-a-valid-id'] = { ...SONG_A, title: 'Bad' };
  dirty.recentlyPlayed.push({ videoId: 'bad', title: 'Bad' });
  dirty.extraField = 'strip-me';

  const success = await invoke(handler, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', cookie: `naava_at=${ACCESS}` },
    body: { library: dirty },
  });
  assert.equal(success.status, 200);
  assert.equal(success.body.library.likedSongs['aaaaaaaaaaa'].title, 'Updated   Title');
  assert.equal(success.body.library.likedSongs['not-a-valid-id'], undefined);
  assert.equal('extraField' in success.body.library, false);
  assert.ok(!success.rawBody.includes(ACCESS));

  const rpcCall = calls.find((call) => call.url.pathname === '/rest/v1/rpc/sync_library');
  assert.ok(rpcCall);
  assert.equal(rpcCall.headers.Authorization, `Bearer ${ACCESS}`);
  assert.equal(rpcCall.body.p_library.version, LIBRARY_VERSION);
  assert.equal(rpcCall.body.p_library.extraField, undefined);
  assert.equal(rpcCall.body.p_library.likedSongs['not-a-valid-id'], undefined);

  const oversized = await invoke(handler, {
    method: 'POST',
    headers: { cookie: `naava_at=${ACCESS}`, 'content-type': 'application/json' },
    rawBody: `{"library":"${'x'.repeat(2 * 1024 * 1024 + 100)}"}`,
  });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.body.error.code, 'BODY_TOO_LARGE');
});

test('sync upstream failures are mapped safely and never modify local state server-side', async () => {
  async function syncWithResponse(response) {
    const { fetchImpl } = makeUpstream(async (call) => {
      if (call.url.pathname === '/auth/v1/user') return jsonResponse(USER);
      if (response instanceof Error) throw response;
      return response;
    });
    const handler = createSyncHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER });
    return invoke(handler, {
      method: 'GET',
      headers: { cookie: `naava_at=${ACCESS}` },
    });
  }

  const network = await syncWithResponse(new Error('offline'));
  assert.equal(network.status, 502);
  assert.equal(network.body.error.code, 'SYNC_UNAVAILABLE');
  assert.match(network.body.error.message, /local library was not changed/i);

  const sessionExpired = await syncWithResponse(jsonResponse({}, { ok: false, status: 401 }));
  assert.equal(sessionExpired.status, 401);
  assert.equal(sessionExpired.body.error.code, 'SESSION_EXPIRED');

  const forbidden = await syncWithResponse(jsonResponse({}, { ok: false, status: 403 }));
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.error.code, 'FORBIDDEN');

  const throttled = await syncWithResponse(jsonResponse({}, { ok: false, status: 429 }));
  assert.equal(throttled.status, 429);
  assert.equal(throttled.body.error.code, 'RATE_LIMITED');

  const serverError = await syncWithResponse(jsonResponse({}, { ok: false, status: 500 }));
  assert.equal(serverError.status, 502);

  const invalidShape = await syncWithResponse(jsonResponse({ not: 'a library' }));
  assert.equal(invalidShape.status, 502);
  assert.equal(invalidShape.body.error.code, 'INVALID_SYNC_RESPONSE');
});

test('sync endpoint refreshes expired sessions and rate-limits repeated requests', async () => {
  const library = makeLibrary();
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/user') {
      return jsonResponse({ msg: 'expired' }, { ok: false, status: 401 });
    }
    if (call.url.pathname === '/auth/v1/token') {
      return jsonResponse({
        access_token: 'refreshed-access',
        refresh_token: 'refreshed-refresh',
        expires_in: 3600,
        user: USER,
      });
    }
    if (call.url.pathname === '/rest/v1/rpc/get_library') return jsonResponse(library);
    return jsonResponse({}, { ok: false, status: 500 });
  }, { calls });
  const handler = createSyncHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const refreshed = await invoke(handler, {
    method: 'GET',
    headers: { cookie: `naava_at=old-access; naava_rt=${REFRESH}` },
  });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.body.library.version, LIBRARY_VERSION);
  assert.equal(refreshed.headers['set-cookie'].length, 2);
  assert.match(refreshed.headers['set-cookie'][0], /refreshed-access/);
  const rpcCall = calls.find((call) => call.url.pathname === '/rest/v1/rpc/get_library');
  assert.equal(rpcCall.headers.Authorization, 'Bearer refreshed-access');

  const rateLimitedHandler = createSyncHandler({
    env: ENV,
    logger: SILENT_LOGGER,
    rateLimitMax: 1,
    fetchImpl: async () => jsonResponse(USER),
  });
  const first = await invoke(rateLimitedHandler, {
    method: 'GET',
    headers: { cookie: `naava_at=${ACCESS}` },
  });
  assert.equal(first.status, 502);
  const second = await invoke(rateLimitedHandler, {
    method: 'GET',
    headers: { cookie: `naava_at=${ACCESS}` },
  });
  assert.equal(second.status, 429);
  assert.equal(second.body.error.code, 'RATE_LIMITED');
  assert.ok(second.headers['retry-after']);
});

// ---------------------------------------------------------------------------
// Client cloud helpers
// ---------------------------------------------------------------------------

test('client session helper falls back to honest unconfigured mode for HTML, 404, and network errors', async () => {
  const htmlResponse = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'text/html; charset=utf-8' },
    text: async () => '<!doctype html>',
  });
  assert.deepEqual(await fetchSession({ fetchImpl: htmlResponse }), {
    configured: false,
    user: null,
    unavailable: false,
  });

  const notFound = async () => ({
    ok: false,
    status: 404,
    headers: { get: () => 'application/json' },
    text: async () => '{"error":{"code":"NOT_FOUND"}}',
  });
  assert.deepEqual(await fetchSession({ fetchImpl: notFound }), {
    configured: false,
    user: null,
    unavailable: false,
  });

  const network = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await fetchSession({ fetchImpl: network }), {
    configured: false,
    user: null,
    unavailable: false,
  });

  const serverError = async () => ({
    ok: false,
    status: 502,
    headers: { get: () => 'application/json' },
    text: async () => '{"error":{"code":"AUTH_UNAVAILABLE","message":"down"}}',
  });
  assert.deepEqual(await fetchSession({ fetchImpl: serverError }), {
    configured: false,
    user: null,
    unavailable: true,
  });

  const configured = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () =>
      JSON.stringify({
        configured: true,
        user: { id: 'user-1', email: 'a@example.com', displayName: 'A', extra: 'strip' },
      }),
  });
  const session = await fetchSession({ fetchImpl: configured });
  assert.equal(session.configured, true);
  assert.deepEqual(session.user, { id: 'user-1', email: 'a@example.com', displayName: 'A' });
});

test('client request helpers use same-origin JSON and surface safe errors', async () => {
  const seen = [];
  const fetchImpl = async (path, init) => {
    seen.push({ path, init });
    if (path === '/api/auth/login') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () =>
          JSON.stringify({
            configured: true,
            user: { id: 'user-1', email: 'a@example.com', displayName: 'A' },
          }),
      };
    }
    if (path === '/api/auth/recover') {
      return {
        ok: false,
        status: 429,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Too many attempts.' } }),
      };
    }
    if (path === '/api/auth/logout') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ configured: true, user: null }),
      };
    }
    if (path === '/api/auth/signup') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ configured: true, user: null, requiresEmailConfirmation: true }),
      };
    }
    if (path === '/api/auth/callback') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () =>
          JSON.stringify({
            configured: true,
            user: { id: 'user-1', email: 'a@example.com', displayName: 'A' },
            recovery: true,
          }),
      };
    }
    if (path === '/api/auth/password') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () =>
          JSON.stringify({ configured: true, user: { id: 'user-1', email: 'a@example.com', displayName: 'A' } }),
      };
    }
    throw new Error('unexpected ' + path);
  };

  const login = await loginAccount({ email: 'a@example.com', password: 'password123' }, { fetchImpl });
  assert.equal(login.ok, true);
  assert.equal(login.user.displayName, 'A');
  assert.equal(seen[0].init.method, 'POST');
  assert.equal(seen[0].init.credentials, 'same-origin');
  assert.equal(seen[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(seen[0].init.body), {
    email: 'a@example.com',
    password: 'password123',
  });

  const recover = await recoverAccount({ email: 'a@example.com' }, { fetchImpl });
  assert.equal(recover.ok, false);
  assert.equal(recover.error, 'Too many attempts.');
  assert.equal(recover.status, 429);

  assert.deepEqual(await logoutAccount({ fetchImpl }), { ok: true });
  assert.deepEqual(await signupAccount({ fullName: 'A', email: 'a@example.com', password: 'password123' }, { fetchImpl }), {
    ok: true,
    user: null,
    requiresEmailConfirmation: true,
  });
  const callback = await exchangeAuthCallback(
    { access_token: 'token', refresh_token: 'refresh', type: 'recovery' },
    { fetchImpl },
  );
  assert.equal(callback.ok, true);
  assert.equal(callback.recovery, true);
  const updated = await updateAccountPassword({ password: 'new-password-123' }, { fetchImpl });
  assert.equal(updated.ok, true);
  assert.equal(updated.user.id, 'user-1');

  const timeout = await requestJson('/slow', {
    timeoutMs: 5,
    fetchImpl: (path, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
  });
  assert.equal(timeout.ok, false);
  assert.equal(timeout.networkError, true);
  assert.equal(timeout.aborted, true);
});

test('client cloud library helpers validate payloads and merge safely', async () => {
  const local = makeLibrary();
  assert.equal(isLibrarySnapshot(local), true);
  assert.equal(isLibrarySnapshot({ version: 1 }), false);
  assert.equal(isLibrarySnapshot(null), false);

  const serverLibrary = sanitizeLibrary(local);
  const fetchImpl = async (path, init) => {
    if (path === '/api/sync' && (!init.method || init.method === 'GET')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ configured: true, library: serverLibrary, syncedAt: '2026-03-01T00:00:00.000Z' }),
      };
    }
    if (path === '/api/sync' && init.method === 'POST') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ configured: true, library: JSON.parse(init.body).library, syncedAt: '2026-03-01T00:00:00.000Z' }),
      };
    }
    if (path === '/api/sync') {
      return {
        ok: false,
        status: 502,
        headers: { get: () => 'application/json' },
        text: async () =>
          JSON.stringify({ error: { code: 'SYNC_UNAVAILABLE', message: 'Cloud sync is temporarily unavailable.' } }),
      };
    }
    return {
      ok: false,
      status: 500,
      headers: { get: () => 'application/json' },
      text: async () => '{}',
    };
  };

  const fetched = await fetchCloudLibrary({ fetchImpl });
  assert.equal(fetched.ok, true);
  assert.equal(fetched.library.version, LIBRARY_VERSION);

  const pushed = await pushCloudLibrary(local, { fetchImpl });
  assert.equal(pushed.ok, true);
  assert.equal(pushed.syncedAt, '2026-03-01T00:00:00.000Z');
  assert.equal(pushed.library.playlists[0].name, 'Road Trip');

  const badFetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ configured: true, library: { nope: true } }),
  });
  assert.equal((await fetchCloudLibrary({ fetchImpl: badFetch })).ok, false);
  assert.equal((await pushCloudLibrary(local, { fetchImpl: badFetch })).ok, false);

  const failedPush = await pushCloudLibrary(local, { fetchImpl: async () => ({
    ok: false,
    status: 502,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ error: { code: 'SYNC_UNAVAILABLE', message: 'Keep local data.' } }),
  }) });
  assert.equal(failedPush.ok, false);
  assert.equal(failedPush.error, 'Keep local data.');

  const merged = mergeCloudLibrary(local, serverLibrary, '2026-03-01T00:00:00.000Z');
  assert.equal(merged.version, LIBRARY_VERSION);
  assert.equal(librarySignature(merged), librarySignature(local));
});

test('auth callback fragment parser validates tokens and extracts recovery errors', () => {
  assert.deepEqual(parseAuthCallbackHash(''), { tokens: null, error: '' });
  const parsed = parseAuthCallbackHash(
    '#access_token=header.payload.sig&refresh_token=refresh-value&type=recovery&expires_in=3600',
  );
  assert.deepEqual(parsed, {
    tokens: {
      access_token: 'header.payload.sig',
      refresh_token: 'refresh-value',
      type: 'recovery',
    },
    error: '',
  });
  const error = parseAuthCallbackHash('#error=access_denied&error_description=Link%20expired');
  assert.equal(error.tokens, null);
  assert.match(error.error, /Link expired/);
  const invalid = parseAuthCallbackHash('#access_token=has%20space&refresh_token=ok&type=signup');
  assert.equal(invalid.tokens, null);
  assert.match(invalid.error, /invalid/i);
  const emptyTokens = parseAuthCallbackHash('#type=recovery');
  assert.deepEqual(emptyTokens, { tokens: null, error: '' });
});

test('sync status labels cover local, pending, syncing, synced, and retryable errors', () => {
  assert.equal(syncStatusLabel(null), 'Local library');
  assert.equal(syncStatusLabel({ status: 'pending' }), 'Sync pending');
  assert.equal(syncStatusLabel({ status: 'syncing' }), 'Syncing…');
  assert.equal(syncStatusLabel({ status: 'synced' }), 'Synced');
  assert.equal(syncStatusLabel({ status: 'error', retrying: true }), 'Sync failed · retry scheduled');
  assert.equal(syncStatusLabel({ status: 'error', retrying: false }), 'Sync failed');
});

// ---------------------------------------------------------------------------
// Merge / tombstone behavior
// ---------------------------------------------------------------------------

test('mergeLibraries unions likes, playlists, and recent plays without mutating inputs', () => {
  let local = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  local = toggleLikedSong(local, SONG_A, '2026-01-02T00:00:00.000Z');
  const localPlaylist = createPlaylist(local, { name: 'Local List' }, '2026-01-03T00:00:00.000Z');
  local = localPlaylist.library;
  local = recordRecentSong(local, SONG_A, '2026-01-04T00:00:00.000Z');

  let remote = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  remote = toggleLikedSong(remote, SONG_B, '2026-01-05T00:00:00.000Z');
  const remotePlaylist = createPlaylist(remote, { name: 'Remote List' }, '2026-01-06T00:00:00.000Z');
  remote = remotePlaylist.library;
  remote = recordRecentSong(remote, SONG_B, '2026-01-07T00:00:00.000Z');

  const localSnapshot = JSON.stringify(local);
  const remoteSnapshot = JSON.stringify(remote);
  const merged = mergeLibraries(local, remote, '2026-01-08T00:00:00.000Z');

  assert.deepEqual(Object.keys(merged.likedSongs).sort(), [SONG_A.videoId, SONG_B.videoId]);
  assert.deepEqual(
    merged.playlists.map((playlist) => playlist.name).sort(),
    ['Local List', 'Remote List'],
  );
  assert.deepEqual(
    merged.recentlyPlayed.map((song) => song.videoId),
    [SONG_B.videoId, SONG_A.videoId],
  );
  assert.equal(JSON.stringify(local), localSnapshot);
  assert.equal(JSON.stringify(remote), remoteSnapshot);

  const again = mergeLibraries(merged, remote, '2026-01-09T00:00:00.000Z');
  assert.equal(librarySignature(again), librarySignature(merged));
});

test('mergeLibraries resolves timestamp ties deterministically and lets tombstones win', () => {
  let base = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  base = toggleLikedSong(base, SONG_A, '2026-01-02T00:00:00.000Z');
  base = recordRecentSong(base, SONG_A, '2026-01-03T00:00:00.000Z');

  // Active likes at the same timestamp: the server copy wins.
  let remote = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  remote = toggleLikedSong(remote, SONG_A, '2026-01-02T00:00:00.000Z');
  remote.likedSongs[SONG_A.videoId].title = 'Remote title';
  const tie = mergeLibraries(base, remote, '2026-01-04T00:00:00.000Z');
  assert.equal(tie.likedSongs[SONG_A.videoId].title, 'Remote title');

  // Local unlike at the same timestamp as the server's like: tombstone wins.
  const unliked = toggleLikedSong(base, SONG_A, '2026-01-02T00:00:00.000Z');
  assert.equal(unliked.likedSongs[SONG_A.videoId], undefined);
  assert.equal(unliked.tombstones.liked[SONG_A.videoId], '2026-01-02T00:00:00.000Z');
  const noResurrection = mergeLibraries(unliked, remote, '2026-01-04T00:00:00.000Z');
  assert.equal(noResurrection.likedSongs[SONG_A.videoId], undefined);
  assert.equal(noResurrection.tombstones.liked[SONG_A.videoId], '2026-01-02T00:00:00.000Z');

  // A strictly newer like revives a previously deleted record.
  const revived = createEmptyLibrary('2026-01-05T00:00:00.000Z');
  revived.likedSongs[SONG_A.videoId] = { ...SONG_A, likedAt: '2026-01-05T00:00:00.000Z' };
  const afterRevive = mergeLibraries(unliked, revived, '2026-01-06T00:00:00.000Z');
  assert.equal(afterRevive.likedSongs[SONG_A.videoId].title, 'Song A');
  assert.equal(afterRevive.tombstones.liked[SONG_A.videoId], undefined);

  // Clearing recent history removes older entries from both sides but keeps newer ones.
  const cleared = {
    ...base,
    recentlyPlayed: [],
    tombstones: { ...base.tombstones, recent: '2026-01-04T00:00:00.000Z' },
  };
  const remoteNewer = recordRecentSong(remote, SONG_B, '2026-01-05T00:00:00.000Z');
  const mergedRecent = mergeLibraries(cleared, remoteNewer, '2026-01-06T00:00:00.000Z');
  assert.deepEqual(
    mergedRecent.recentlyPlayed.map((song) => song.videoId),
    [SONG_B.videoId],
  );
  assert.equal(mergedRecent.tombstones.recent, '2026-01-04T00:00:00.000Z');
});

test('mergeLibraries keeps newer playlist edits, deletes by tombstone, and sanitizes malformed input', () => {
  let local = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  const created = createPlaylist(local, { name: 'Mix', description: 'Local' }, '2026-01-02T00:00:00.000Z');
  local = created.library;
  const playlistId = created.playlist.id;

  let remote = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  remote.playlists = [
    {
      ...created.playlist,
      name: 'Mix',
      description: 'Remote newer',
      updatedAt: '2026-01-03T00:00:00.000Z',
    },
  ];
  let merged = mergeLibraries(local, remote, '2026-01-04T00:00:00.000Z');
  assert.equal(merged.playlists[0].description, 'Remote newer');

  // An edit made while a sync was in flight (newer local timestamp) must survive re-merging.
  const localEdit = {
    ...merged,
    playlists: [{ ...merged.playlists[0], name: 'Renamed During Sync', updatedAt: '2026-01-05T00:00:00.000Z' }],
    updatedAt: '2026-01-05T00:00:00.000Z',
  };
  const reMerged = mergeLibraries(localEdit, { ...merged, updatedAt: '2026-01-04T00:00:00.000Z' }, '2026-01-06T00:00:00.000Z');
  assert.equal(reMerged.playlists[0].name, 'Renamed During Sync');

  // A delete at the same timestamp as a remote edit wins.
  const deleted = {
    ...local,
    playlists: [],
    tombstones: {
      liked: {},
      playlists: { [playlistId]: '2026-01-03T00:00:00.000Z' },
      recent: null,
    },
    updatedAt: '2026-01-03T00:00:00.000Z',
  };
  const deletedMerge = mergeLibraries(deleted, remote, '2026-01-04T00:00:00.000Z');
  assert.equal(deletedMerge.playlists.length, 0);
  assert.equal(deletedMerge.tombstones.playlists[playlistId], '2026-01-03T00:00:00.000Z');

  // Malformed remote data is sanitized without throwing or deleting local data.
  const sanitized = mergeLibraries(local, {
    version: 999,
    likedSongs: { [SONG_B.videoId]: { videoId: SONG_B.videoId, title: 'B', likedAt: 'not-a-date' } },
    playlists: [{ id: 'bad id', name: '' }, { name: 'Valid Remote' }],
    recentlyPlayed: [{ videoId: 'bad' }, { ...SONG_C, playedAt: '2026-01-06T00:00:00.000Z' }],
    preferences: { volume: 999 },
    tombstones: { liked: { bad: 'x' }, playlists: {}, recent: 'nope' },
    updatedAt: 'garbage',
  }, '2026-01-07T00:00:00.000Z');
  assert.equal(sanitized.likedSongs[SONG_A.videoId] !== undefined, false);
  assert.equal(sanitized.likedSongs[SONG_B.videoId].title, 'B');
  assert.equal(sanitized.playlists.some((playlist) => playlist.name === 'Valid Remote'), true);
  assert.equal(sanitized.recentlyPlayed.some((song) => song.videoId === SONG_C.videoId), true);
  assert.equal(sanitized.preferences.volume, 100);
});

// ---------------------------------------------------------------------------
// Static security / schema assertions
// ---------------------------------------------------------------------------

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}

test('schema defines six RLS-protected tables and user-scoped RPCs without public grants', () => {
  const schema = readFileSync(join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  for (const table of ['profiles', 'likes', 'playlists', 'playlist_songs', 'recent_plays', 'user_preferences']) {
    assert.match(schema, new RegExp(`create table if not exists public\\.${table}\\b`, 'i'));
    assert.match(schema, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  const rlsEnabled = schema.match(/enable row level security/gi) || [];
  assert.equal(rlsEnabled.length, 6);
  assert.match(schema, /using \(\(select auth\.uid\(\)\) = user_id\)/i);
  assert.match(schema, /with check \(\(select auth\.uid\(\)\) = user_id\)/i);
  for (const policy of [
    'profiles_select_own',
    'profiles_update_own',
    'likes_owner_all',
    'playlists_owner_all',
    'playlist_songs_owner_all',
    'recent_plays_owner_all',
    'user_preferences_owner_all',
  ]) {
    assert.match(schema, new RegExp(`create policy "${policy}"`, 'i'));
  }
  assert.match(schema, /create or replace function public\.get_library\(\)[\s\S]*?security invoker/i);
  assert.match(schema, /create or replace function public\.sync_library\(p_library jsonb\)[\s\S]*?security invoker/i);
  assert.match(schema, /revoke all on function public\.get_library\(\) from public/i);
  assert.match(schema, /revoke all on function public\.sync_library\(jsonb\) from public/i);
  assert.match(schema, /grant execute on function public\.get_library\(\) to authenticated/i);
  assert.match(schema, /grant execute on function public\.sync_library\(jsonb\) to authenticated/i);
  assert.match(schema, /create trigger on_auth_user_created/i);
  assert.match(schema, /security definer\s+set search_path = public/i);
  assert.doesNotMatch(schema, /service_role/i);
  assert.doesNotMatch(schema, /using \(true\)/i);
});

test('client source never references server secrets or direct Supabase/YouTube keys', () => {
  const files = walkFiles(join(ROOT, 'src'));
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const name = relative(ROOT, file);
    assert.doesNotMatch(content, /YOUTUBE_API_KEY/, `${name} must not reference YOUTUBE_API_KEY`);
    assert.doesNotMatch(content, /SUPABASE_URL|SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE/, `${name} must not reference Supabase env vars`);
    assert.doesNotMatch(content, /VITE_(?:YOUTUBE|SUPABASE)/, `${name} must not reference VITE_ secrets`);
    assert.doesNotMatch(content, /supabase\.co/, `${name} must not hardcode a Supabase project URL`);
  }
  const envExample = readFileSync(join(ROOT, '.env.example'), 'utf8');
  assert.doesNotMatch(envExample, /^(VITE_[A-Z0-9_]+)=/m);
  assert.match(envExample, /^SUPABASE_URL=/m);
  assert.match(envExample, /^SUPABASE_ANON_KEY=/m);
  assert.match(envExample, /^APP_ORIGIN=/m);
});
