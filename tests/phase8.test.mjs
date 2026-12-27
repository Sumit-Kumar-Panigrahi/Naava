import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAuthHandlers } from '../server/auth.js';
import { resendSignupOtp, signupAccount, verifySignupOtp } from '../src/lib/cloud.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV = {
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key-for-unit-tests-1234567890',
  APP_ORIGIN: 'https://naava-eta.vercel.app',
};
const TITLE = 'NAAVA – Discover Music Beyond the Sound';
const DESCRIPTION =
  'Discover music, explore trending songs, find new artists and enjoy your favourite tracks with NAAVA. Beyond the Sound.';
const CANONICAL = 'https://naava-eta.vercel.app/';
const OG_IMAGE = 'https://naava-eta.vercel.app/brand/naava-logo-square.jpg';
const ACCESS = 'verified-access-token-for-tests';
const REFRESH = 'verified-refresh-token-for-tests';
const USER = {
  id: 'user-456',
  email: 'Listener@Example.com',
  user_metadata: { full_name: '  Test   Listener  ' },
  private_field: 'must-not-leak',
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

function verifySession(overrides = {}) {
  return {
    access_token: ACCESS,
    refresh_token: REFRESH,
    expires_in: 7200,
    user: USER,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Server-side OTP verification
// ---------------------------------------------------------------------------

test('OTP verification validates input and configuration before calling Supabase', async () => {
  const unconfigured = createAuthHandlers({ env: {}, logger: SILENT_LOGGER });
  const unavailable = await invoke(unconfigured.verifyOtp, {
    method: 'POST',
    body: { email: 'listener@example.com', token: '123456' },
  });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body.error.code, 'CONFIGURATION_ERROR');

  const calls = [];
  const { fetchImpl } = makeUpstream(async () => jsonResponse(verifySession()), { calls });
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const wrongMethod = await invoke(handlers.verifyOtp);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, 'POST');

  const crossOrigin = await invoke(handlers.verifyOtp, {
    method: 'POST',
    headers: { origin: 'https://attacker.example' },
    body: { email: 'listener@example.com', token: '123456' },
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.body.error.code, 'CROSS_ORIGIN_REQUEST');

  const wrongType = await invoke(handlers.verifyOtp, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    rawBody: JSON.stringify({ email: 'listener@example.com', token: '123456' }),
  });
  assert.equal(wrongType.status, 415);

  const extraField = await invoke(handlers.verifyOtp, {
    method: 'POST',
    body: { email: 'listener@example.com', token: '123456', type: 'recovery' },
  });
  assert.equal(extraField.status, 400);
  assert.equal(extraField.body.error.code, 'INVALID_BODY');

  const badEmail = await invoke(handlers.verifyOtp, {
    method: 'POST',
    body: { email: 'not-an-email', token: '123456' },
  });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.body.error.code, 'INVALID_EMAIL');

  for (const token of ['12345', '1234567', '12345a', '', null]) {
    const badToken = await invoke(handlers.verifyOtp, {
      method: 'POST',
      body: { email: 'listener@example.com', token },
    });
    assert.equal(badToken.status, 400);
    assert.equal(badToken.body.error.code, 'INVALID_OTP');
  }
  assert.equal(calls.length, 0);
});

test('OTP verification exchanges the code server-side and sets the existing secure session cookies', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(
    async () => jsonResponse(verifySession()),
    { calls },
  );
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const result = await invoke(handlers.verifyOtp, {
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https', origin: 'http://localhost:5173' },
    body: { email: '  Listener@Example.com ', token: ' 654321 ' },
  });

  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    configured: true,
    user: { id: 'user-456', email: 'listener@example.com', displayName: 'Test Listener' },
  });
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.headers['x-robots-tag'], 'noindex, nofollow');
  assert.ok(!result.rawBody.includes(ACCESS));
  assert.ok(!result.rawBody.includes(REFRESH));
  assert.ok(!result.rawBody.includes('must-not-leak'));

  const cookies = result.headers['set-cookie'];
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((cookie) => cookie.includes('HttpOnly')));
  assert.ok(cookies.every((cookie) => cookie.includes('SameSite=Lax')));
  assert.ok(cookies.every((cookie) => cookie.includes('Secure')));
  assert.ok(cookies[0].startsWith(`naava_at=${ACCESS}`));
  assert.ok(cookies[1].startsWith(`naava_rt=${REFRESH}`));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.pathname, '/auth/v1/verify');
  assert.equal(calls[0].headers.apikey, ENV.SUPABASE_ANON_KEY);
  assert.deepEqual(calls[0].body, {
    type: 'signup',
    email: 'listener@example.com',
    token: '654321',
  });
});

