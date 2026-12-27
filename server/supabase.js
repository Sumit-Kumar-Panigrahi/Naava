import { firstHeader, isSecureRequest, parseCookies, serializeCookie } from './http.js';

export const ACCESS_COOKIE = 'naava_at';
export const REFRESH_COOKIE = 'naava_rt';

export const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const ACCESS_COOKIE_MAX_AGE = 60 * 60;
const MAX_TOKEN_LENGTH = 8192;

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export function getSupabaseConfig(env = process.env) {
  const rawUrl = typeof env?.SUPABASE_URL === 'string' ? env.SUPABASE_URL.trim() : '';
  const anonKey = typeof env?.SUPABASE_ANON_KEY === 'string' ? env.SUPABASE_ANON_KEY.trim() : '';
  if (!rawUrl || !anonKey) return { configured: false };

  try {
    const parsed = new URL(rawUrl);
    const isLocal = LOCAL_HOSTNAMES.has(parsed.hostname);
    const allowedProtocol =
      parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal);
    if (!allowedProtocol) return { configured: false };
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return { configured: false };
    }
    if (parsed.pathname && parsed.pathname !== '/') return { configured: false };
    if (anonKey.length < 8 || anonKey.length > 4096 || /\s/.test(anonKey)) {
      return { configured: false };
    }
    return {
      configured: true,
      url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`,
      anonKey,
    };
  } catch {
    return { configured: false };
  }
}

export function isTokenLike(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_TOKEN_LENGTH &&
    !/\s/.test(value)
  );
}

export function sanitizeUser(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const id = raw.id.trim().slice(0, 80);
  if (!id) return null;
  const email =
    typeof raw.email === 'string' ? raw.email.trim().slice(0, 254).toLowerCase() : '';
  const metadata =
    raw.user_metadata && typeof raw.user_metadata === 'object' && !Array.isArray(raw.user_metadata)
      ? raw.user_metadata
      : {};
  const rawName =
    typeof metadata.full_name === 'string'
      ? metadata.full_name
      : typeof metadata.name === 'string'
        ? metadata.name
        : '';
  const cleanedName = rawName.replace(/\s+/g, ' ').trim().slice(0, 80);
  const fallbackName = email ? email.split('@')[0].slice(0, 80) : 'Listener';
  return {
    id,
    email,
    displayName: cleanedName || fallbackName,
  };
}

export async function supabaseFetchJson({
  config,
  path,
  method = 'GET',
  body,
  accessToken,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
}) {
  if (!config?.configured || typeof fetchImpl !== 'function') {
    return { ok: false, status: 0, data: null, networkError: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = {
    apikey: config.anonKey,
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken || config.anonKey}`,
  };
  const init = { method, headers, signal: controller.signal };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetchImpl(`${config.url}${path}`, init);
    let data = null;
    try {
      if (typeof response.text === 'function') {
        const text = await response.text();
        data = text ? JSON.parse(text) : null;
      } else if (typeof response.json === 'function') {
        data = await response.json();
      }
    } catch {
      data = null;
    }
    return { ok: Boolean(response.ok), status: response.status || 0, data, networkError: false };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: null,
      networkError: true,
      aborted: error?.name === 'AbortError',
    };
  } finally {
    clearTimeout(timer);
  }
}

function cookieOptions(req, maxAge) {
  return { maxAge, secure: isSecureRequest(req) };
}

export function createSessionCookies(req, session) {
  const accessToken = isTokenLike(session?.access_token) ? session.access_token : '';
  const refreshToken = isTokenLike(session?.refresh_token) ? session.refresh_token : '';
  const expiresIn = Number(session?.expires_in);
  const accessMaxAge = Number.isFinite(expiresIn)
    ? Math.min(24 * 60 * 60, Math.max(60, Math.floor(expiresIn)))
    : ACCESS_COOKIE_MAX_AGE;

  const cookies = [];
  if (accessToken) {
    cookies.push(serializeCookie(ACCESS_COOKIE, accessToken, cookieOptions(req, accessMaxAge)));
  }
  if (refreshToken) {
    cookies.push(
      serializeCookie(REFRESH_COOKIE, refreshToken, cookieOptions(req, REFRESH_COOKIE_MAX_AGE)),
    );
  }
  return cookies;
}

export function clearSessionCookies(req) {
  return [
    serializeCookie(ACCESS_COOKIE, '', cookieOptions(req, 0)),
    serializeCookie(REFRESH_COOKIE, '', cookieOptions(req, 0)),
  ];
}

export function applySetCookies(res, cookies) {
  if (Array.isArray(cookies) && cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
}

function getSessionTokens(req) {
  const cookies = parseCookies(req);
  return {
    accessToken: isTokenLike(cookies[ACCESS_COOKIE]) ? cookies[ACCESS_COOKIE] : '',
    refreshToken: isTokenLike(cookies[REFRESH_COOKIE]) ? cookies[REFRESH_COOKIE] : '',
  };
}

async function fetchUser(config, accessToken, { fetchImpl, timeoutMs }) {
  return supabaseFetchJson({
    config,
    path: '/auth/v1/user',
    accessToken,
    fetchImpl,
    timeoutMs,
  });
}

export async function resolveSession({
  req,
  config,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
}) {
  const { accessToken, refreshToken } = getSessionTokens(req);
  if (!accessToken && !refreshToken) return { status: 'anonymous', cookies: [] };

  if (accessToken) {
    const userResult = await fetchUser(config, accessToken, { fetchImpl, timeoutMs });
    const user = userResult.ok ? sanitizeUser(userResult.data) : null;
    if (user) {
      return { status: 'authenticated', user, accessToken, refreshToken, cookies: [] };
    }
    if (userResult.networkError) return { status: 'unavailable', cookies: [] };
    if (!refreshToken) {
      return { status: 'anonymous', cookies: clearSessionCookies(req) };
    }
  }

  const refreshed = await supabaseFetchJson({
    config,
    path: '/auth/v1/token?grant_type=refresh_token',
    method: 'POST',
    body: { refresh_token: refreshToken },
    fetchImpl,
    timeoutMs,
  });
  if (refreshed.networkError) return { status: 'unavailable', cookies: [] };
  if (!refreshed.ok || !isTokenLike(refreshed.data?.access_token)) {
    return { status: 'anonymous', cookies: clearSessionCookies(req) };
  }

  let user = sanitizeUser(refreshed.data?.user);
  let accessTokenNext = refreshed.data.access_token;
  let refreshTokenNext = isTokenLike(refreshed.data?.refresh_token)
    ? refreshed.data.refresh_token
    : refreshToken;
  if (!user) {
    const userResult = await fetchUser(config, accessTokenNext, { fetchImpl, timeoutMs });
    if (userResult.networkError) return { status: 'unavailable', cookies: [] };
    user = userResult.ok ? sanitizeUser(userResult.data) : null;
    if (!user) return { status: 'anonymous', cookies: clearSessionCookies(req) };
  }

  const cookies = createSessionCookies(req, {
    access_token: accessTokenNext,
    refresh_token: refreshTokenNext,
    expires_in: refreshed.data?.expires_in,
  });
  return {
    status: 'authenticated',
    user,
    accessToken: accessTokenNext,
    refreshToken: refreshTokenNext,
    cookies,
  };
}

export function getRequestOrigin(req) {
  const origin = firstHeader(req.headers?.origin).trim();
  if (!origin) return '';
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : '';
  } catch {
    return '';
  }
}
