import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AUTH_ROUTE_ACTIONS,
  createAuthRouteHandler,
} from '../api/auth.js';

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
  user_metadata: { full_name: '  Test   Listener  ' },
  extra_private_field: 'must-not-leak',
};
const SILENT_LOGGER = { warn() {}, error() {} };

const EXPECTED_AUTH_ROUTES = [
  '/api/auth/session',
  '/api/auth/login',
  '/api/auth/signup',
  '/api/auth/verify-otp',
  '/api/auth/resend-otp',
  '/api/auth/logout',
  '/api/auth/recover',
  '/api/auth/password',
  '/api/auth/google',
  '/api/auth/callback',
];

const EXPECTED_FUNCTIONS = [
  'api/artist.js',
  'api/auth.js',
  'api/guest-plays.js',
  'api/search.js',
  'api/sync.js',
];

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
    const result = await handler(call);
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

function cookieList(headers) {
  const value = headers['set-cookie'];
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function parseCookieValue(cookie, name) {
  if (!cookie.startsWith(`${name}=`)) return '';
  const match = /^[^=]+=([^;]*)/.exec(cookie);
  return match ? decodeURIComponent(match[1]) : '';
}

function deployableApiFiles(dir = join(ROOT, 'api')) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      if (entry.startsWith('_') || entry.startsWith('.')) continue;
      const full = join(current, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.endsWith('.d.ts')) continue;
      if (!/\.(?:js|mjs|cjs|ts|tsx|jsx)$/.test(entry)) continue;
      files.push(relative(ROOT, full).replaceAll('\\', '/'));
    }
  };
  walk(dir);
  return files.sort();
}

test('serverless layout keeps deployable functions within the Hobby limit with helpers outside api/', async () => {
  const files = deployableApiFiles();
  assert.deepEqual(files, EXPECTED_FUNCTIONS);
  assert.ok(files.length <= 12);
  assert.equal(files.length, 5);

  assert.equal(existsSync(join(ROOT, 'api', 'auth')), false);
  assert.equal(existsSync(join(ROOT, 'api', '_lib')), false);
  for (const helper of ['auth.js', 'http.js', 'supabase.js', 'sync.js']) {
    assert.ok(existsSync(join(ROOT, 'server', helper)), `server/${helper} should hold shared helper code`);
  }

  for (const file of EXPECTED_FUNCTIONS) {
    const module = await import(new URL(`../${file}`, import.meta.url));
    assert.equal(typeof module.default, 'function', `${file} should export a default function handler`);
  }

  const apiSources = files.map((file) => readFileSync(join(ROOT, file), 'utf8')).join('\n');
  assert.ok(!apiSources.includes("from './_lib/"));
  assert.ok(!apiSources.includes("from '../_lib/"));
  assert.ok(!apiSources.includes('from \'../../api/_lib/'));
});

test('vercel.json maps every auth endpoint explicitly without a catch-all route', () => {
  const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  assert.ok(Array.isArray(config.rewrites));
  assert.equal(config.rewrites.length, EXPECTED_AUTH_ROUTES.length);

  const bySource = new Map();
  for (const rewrite of config.rewrites) {
    assert.ok(!bySource.has(rewrite.source), `duplicate rewrite for ${rewrite.source}`);
    bySource.set(rewrite.source, rewrite.destination);
    assert.ok(!rewrite.source.includes('*') && !rewrite.source.includes(':'), 'rewrites must be exact paths');
    assert.match(rewrite.source, /^\/api\/auth\/[a-z-]+$/);
    assert.match(rewrite.destination, /^\/api\/auth\?__naava_route=[a-z-]+$/);
  }

  for (const route of EXPECTED_AUTH_ROUTES) {
    const action = route.slice('/api/auth/'.length);
    assert.equal(bySource.get(route), `/api/auth?__naava_route=${action}`);
    assert.equal(typeof AUTH_ROUTE_ACTIONS[action], 'string');
  }

  // Non-auth endpoints keep their direct three-deployable-file routes.
  for (const route of ['/api/search', '/api/artist', '/api/sync', '/api/guest-plays']) {
    assert.equal(bySource.has(route), false);
  }
});