test('OTP verification handles invalid, expired, used, rate-limited, and unavailable responses', async () => {
  async function verifyWith(upstreamResult) {
    const { fetchImpl } = makeUpstream(async () => upstreamResult);
    const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });
    return invoke(handlers.verifyOtp, {
      method: 'POST',
      body: { email: 'listener@example.com', token: '123456' },
    });
  }

  const invalid = await verifyWith(
    jsonResponse({ error_code: 'invalid_otp', msg: 'Invalid OTP' }, { ok: false, status: 403 }),
  );
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'INVALID_OTP');

  const genericInvalid = await verifyWith(
    jsonResponse({ msg: 'Token has expired or is invalid' }, { ok: false, status: 403 }),
  );
  assert.equal(genericInvalid.status, 410);
  assert.equal(genericInvalid.body.error.code, 'OTP_EXPIRED');

  const expired = await verifyWith(
    jsonResponse({ error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, { ok: false, status: 403 }),
  );
  assert.equal(expired.status, 410);
  assert.equal(expired.body.error.code, 'OTP_EXPIRED');

  const used = await verifyWith(
    jsonResponse({ error_code: 'otp_already_used', msg: 'Token has already been used' }, { ok: false, status: 422 }),
  );
  assert.equal(used.status, 410);
  assert.equal(used.body.error.code, 'OTP_ALREADY_USED');

  const upstreamRate = await verifyWith(
    jsonResponse({ msg: 'rate limit exceeded' }, { ok: false, status: 429 }),
  );
  assert.equal(upstreamRate.status, 429);
  assert.equal(upstreamRate.body.error.code, 'RATE_LIMITED');

  const upstreamDown = await verifyWith(new Error('socket failure'));
  assert.equal(upstreamDown.status, 502);
  assert.equal(upstreamDown.body.error.code, 'AUTH_UNAVAILABLE');

  const malformed = await verifyWith(
    jsonResponse({ access_token: '', refresh_token: '', user: USER }),
  );
  assert.equal(malformed.status, 502);
  assert.equal(malformed.body.error.code, 'INVALID_AUTH_RESPONSE');
  assert.equal(malformed.headers['set-cookie'], undefined);
});

test('OTP verification is rate limited per client', async () => {
  let calls = 0;
  const handlers = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    rateLimitMax: 1,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse(verifySession());
    },
  });
  const first = await invoke(handlers.verifyOtp, {
    method: 'POST',
    body: { email: 'listener@example.com', token: '123456' },
  });
  assert.equal(first.status, 200);
  const second = await invoke(handlers.verifyOtp, {
    method: 'POST',
    body: { email: 'listener@example.com', token: '123456' },
  });
  assert.equal(second.status, 429);
  assert.equal(second.body.error.code, 'RATE_LIMITED');
  assert.ok(Number(second.headers['retry-after']) >= 1);
  assert.equal(calls, 1);
});

// ---------------------------------------------------------------------------
// Resend, cooldown, and duplicate signup prevention
// ---------------------------------------------------------------------------

test('resend OTP validates input and calls the supported Supabase resend endpoint', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(
    async (call) => {
      if (call.url.pathname === '/auth/v1/resend') return jsonResponse({});
      return jsonResponse({}, { ok: false, status: 500 });
    },
    { calls },
  );
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const extraField = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'listener@example.com', token: '123456' },
  });
  assert.equal(extraField.status, 400);

  const badEmail = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'invalid' },
  });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.body.error.code, 'INVALID_EMAIL');

  const result = await invoke(handlers.resendOtp, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173' },
    body: { email: 'Listener@Example.com' },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    configured: true,
    message: 'If this email is awaiting verification, a new 6-digit code has been sent.',
  });
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.headers['set-cookie'], undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.pathname, '/auth/v1/resend');
  assert.deepEqual(calls[0].body, { type: 'signup', email: 'listener@example.com' });
  assert.equal(calls[0].headers.apikey, ENV.SUPABASE_ANON_KEY);
});

test('resend OTP enforces a server-side cooldown and generic account-safe responses', async () => {
  let clock = Date.UTC(2026, 0, 1, 0, 0, 0);
  const calls = [];
  const { fetchImpl } = makeUpstream(
    async (call) => {
      if (call.url.pathname === '/auth/v1/signup') {
        return jsonResponse({ user: USER, session: null });
      }
      if (call.url.pathname === '/auth/v1/resend') return jsonResponse({});
      return jsonResponse({}, { ok: false, status: 500 });
    },
    { calls },
  );
  const handlers = createAuthHandlers({
    env: ENV,
    fetchImpl,
    logger: SILENT_LOGGER,
    now: () => clock,
  });

  const signup = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: 'Test Listener', email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(signup.status, 200);
  assert.deepEqual(signup.body, {
    configured: true,
    user: null,
    requiresEmailConfirmation: true,
  });
  assert.equal(calls.length, 1);

  const immediateResend = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'listener@example.com' },
  });
  assert.equal(immediateResend.status, 429);
  assert.equal(immediateResend.body.error.code, 'RATE_LIMITED');
  assert.equal(Number(immediateResend.headers['retry-after']), 60);
  assert.equal(calls.length, 1);

  clock += 61 * 1000;
  const allowed = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'listener@example.com' },
  });
  assert.equal(allowed.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url.pathname, '/auth/v1/resend');

  const repeated = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'listener@example.com' },
  });
  assert.equal(repeated.status, 429);
  assert.equal(calls.length, 2);

  const upstreamMissing = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    now: () => clock,
    fetchImpl: async () => jsonResponse({ msg: 'User not found' }, { ok: false, status: 422 }),
  });
  const hidden = await invoke(upstreamMissing.resendOtp, {
    method: 'POST',
    body: { email: 'unknown@example.com' },
  });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.body.message, 'If this email is awaiting verification, a new 6-digit code has been sent.');

  const upstreamError = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    now: () => clock,
    fetchImpl: async () => jsonResponse({}, { ok: false, status: 503 }),
  });
  const unavailable = await invoke(upstreamError.resendOtp, {
    method: 'POST',
    body: { email: 'other@example.com' },
  });
  assert.equal(unavailable.status, 502);
  assert.equal(unavailable.body.error.code, 'AUTH_UNAVAILABLE');
});

test('resend OTP rate limits requests per IP across different emails', async () => {
  let calls = 0;
  const handlers = createAuthHandlers({
    env: ENV,
    logger: SILENT_LOGGER,
    resendRateLimitMax: 1,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({});
    },
  });
  const first = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'first@example.com' },
  });
  assert.equal(first.status, 200);
  const second = await invoke(handlers.resendOtp, {
    method: 'POST',
    body: { email: 'second@example.com' },
  });
  assert.equal(second.status, 429);
  assert.equal(second.body.error.code, 'RATE_LIMITED');
  assert.equal(calls, 1);
});