test('shared auth function dispatches every route, method, URL, and header unchanged', async () => {
  const calls = [];
  const stubHandlers = {};
  for (const handlerName of Object.values(AUTH_ROUTE_ACTIONS)) {
    stubHandlers[handlerName] = async (req, res) => {
      calls.push({
        handlerName,
        method: req.method,
        url: req.url,
        header: req.headers['x-route-test'],
      });
      res.statusCode = 204;
      res.end();
    };
  }
  const handler = createAuthRouteHandler({ handlers: stubHandlers });

  for (const [index, [routeName, handlerName]] of Object.entries(AUTH_ROUTE_ACTIONS).entries()) {
    const method = index % 2 === 0 ? 'GET' : 'POST';
    const rewrittenUrl = `/api/auth?__naava_route=${routeName}&keep=1`;
    const directPathUrl = `/api/auth/${routeName}?keep=2`;
    const vercelRewriteUrl = `/api/auth/${routeName}?__naava_route=${routeName}&keep=3`;

    const rewritten = await invoke(handler, {
      method,
      url: rewrittenUrl,
      headers: { 'x-route-test': routeName },
    });
    assert.equal(rewritten.status, 204);
    assert.deepEqual(calls.at(-1), {
      handlerName,
      method,
      url: rewrittenUrl,
      header: routeName,
    });

    const directPath = await invoke(handler, {
      method,
      url: directPathUrl,
      headers: { 'x-route-test': `${routeName}-path` },
    });
    assert.equal(directPath.status, 204);
    assert.deepEqual(calls.at(-1), {
      handlerName,
      method,
      url: directPathUrl,
      header: `${routeName}-path`,
    });

    const vercelRewrite = await invoke(handler, {
      method,
      url: vercelRewriteUrl,
      headers: { 'x-route-test': `${routeName}-vercel` },
    });
    assert.equal(vercelRewrite.status, 204);
    assert.deepEqual(calls.at(-1), {
      handlerName,
      method,
      url: vercelRewriteUrl,
      header: `${routeName}-vercel`,
    });
  }
  assert.equal(calls.length, EXPECTED_AUTH_ROUTES.length * 3);
});

test('shared auth function rejects missing, unknown, ambiguous, and duplicate routes with 404', async () => {
  let calls = 0;
  const handler = createAuthRouteHandler({
    handlers: new Proxy(
      {},
      {
        get() {
          return async (req, res) => {
            calls += 1;
            res.end('unexpected');
          };
        },
      },
    ),
  });

  const invalidUrls = [
    '/api/auth',
    '/api/auth?__naava_route=',
    '/api/auth?__naava_route=unknown',
    '/api/auth/unknown',
    '/api/auth/session/extra',
    '/api/auth/session?__naava_route=logout',
    '/api/auth/session?__naava_route=',
    '/api/auth/session?__naava_route=session&__naava_route=session',
    '/api/auth?__naava_route=session&__naava_route=logout',
    '/api/auth?__naava_route=constructor',
    '/api/auth?__naava_route=__proto__',
  ];
  for (const url of invalidUrls) {
    const response = await invoke(handler, { url });
    assert.equal(response.status, 404, `${url} should be rejected`);
    assert.equal(response.body?.error?.code, 'NOT_FOUND');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['x-robots-tag'], 'noindex, nofollow');
  }
  assert.equal(calls, 0);

  const broken = createAuthRouteHandler({
    handlers: {
      session() {
        throw new Error('boom');
      },
    },
  });
  const failed = await invoke(broken, { url: '/api/auth?__naava_route=session' });
  assert.equal(failed.status, 500);
  assert.equal(failed.body?.error?.code, 'INTERNAL_ERROR');
});