test('signup rejects Supabase obfuscated duplicate-email responses without issuing a fake OTP flow', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(
    async (call) => {
      if (call.body.email === 'duplicate@example.com') {
        return jsonResponse({
          user: { ...USER, email: 'duplicate@example.com', identities: [] },
          session: null,
        });
      }
      return jsonResponse({
        user: { ...USER, email: call.body.email, identities: [{ id: 'identity-1' }] },
        session: null,
      });
    },
    { calls },
  );
  const handlers = createAuthHandlers({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const duplicate = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: 'Duplicate Listener', email: 'duplicate@example.com', password: 'password123' },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'EMAIL_IN_USE');
  assert.equal(duplicate.headers['set-cookie'], undefined);

  const confirmation = await invoke(handlers.signup, {
    method: 'POST',
    body: { fullName: 'Fresh Listener', email: 'fresh@example.com', password: 'password123' },
  });
  assert.equal(confirmation.status, 200);
  assert.deepEqual(confirmation.body, {
    configured: true,
    user: null,
    requiresEmailConfirmation: true,
  });
  assert.equal(calls.length, 2);
});

// ---------------------------------------------------------------------------
// Client auth helpers for OTP
// ---------------------------------------------------------------------------

test('client OTP helpers call same-origin endpoints and preserve safe error states', async () => {
  const seen = [];
  const fetchImpl = async (path, init) => {
    seen.push({ path, init });
    if (path === '/api/auth/signup') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () =>
          JSON.stringify({ configured: true, user: null, requiresEmailConfirmation: true }),
      };
    }
    if (path === '/api/auth/verify-otp') {
      if (JSON.parse(init.body).token === '000000') {
        return {
          ok: false,
          status: 410,
          headers: { get: () => 'application/json' },
          text: async () =>
            JSON.stringify({
              error: { code: 'OTP_EXPIRED', message: 'This verification code has expired. Request a new code.' },
            }),
        };
      }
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
    if (path === '/api/auth/resend-otp') {
      if (JSON.parse(init.body).email === 'limited@example.com') {
        return {
          ok: false,
          status: 429,
          headers: { get: () => 'application/json' },
          text: async () =>
            JSON.stringify({
              error: { code: 'RATE_LIMITED', message: 'Please wait 60 seconds before requesting another code.' },
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () =>
          JSON.stringify({
            configured: true,
            message: 'If this email is awaiting verification, a new 6-digit code has been sent.',
          }),
      };
    }
    throw new Error(`unexpected ${path}`);
  };

  assert.deepEqual(
    await signupAccount({ fullName: 'A', email: 'a@example.com', password: 'password123' }, { fetchImpl }),
    { ok: true, user: null, requiresEmailConfirmation: true },
  );

  const verified = await verifySignupOtp({ email: 'a@example.com', token: '123456' }, { fetchImpl });
  assert.deepEqual(verified, {
    ok: true,
    user: { id: 'user-1', email: 'a@example.com', displayName: 'A' },
  });
  const verifyCall = seen.find((entry) => entry.path === '/api/auth/verify-otp');
  assert.equal(verifyCall.init.method, 'POST');
  assert.equal(verifyCall.init.credentials, 'same-origin');
  assert.equal(verifyCall.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(verifyCall.init.body), { email: 'a@example.com', token: '123456' });

  const expired = await verifySignupOtp({ email: 'a@example.com', token: '000000' }, { fetchImpl });
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 410);
  assert.equal(expired.code, 'OTP_EXPIRED');
  assert.equal(expired.error, 'This verification code has expired. Request a new code.');

  const resent = await resendSignupOtp({ email: 'a@example.com' }, { fetchImpl });
  assert.deepEqual(resent, {
    ok: true,
    message: 'If this email is awaiting verification, a new 6-digit code has been sent.',
  });

  const limited = await resendSignupOtp({ email: 'limited@example.com' }, { fetchImpl });
  assert.equal(limited.ok, false);
  assert.equal(limited.status, 429);
  assert.equal(limited.error, 'Please wait 60 seconds before requesting another code.');
});

// ---------------------------------------------------------------------------
// SEO, branding, and static asset verification
// ---------------------------------------------------------------------------

function parseAttributes(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([a-zA-Z][\w:-]*)\s*=\s*"([^"]*)"/g)) {
    attrs[match[1].toLowerCase()] = match[2];
  }
  return attrs;
}

function readTagAttributes(html, tagName) {
  return [...html.matchAll(new RegExp(`<${tagName}\\b[^>]*>`, 'gi'))].map((match) =>
    parseAttributes(match[0]),
  );
}

function jpegDimensions(buffer) {
  assert.equal(buffer[0], 0xff);
  assert.equal(buffer[1], 0xd8);
  let offset = 2;
  const sofMarkers = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (sofMarkers.has(marker)) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  throw new Error('JPEG dimensions not found');
}

function pngDimensions(buffer) {
  assert.equal(buffer.toString('hex', 0, 8), '89504e470d0a1a0a');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function webpDimensions(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (fourcc === 'VP8X') {
      return {
        width: 1 + buffer.readUIntLE(data + 4, 3),
        height: 1 + buffer.readUIntLE(data + 7, 3),
      };
    }
    if (fourcc === 'VP8L') {
      const bits = buffer.readUInt32LE(data + 1);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (fourcc === 'VP8 ') {
      return {
        width: buffer.readUInt16LE(data + 6) & 0x3fff,
        height: buffer.readUInt16LE(data + 8) & 0x3fff,
      };
    }
    offset = data + size + (size % 2);
  }
  throw new Error('WebP dimensions not found');
}

test('index.html contains the exact SEO, Open Graph, Twitter, canonical, and indexing metadata', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1];
  assert.equal(title, TITLE);

  const metas = readTagAttributes(html, 'meta');
  const named = (name) => metas.find((meta) => meta.name === name);
  const property = (key) => metas.find((meta) => meta.property === key);

  assert.equal(named('description')?.content, DESCRIPTION);
  assert.equal(named('robots')?.content, 'index, follow, max-image-preview:large');
  assert.equal(property('og:type')?.content, 'website');
  assert.equal(property('og:site_name')?.content, 'NAAVA');
  assert.equal(property('og:title')?.content, TITLE);
  assert.equal(property('og:description')?.content, DESCRIPTION);
  assert.equal(property('og:url')?.content, CANONICAL);
  assert.equal(property('og:image')?.content, OG_IMAGE);
  assert.equal(property('og:image:width')?.content, '1254');
  assert.equal(property('og:image:height')?.content, '1254');
  assert.ok(property('og:image:alt')?.content.includes('NAAVA'));

  assert.equal(named('twitter:card')?.content, 'summary');
  assert.equal(named('twitter:title')?.content, TITLE);
  assert.equal(named('twitter:description')?.content, DESCRIPTION);
  assert.equal(named('twitter:image')?.content, OG_IMAGE);
  assert.ok(named('twitter:image:alt')?.content.includes('NAAVA'));

  const links = readTagAttributes(html, 'link');
  assert.equal(links.find((link) => link.rel === 'canonical')?.href, CANONICAL);
  assert.equal(links.find((link) => link.rel === 'manifest')?.href, '/site.webmanifest');
  assert.equal(links.find((link) => link.rel === 'icon' && link.sizes === 'any')?.href, '/favicon.ico');
  assert.equal(
    links.find((link) => link.rel === 'apple-touch-icon')?.href,
    '/brand/naava-apple-touch-icon.png',
  );

  const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i)?.[1];
  assert.ok(jsonLd, 'JSON-LD structured data missing');
  const structured = JSON.parse(jsonLd);
  assert.equal(structured['@context'], 'https://schema.org');
  assert.equal(structured['@type'], 'WebSite');
  assert.equal(structured.name, 'NAAVA');
  assert.equal(structured.url, CANONICAL);
  assert.equal(structured.description, DESCRIPTION);
  assert.equal(structured.inLanguage, 'en');
  assert.equal(structured.aggregateRating, undefined);
  assert.equal(structured.address, undefined);
  assert.equal(structured.sameAs, undefined);

  // The exact strings use the en dash (U+2013), not a hyphen or em dash.
  assert.ok(TITLE.includes('\u2013'));
  assert.ok(!html.includes('Naava — Beyond the Sound'));
  assert.ok(!html.includes('/favicon.svg'));
});