test('all consolidated auth endpoints behave correctly through the shared function and rewrites', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    const { pathname } = call.url;
    const method = call.method;
    if (pathname === '/auth/v1/token' && call.url.searchParams.get('grant_type') === 'password') {
      return jsonResponse(sessionFromUser());
    }
    if (pathname === '/auth/v1/token' && call.url.searchParams.get('grant_type') === 'pkce') {
      return jsonResponse(sessionFromUser());
    }
    if (pathname === '/auth/v1/signup' && method === 'POST') return jsonResponse(sessionFromUser());
    if (pathname === '/auth/v1/verify' && method === 'POST') return jsonResponse(sessionFromUser());
    if (pathname === '/auth/v1/resend' && method === 'POST') return jsonResponse({});
    if (pathname === '/auth/v1/logout' && method === 'POST') return jsonResponse({});
    if (pathname === '/auth/v1/recover' && method === 'POST') return jsonResponse({});
    if (pathname === '/auth/v1/user' && method === 'GET') return jsonResponse(USER);
    if (pathname === '/auth/v1/user' && method === 'PUT') return jsonResponse(USER);
    return jsonResponse({ msg: 'unexpected upstream call' }, { ok: false, status: 500 });
  }, { calls });
  const handler = createAuthRouteHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const session = await invoke(handler, { url: '/api/auth?__naava_route=session' });
  assert.equal(session.status, 200);
  assert.equal(session.body.configured, true);
  assert.equal(session.body.user, null);

  const sessionViaVercelRewrite = await invoke(handler, {
    url: '/api/auth/session?__naava_route=session',
  });
  assert.equal(sessionViaVercelRewrite.status, 200);
  assert.deepEqual(sessionViaVercelRewrite.body, session.body);

  const login = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=login',
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, USER.id);
  const loginCookies = cookieList(login.headers);
  assert.ok(loginCookies.some((cookie) => cookie.startsWith('naava_at=')));
  assert.ok(loginCookies.some((cookie) => cookie.startsWith('naava_rt=')));

  const signup = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=signup',
    body: { fullName: 'Test Listener', email: 'new@example.com', password: 'password123' },
  });
  assert.equal(signup.status, 200);
  assert.equal(signup.body.requiresEmailConfirmation, false);
  assert.equal(signup.body.user.id, USER.id);

  const verify = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=verify-otp',
    body: { email: 'new@example.com', token: '123456' },
  });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.user.id, USER.id);
  assert.ok(cookieList(verify.headers).some((cookie) => cookie.startsWith('naava_at=')));

  const resend = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=resend-otp',
    body: { email: 'new@example.com' },
  });
  assert.equal(resend.status, 200);
  assert.equal(resend.body.configured, true);

  const logout = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=logout',
    headers: { cookie: `naava_at=${ACCESS}` },
    body: {},
  });
  assert.equal(logout.status, 200);
  assert.equal(logout.body.user, null);
  assert.ok(cookieList(logout.headers).some((cookie) => /^naava_at=;/.test(cookie) && /Max-Age=0/.test(cookie)));

  const recover = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=recover',
    body: { email: 'listener@example.com' },
  });
  assert.equal(recover.status, 200);
  assert.equal(recover.body.configured, true);
  const recoverCall = calls.find((call) => call.url.pathname === '/auth/v1/recover');
  assert.equal(recoverCall.url.searchParams.get('redirect_to'), ENV.APP_ORIGIN);

  const password = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=password',
    headers: { cookie: `naava_at=${ACCESS}; naava_rt=${REFRESH}` },
    body: { password: 'new-password-123' },
  });
  assert.equal(password.status, 200);
  assert.equal(password.body.user.id, USER.id);
  assert.ok(calls.some((call) => call.method === 'PUT' && call.url.pathname === '/auth/v1/user'));

  const google = await invoke(handler, { url: '/api/auth?__naava_route=google' });
  assert.equal(google.status, 302);
  const authorize = new URL(google.headers.location);
  assert.equal(authorize.origin, ENV.SUPABASE_URL);
  assert.equal(authorize.pathname, '/auth/v1/authorize');
  assert.equal(authorize.searchParams.get('provider'), 'google');
  assert.equal(authorize.searchParams.get('code_challenge_method'), 's256');
  assert.equal(authorize.searchParams.get('redirect_to'), `${ENV.APP_ORIGIN}/api/auth/callback`);
  const verifierCookie = cookieList(google.headers).find((cookie) => cookie.startsWith('naava_oauth_verifier='));
  assert.ok(verifierCookie);
  assert.match(verifierCookie, /Path=\/api\/auth\/callback/);
  const verifier = parseCookieValue(verifierCookie, 'naava_oauth_verifier');

  const callbackGet = await invoke(handler, {
    method: 'GET',
    url: `/api/auth?__naava_route=callback&code=${encodeURIComponent(AUTH_CODE)}`,
    headers: { cookie: `naava_oauth_verifier=${encodeURIComponent(verifier)}` },
  });
  assert.equal(callbackGet.status, 302);
  assert.equal(callbackGet.headers.location, `${ENV.APP_ORIGIN}/`);
  assert.deepEqual(calls.find((call) => call.url.pathname === '/auth/v1/token' && call.url.searchParams.get('grant_type') === 'pkce').body, {
    auth_code: AUTH_CODE,
    code_verifier: verifier,
  });
  const callbackCookies = cookieList(callbackGet.headers);
  assert.ok(callbackCookies.some((cookie) => cookie.startsWith('naava_at=')));
  assert.ok(callbackCookies.some((cookie) => cookie.startsWith('naava_rt=')));
  assert.ok(callbackCookies.some((cookie) => /^naava_oauth_verifier=;/.test(cookie) && /Max-Age=0/.test(cookie)));

  const callbackPost = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=callback',
    body: { access_token: ACCESS, refresh_token: REFRESH, type: 'recovery' },
  });
  assert.equal(callbackPost.status, 200);
  assert.equal(callbackPost.body.recovery, true);
  assert.equal(callbackPost.body.user.id, USER.id);
});