test('brand assets, favicon, icons, manifest, sitemap, and robots files are valid', () => {
  const brand = join(ROOT, 'public', 'brand');
  const fullOriginal = readFileSync(join(brand, 'naava-logo-full.jpg'));
  const squareOriginal = readFileSync(join(brand, 'naava-logo-square.jpg'));
  assert.deepEqual(jpegDimensions(fullOriginal), { width: 2000, height: 702 });
  assert.deepEqual(jpegDimensions(squareOriginal), { width: 1254, height: 1254 });

  const webLogo = readFileSync(join(brand, 'naava-logo-full.webp'));
  const webLogoSize = webpDimensions(webLogo);
  assert.equal(webLogoSize.width, 1000);
  assert.equal(webLogoSize.height, 351);
  assert.ok(
    Math.abs(webLogoSize.width / webLogoSize.height - 2000 / 702) < 0.002,
    'full logo must preserve its original aspect ratio',
  );
  const emailLogoSize = pngDimensions(readFileSync(join(brand, 'naava-logo-email.png')));
  assert.deepEqual(emailLogoSize, { width: 600, height: 211 });
  assert.ok(
    Math.abs(emailLogoSize.width / emailLogoSize.height - 2000 / 702) < 0.01,
    'email logo must preserve the full horizontal logo aspect ratio without cropping',
  );

  const og = readFileSync(join(brand, 'naava-og-image.jpg'));
  assert.deepEqual(jpegDimensions(og), { width: 1200, height: 630 });
  assert.ok(og.length > 20_000, 'social preview image should be a complete rendered image');

  const iconSizes = [
    ['naava-icon-16.png', 16],
    ['naava-icon-32.png', 32],
    ['naava-icon-48.png', 48],
    ['naava-apple-touch-icon.png', 180],
    ['naava-icon-192.png', 192],
    ['naava-icon-512.png', 512],
  ];
  for (const [file, size] of iconSizes) {
    assert.deepEqual(pngDimensions(readFileSync(join(brand, file))), {
      width: size,
      height: size,
    });
  }

  const favicon = readFileSync(join(ROOT, 'public', 'favicon.ico'));
  assert.deepEqual([...favicon.subarray(0, 4)], [0, 0, 1, 0]);
  assert.ok(favicon.length > 1000);
  assert.equal(existsSync(join(ROOT, 'public', 'favicon.svg')), false);

  const manifest = JSON.parse(readFileSync(join(ROOT, 'public', 'site.webmanifest'), 'utf8'));
  assert.equal(manifest.name, TITLE);
  assert.equal(manifest.description, DESCRIPTION);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.theme_color, '#060608');
  assert.deepEqual(
    manifest.icons.map((icon) => [icon.src, icon.sizes]),
    [
      ['/brand/naava-icon-192.png', '192x192'],
      ['/brand/naava-icon-512.png', '512x512'],
    ],
  );

  const robots = readFileSync(join(ROOT, 'public', 'robots.txt'), 'utf8');
  assert.match(robots, /^User-agent:\s*\*/m);
  assert.match(robots, /^Allow:\s*\/$/m);
  assert.match(robots, /^Disallow:\s*\/api\/$/m);
  assert.match(robots, /^Sitemap:\s*https:\/\/naava-eta\.vercel\.app\/sitemap\.xml$/m);

  const sitemap = readFileSync(join(ROOT, 'public', 'sitemap.xml'), 'utf8');
  const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(locations, [CANONICAL]);
  assert.ok(!sitemap.includes('naava.example'));
});

test('visible brand identity uses the full horizontal logo with accessible responsive sizing', () => {
  const sidebar = readFileSync(join(ROOT, 'src', 'components', 'Sidebar.jsx'), 'utf8');
  const footer = readFileSync(join(ROOT, 'src', 'components', 'Footer.jsx'), 'utf8');
  for (const source of [sidebar, footer]) {
    assert.ok(source.includes('src="/brand/naava-logo-full.webp"'));
    assert.ok(source.includes('alt="NAAVA — Beyond the Sound"'));
    assert.ok(source.includes('width="1000"'));
    assert.ok(source.includes('height="351"'));
    assert.ok(source.includes('h-auto w-full'));
  }
  assert.ok(sidebar.includes('max-w-[200px]'));
  assert.ok(footer.includes('max-w-[420px]'));
  assert.ok(!sidebar.includes('<Music'));
  assert.ok(!footer.includes('<Music'));
});

test('authentication email templates and setup notes match the required design and security requirements', () => {
  const dir = join(ROOT, 'supabase', 'email-templates');
  const verifyHtml = readFileSync(join(dir, 'verify-email.html'), 'utf8');
  const verifyText = readFileSync(join(dir, 'verify-email.txt'), 'utf8');
  const resetHtml = readFileSync(join(dir, 'password-reset.html'), 'utf8');
  const resetText = readFileSync(join(dir, 'password-reset.txt'), 'utf8');
  const changedHtml = readFileSync(join(dir, 'password-changed.html'), 'utf8');
  const changedText = readFileSync(join(dir, 'password-changed.txt'), 'utf8');
  const readme = readFileSync(join(dir, 'README.md'), 'utf8');

  const logoUrl = 'https://naava-eta.vercel.app/brand/naava-logo-email.png';
  const footer =
    'This is an automated message from NAAVA Account Services. Please do not reply to this email.';

  assert.ok(verifyHtml.includes('<title>Verify your NAAVA email address</title>'));
  assert.ok(verifyHtml.includes('Email Verification'));
  assert.ok(verifyHtml.includes('To complete your account registration, enter the verification code below.'));
  assert.ok(verifyHtml.includes('{{ .Token }}'));
  assert.ok(!verifyHtml.includes('{{ .ConfirmationURL }}'));
  assert.equal(verifyHtml.split('{{ .Token }}').length - 1, 1);
  assert.ok(verifyHtml.includes('This code expires in 10 minutes.'));
  assert.ok(verifyHtml.includes('Enter this code in NAAVA to verify your email address.'));
  assert.ok(verifyHtml.includes('Never share this code with anyone.'));
  assert.ok(verifyHtml.includes(footer));
  assert.ok(verifyHtml.includes(logoUrl));
  assert.ok(verifyHtml.includes('@media only screen and (max-width: 620px)'));
  assert.ok(verifyHtml.includes('background-color: #ffffff'));
  assert.ok(verifyHtml.includes('background-color: #08080d'));
  assert.ok(verifyHtml.includes('role="presentation"'));

  assert.ok(verifyText.includes('{{ .Token }}'));
  assert.ok(verifyText.includes('This code expires in 10 minutes.'));
  assert.ok(verifyText.includes('Never share this code with anyone.'));
  assert.ok(verifyText.includes(footer));
  assert.ok(!verifyText.includes('Subject:'));
  assert.ok(!verifyText.includes('Preheader:'));

  assert.ok(resetHtml.includes('<title>Reset your NAAVA password</title>'));
  assert.ok(resetHtml.includes('Password Reset Request'));
  assert.ok(resetHtml.includes('{{ .ConfirmationURL }}'));
  assert.ok(!resetHtml.includes('{{ .Token }}'));
  assert.ok(resetHtml.includes('expires in 10 minutes'));
  assert.ok(resetHtml.includes('Security warning:'));
  assert.ok(resetHtml.includes(footer));
  assert.ok(resetHtml.includes(logoUrl));
  assert.ok(resetText.includes('{{ .ConfirmationURL }}'));
  assert.ok(resetText.includes('expires in 10 minutes'));
  assert.ok(!resetText.includes('Subject:'));

  assert.ok(changedHtml.includes('<title>Your NAAVA password has been changed</title>'));
  assert.ok(changedHtml.includes('Password Change Confirmation'));
  assert.ok(changedHtml.includes('successfully changed'));
  assert.ok(changedHtml.includes('If you did not make this change'));
  assert.ok(changedHtml.includes('https://naava-eta.vercel.app/'));
  assert.ok(changedHtml.includes(footer));
  assert.ok(changedHtml.includes(logoUrl));
  assert.ok(changedText.includes('successfully changed'));
  assert.ok(!changedText.includes('Subject:'));
  assert.ok(!changedText.includes('{{ .'));

  for (const [name, source] of [
    ['verify-email.html', verifyHtml],
    ['password-reset.html', resetHtml],
    ['password-changed.html', changedHtml],
  ]) {
    assert.ok(
      source.includes(`src="${logoUrl}"`),
      `${name} must use the absolute public NAAVA email logo URL`,
    );
    assert.ok(
      !/src\s*=\s*["'](?:data:|file:|\/|\.{1,2}[\\/]|[A-Za-z]:[\\/])/i.test(source),
      `${name} must not use a local or embedded logo source`,
    );
    assert.ok(!source.includes('base64,'), `${name} must not base64-embed the logo`);
  }

  for (const source of [verifyHtml, resetHtml, changedHtml]) {
    assert.ok(!/(supabase|service_role|anon[_-]?key|password\s*[:=])/i.test(source));
  }

  assert.ok(readme.includes('Verify your NAAVA email address'));
  assert.ok(readme.includes('Reset your NAAVA password'));
  assert.ok(readme.includes('Your NAAVA password has been changed'));
  assert.ok(readme.includes('Email OTP length') && readme.includes('**6**'));
  assert.ok(readme.includes('**600 seconds**') && readme.includes('10 minutes'));
  assert.ok(!readme.includes('3600 seconds'));
  assert.ok(readme.includes('SPF') && readme.includes('DKIM') && readme.includes('DMARC'));
  assert.ok(readme.includes('No production email delivery or provider-side configuration was performed or verified'));
  assert.ok(readme.includes('do not use an unverified'));
});

test('OTP code and tokens are never stored in browser storage and new routes are mounted', () => {
  const sourceFiles = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (full.endsWith('.js') || full.endsWith('.jsx')) sourceFiles.push(full);
    }
  };
  walk(join(ROOT, 'src'));

  for (const file of sourceFiles) {
    const source = readFileSync(file, 'utf8');
    assert.ok(
      !/(localStorage|sessionStorage)[^\n]*(otp|one[-_ ]?time|access_token|refresh_token|\.Token)/i.test(source),
      `${file} must not persist OTPs or auth tokens in browser storage`,
    );
  }

  const cloud = readFileSync(join(ROOT, 'src', 'lib', 'cloud.js'), 'utf8');
  assert.ok(cloud.includes('/api/auth/verify-otp'));
  assert.ok(cloud.includes('/api/auth/resend-otp'));
  assert.ok(!cloud.includes('localStorage'));
  assert.ok(!cloud.includes('service_role'));

  const vite = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  assert.ok(vite.includes("'/api/auth/verify-otp', handler: authHandlers.verifyOtp"));
  assert.ok(vite.includes("'/api/auth/resend-otp', handler: authHandlers.resendOtp"));
  assert.ok(existsSync(join(ROOT, 'api', 'auth.js')));

  const authRoute = readFileSync(join(ROOT, 'api', 'auth.js'), 'utf8');
  assert.ok(authRoute.includes("'verify-otp': 'verifyOtp'"));
  assert.ok(authRoute.includes("'resend-otp': 'resendOtp'"));

  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  for (const action of ['verify-otp', 'resend-otp']) {
    assert.ok(
      vercel.rewrites.some(
        (rewrite) =>
          rewrite.source === `/api/auth/${action}` &&
          rewrite.destination === `/api/auth?__naava_route=${action}`,
      ),
      `vercel.json should rewrite /api/auth/${action} to the shared auth function`,
    );
  }

  const modals = readFileSync(join(ROOT, 'src', 'components', 'AccountModals.jsx'), 'utf8');
  assert.ok(modals.includes('Verify Your Email'));
  assert.ok(modals.includes('Resend code'));
  assert.ok(modals.includes('6-digit verification code'));
  assert.ok(modals.includes('Email Verified'));
  assert.ok(modals.includes('autoComplete="one-time-code"'));
  assert.ok(modals.includes('The code expires in 10 minutes.'));
  assert.ok(!modals.includes('Check Your Email'));
  assert.ok(!modals.includes('confirmation link'));
});