test('consolidation preserves method, origin, rate-limit, and configuration protections through the dispatcher', async () => {
  const calls = [];
  const { fetchImpl } = makeUpstream(async (call) => {
    if (call.url.pathname === '/auth/v1/token') return jsonResponse(sessionFromUser());
    return jsonResponse(USER);
  }, { calls });

  const handler = createAuthRouteHandler({ env: ENV, fetchImpl, logger: SILENT_LOGGER });

  const wrongMethod = await invoke(handler, { method: 'GET', url: '/api/auth?__naava_route=login' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.allow, 'POST');
  assert.equal(wrongMethod.body?.error?.code, 'METHOD_NOT_ALLOWED');

  const callbackWrongMethod = await invoke(handler, { method: 'PUT', url: '/api/auth?__naava_route=callback' });
  assert.equal(callbackWrongMethod.status, 405);
  assert.equal(callbackWrongMethod.headers.allow, 'GET, POST');

  const crossOrigin = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=login',
    headers: { origin: 'https://evil.example', host: 'localhost:5173' },
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.body?.error?.code, 'CROSS_ORIGIN_REQUEST');

  const wrongContentType = await invoke(handler, {
    method: 'POST',
    url: '/api/auth?__naava_route=login',
    headers: { 'content-type': 'text/plain' },
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(wrongContentType.status, 415);
  assert.equal(wrongContentType.body?.error?.code, 'UNSUPPORTED_MEDIA_TYPE');

  const limited = createAuthRouteHandler({
    env: ENV,
    fetchImpl,
    logger: SILENT_LOGGER,
    rateLimitMax: 1,
  });
  const first = await invoke(limited, {
    method: 'POST',
    url: '/api/auth?__naava_route=login',
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(first.status, 200);
  const second = await invoke(limited, {
    method: 'POST',
    url: '/api/auth?__naava_route=login',
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(second.status, 429);
  assert.equal(second.body?.error?.code, 'RATE_LIMITED');
  assert.ok(Number(second.headers['retry-after']) >= 1);

  const unconfigured = createAuthRouteHandler({ env: {}, logger: SILENT_LOGGER });
  const missingConfig = await invoke(unconfigured, {
    method: 'POST',
    url: '/api/auth?__naava_route=login',
    body: { email: 'listener@example.com', password: 'password123' },
  });
  assert.equal(missingConfig.status, 503);
  assert.equal(missingConfig.body?.error?.code, 'CONFIGURATION_ERROR');

  const unconfiguredSession = await invoke(unconfigured, { url: '/api/auth?__naava_route=session' });
  assert.equal(unconfiguredSession.status, 200);
  assert.deepEqual(unconfiguredSession.body, { configured: false, user: null });

  assert.equal(calls.filter((call) => call.url.pathname === '/auth/v1/token').length, 1);
});
