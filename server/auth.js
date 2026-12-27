import { createHash, randomBytes } from 'node:crypto';
import {
  createRateLimiter,
  firstHeader,
  getClientIp,
  hasJsonContentType,
  hasOnlyKeys,
  isOriginAllowed,
  isSecureRequest,
  parseCookies,
  readJsonBody,
  sendError,
  sendJson,
  sendRedirect,
  serializeCookie,
} from './http.js';
import {
  applySetCookies,
  clearSessionCookies,
  createSessionCookies,
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  getSupabaseConfig,
  isTokenLike,
  resolveSession,
  sanitizeUser,
  supabaseFetchJson,
} from './supabase.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_CALLBACK_TYPES = new Set(['signup', 'recovery', 'magiclink', 'email', 'invite']);
const OAUTH_VERIFIER_COOKIE = 'naava_oauth_verifier';
const OAUTH_CALLBACK_PATH = '/api/auth/callback';
const OAUTH_VERIFIER_MAX_AGE = 10 * 60;
const OAUTH_VERIFIER_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const DEFAULT_RATE_LIMIT_MAX = 20;
const AUTH_BODY_LIMIT = 16 * 1024;

function createSilentLogger(logger) {
  const safe = logger && typeof logger === 'object' ? logger : {};
  const call = (level, event, details) => {
    if (typeof safe[level] === 'function') safe[level](event, details);
  };
  return {
    warn: (event, details) => call('warn', event, details),
    error: (event, details) => call('error', event, details),
  };
}

function parseEmail(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  if (
    !email ||
    email.length > 254 ||
    hasControlCharacters(email) ||
    !EMAIL_PATTERN.test(email)
  ) {
    return '';
  }
  return email;
}

function parsePassword(value, { minLength = 8 } = {}) {
  if (typeof value !== 'string') return '';
  if (value.length < minLength || value.length > 128) return '';
  return value;
}

function parseOtp(value) {
  if (typeof value !== 'string') return '';
  const token = value.trim();
  return /^\d{6}$/.test(token) ? token : '';
}

function parseFullName(value) {
  if (typeof value !== 'string') return '';
  if (hasControlCharacters(value)) return '';
  const name = value.replace(/\s+/g, ' ').trim().slice(0, 80);
  return name;
}

function getAppOrigin(env) {
  const raw = typeof env?.APP_ORIGIN === 'string' ? env.APP_ORIGIN.trim() : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return '';
    const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${pathname}`;
  } catch {
    return '';
  }
}

function buildOAuthAppUrl(appOrigin, marker = '') {
  const base = new URL(`${appOrigin}/`);
  if (marker) base.searchParams.set('auth_error', marker);
  return base.toString();
}

function responseText(data) {
  if (!data || typeof data !== 'object') return '';
  const candidates = [
    data.error_description,
    data.msg,
    data.message,
    data.error,
    data.error_code,
    data.code,
  ];
  return candidates.filter((value) => typeof value === 'string').join(' ').toLowerCase();
}

function loginFailure(res, result) {
  if (result.networkError) {
    sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
    return;
  }
  if (result.status === 429) {
    sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
    return;
  }
  const text = responseText(result.data);
  if (text.includes('email not confirmed') || text.includes('email_not_confirmed')) {
    sendError(res, 403, 'EMAIL_NOT_CONFIRMED', 'Please confirm your email address before logging in.');
    return;
  }
  if (result.status >= 500) {
    sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
    return;
  }
  sendError(res, 401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
}

function signupFailure(res, result) {
  if (result.networkError) {
    sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
    return;
  }
  if (result.status === 429) {
    sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
    return;
  }
  const text = responseText(result.data);
  if (
    result.status === 409 ||
    text.includes('already registered') ||
    text.includes('already exists') ||
    text.includes('user_already_exists')
  ) {
    sendError(res, 409, 'EMAIL_IN_USE', 'An account with this email already exists. Try logging in.');
    return;
  }
  if (text.includes('weak') || text.includes('password')) {
    sendError(res, 400, 'WEAK_PASSWORD', 'Password does not meet the security requirements.');
    return;
  }
  if (result.status >= 500) {
    sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
    return;
  }
  sendError(res, 400, 'INVALID_SIGNUP', 'Could not create an account with those details.');
}

function verifyOtpFailure(res, result) {
  if (result.networkError) {
    sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
    return;
  }
  if (result.status === 429) {
    sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
    return;
  }
  if (result.status >= 500) {
    sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
    return;
  }
  const text = responseText(result.data);
  const errorCode =
    typeof result.data?.error_code === 'string'
      ? result.data.error_code.toLowerCase()
      : typeof result.data?.code === 'string'
        ? result.data.code.toLowerCase()
        : '';
  if (
    errorCode.includes('already') ||
    (text.includes('already') &&
      (text.includes('used') || text.includes('verified') || text.includes('confirmed')))
  ) {
    sendError(
      res,
      410,
      'OTP_ALREADY_USED',
      'This verification code has already been used. Request a new code if you still need access.',
    );
    return;
  }
  if (errorCode.includes('expired') || text.includes('expired') || text.includes('otp_expired')) {
    sendError(res, 410, 'OTP_EXPIRED', 'This verification code has expired. Request a new code.');
    return;
  }
  sendError(res, 400, 'INVALID_OTP', 'That verification code is incorrect. Check the code and try again.');
}

export function createAuthHandlers(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? options.timeoutMs
    : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const now = options.now || Date.now;
  const logger = createSilentLogger(options.logger);
  const rateLimiter = createRateLimiter({
    windowMs: Number.isFinite(options.rateLimitWindowMs)
      ? options.rateLimitWindowMs
      : DEFAULT_RATE_LIMIT_WINDOW_MS,
    max: Number.isFinite(options.rateLimitMax) ? options.rateLimitMax : DEFAULT_RATE_LIMIT_MAX,
    now,
  });
  const resendEmailLimiter = createRateLimiter({
    windowMs: Number.isFinite(options.resendCooldownMs) ? options.resendCooldownMs : 60 * 1000,
    max: 1,
    now,
  });
  const resendIpLimiter = createRateLimiter({
    windowMs: Number.isFinite(options.resendRateLimitWindowMs)
      ? options.resendRateLimitWindowMs
      : 15 * 60 * 1000,
    max: Number.isFinite(options.resendRateLimitMax) ? options.resendRateLimitMax : 5,
    now,
  });

  function preflight(req, res, { method, json = true } = {}) {
    if (req.method !== method) {
      sendError(res, 405, 'METHOD_NOT_ALLOWED', `Use ${method} for this endpoint.`, { Allow: method });
      return false;
    }
    if (!isOriginAllowed(req)) {
      sendError(res, 403, 'CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed.');
      return false;
    }
    if (json && !hasJsonContentType(req)) {
      sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
      return false;
    }
    return true;
  }

  function enforceRateLimit(req, res, keyPrefix) {
    const limit = rateLimiter.consume(`${keyPrefix}:${getClientIp(req)}`);
    if (limit.allowed) return true;
    sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.', {
      'Retry-After': String(limit.retryAfter),
    });
    return false;
  }

  async function readBody(req, res, { allowEmpty = false } = {}) {
    try {
      const result = await readJsonBody(req, { maxBytes: AUTH_BODY_LIMIT, allowEmpty });
      if (result.error) {
        sendError(res, 400, result.error[0], result.error[1]);
        return null;
      }
      return result.value;
    } catch (error) {
      if (error?.code === 'BODY_TOO_LARGE') {
        sendError(res, 413, 'BODY_TOO_LARGE', 'Request body is too large.');
      } else {
        sendError(res, 400, 'INVALID_BODY', 'Could not read the request body.');
      }
      return null;
    }
  }

  async function session(req, res) {
    try {
      if (req.method !== 'GET') {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET for this endpoint.', { Allow: 'GET' });
        return;
      }
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendJson(res, 200, { configured: false, user: null }, { 'Cache-Control': 'no-store' });
        return;
      }

      const resolved = await resolveSession({ req, config, fetchImpl, timeoutMs });
      applySetCookies(res, resolved.cookies);
      if (resolved.status === 'unavailable') {
        sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable.');
        return;
      }
      sendJson(
        res,
        200,
        {
          configured: true,
          user: resolved.status === 'authenticated' ? resolved.user : null,
        },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      logger.error('auth_session_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function login(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['email', 'password'])) {
        sendError(res, 400, 'INVALID_BODY', 'Only email and password are accepted.');
        return;
      }
      const email = parseEmail(body.email);
      const password = parsePassword(body.password, { minLength: 1 });
      if (!email || !password) {
        sendError(res, 400, 'INVALID_CREDENTIALS', 'Enter a valid email address and password.');
        return;
      }
      if (!enforceRateLimit(req, res, 'login')) return;

      const result = await supabaseFetchJson({
        config,
        path: '/auth/v1/token?grant_type=password',
        method: 'POST',
        body: { email, password },
        fetchImpl,
        timeoutMs,
      });
      if (!result.ok) {
        logger.warn('auth_login_failed', { status: result.status });
        loginFailure(res, result);
        return;
      }

      const user = sanitizeUser(result.data?.user);
      if (!user || !isTokenLike(result.data?.access_token) || !isTokenLike(result.data?.refresh_token)) {
        logger.warn('auth_login_invalid_response', { status: result.status });
        sendError(res, 502, 'INVALID_AUTH_RESPONSE', 'Account service returned an unexpected response.');
        return;
      }

      const cookies = createSessionCookies(req, result.data);
      sendJson(
        res,
        200,
        { configured: true, user },
        { 'Cache-Control': 'no-store', 'Set-Cookie': cookies },
      );
    } catch {
      logger.error('auth_login_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function signup(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['fullName', 'email', 'password'])) {
        sendError(res, 400, 'INVALID_BODY', 'Only fullName, email, and password are accepted.');
        return;
      }
      const fullName = parseFullName(body.fullName);
      const email = parseEmail(body.email);
      const password = parsePassword(body.password, { minLength: 8 });
      if (!fullName) {
        sendError(res, 400, 'INVALID_NAME', 'Enter your name (up to 80 characters).');
        return;
      }
      if (!email) {
        sendError(res, 400, 'INVALID_EMAIL', 'Enter a valid email address.');
        return;
      }
      if (!password) {
        sendError(res, 400, 'WEAK_PASSWORD', 'Password must be between 8 and 128 characters.');
        return;
      }
      if (!enforceRateLimit(req, res, 'signup')) return;

      const appOrigin = getAppOrigin(env);
      const path = appOrigin
        ? `/auth/v1/signup?redirect_to=${encodeURIComponent(appOrigin)}`
        : '/auth/v1/signup';
      const result = await supabaseFetchJson({
        config,
        path,
        method: 'POST',
        body: { email, password, data: { full_name: fullName } },
        fetchImpl,
        timeoutMs,
      });
      if (!result.ok) {
        logger.warn('auth_signup_failed', { status: result.status });
        signupFailure(res, result);
        return;
      }

      const payload = result.data && typeof result.data === 'object' ? result.data : {};
      const nestedSession =
        payload.session && typeof payload.session === 'object' ? payload.session : null;
      const sessionData =
        isTokenLike(payload.access_token) && isTokenLike(payload.refresh_token)
          ? payload
          : nestedSession &&
              isTokenLike(nestedSession.access_token) &&
              isTokenLike(nestedSession.refresh_token)
            ? nestedSession
            : null;
      const rawUser = payload.user || nestedSession?.user || (typeof payload.id === 'string' ? payload : null);
      const user = sanitizeUser(rawUser);

      // Supabase may return an obfuscated user with no identities for an
      // existing email when email confirmation is enabled. Treat that as a
      // duplicate instead of claiming a fresh verification email was sent.
      if (Array.isArray(rawUser?.identities) && rawUser.identities.length === 0) {
        logger.warn('auth_signup_duplicate', { status: result.status });
        sendError(res, 409, 'EMAIL_IN_USE', 'An account with this email already exists. Try logging in.');
        return;
      }

      if (sessionData) {
        if (!user) {
          logger.warn('auth_signup_invalid_response', { status: result.status });
          sendError(res, 502, 'INVALID_AUTH_RESPONSE', 'Account service returned an unexpected response.');
          return;
        }
        const cookies = createSessionCookies(req, sessionData);
        sendJson(
          res,
          200,
          { configured: true, user, requiresEmailConfirmation: false },
          { 'Cache-Control': 'no-store', 'Set-Cookie': cookies },
        );
        return;
      }

      if (!user) {
        logger.warn('auth_signup_invalid_response', { status: result.status });
        sendError(res, 502, 'INVALID_AUTH_RESPONSE', 'Account service returned an unexpected response.');
        return;
      }

      // Start the resend cooldown at the same time the first OTP is issued.
      resendEmailLimiter.consume(email);
      sendJson(
        res,
        200,
        { configured: true, user: null, requiresEmailConfirmation: true },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      logger.error('auth_signup_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function verifyOtp(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['email', 'token'])) {
        sendError(res, 400, 'INVALID_BODY', 'Only email and token are accepted.');
        return;
      }
      const email = parseEmail(body.email);
      if (!email) {
        sendError(res, 400, 'INVALID_EMAIL', 'Enter a valid email address.');
        return;
      }
      const token = parseOtp(body.token);
      if (!token) {
        sendError(res, 400, 'INVALID_OTP', 'Enter the 6-digit verification code from your email.');
        return;
      }
      if (!enforceRateLimit(req, res, 'verify-otp')) return;

      const result = await supabaseFetchJson({
        config,
        path: '/auth/v1/verify',
        method: 'POST',
        body: { type: 'signup', email, token },
        fetchImpl,
        timeoutMs,
      });
      if (!result.ok) {
        logger.warn('auth_verify_otp_failed', { status: result.status });
        verifyOtpFailure(res, result);
        return;
      }

      const payload = result.data && typeof result.data === 'object' ? result.data : {};
      const user = sanitizeUser(payload.user || (typeof payload.id === 'string' ? payload : null));
      if (
        !user ||
        !isTokenLike(payload.access_token) ||
        !isTokenLike(payload.refresh_token)
      ) {
        logger.warn('auth_verify_otp_invalid_response', { status: result.status });
        sendError(res, 502, 'INVALID_AUTH_RESPONSE', 'Account service returned an unexpected response.');
        return;
      }

      const cookies = createSessionCookies(req, payload);
      sendJson(
        res,
        200,
        { configured: true, user },
        { 'Cache-Control': 'no-store', 'Set-Cookie': cookies },
      );
    } catch {
      logger.error('auth_verify_otp_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function resendOtp(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['email'])) {
        sendError(res, 400, 'INVALID_BODY', 'Only email is accepted.');
        return;
      }
      const email = parseEmail(body.email);
      if (!email) {
        sendError(res, 400, 'INVALID_EMAIL', 'Enter a valid email address.');
        return;
      }

      const ipLimit = resendIpLimiter.consume(getClientIp(req));
      if (!ipLimit.allowed) {
        sendError(res, 429, 'RATE_LIMITED', 'Too many verification code requests. Please wait and try again.', {
          'Retry-After': String(ipLimit.retryAfter),
        });
        return;
      }
      const emailLimit = resendEmailLimiter.consume(email);
      if (!emailLimit.allowed) {
        sendError(
          res,
          429,
          'RATE_LIMITED',
          `Please wait ${emailLimit.retryAfter} seconds before requesting another verification code.`,
          { 'Retry-After': String(emailLimit.retryAfter) },
        );
        return;
      }

      const result = await supabaseFetchJson({
        config,
        path: '/auth/v1/resend',
        method: 'POST',
        body: { type: 'signup', email },
        fetchImpl,
        timeoutMs,
      });
      if (result.networkError || result.status >= 500) {
        logger.warn('auth_resend_otp_failed', { status: result.status });
        sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
        return;
      }
      if (result.status === 429) {
        sendError(res, 429, 'RATE_LIMITED', 'Too many verification code requests. Please wait and try again.');
        return;
      }
      if (!result.ok) {
        logger.warn('auth_resend_otp_upstream_ignored', { status: result.status });
      }

      // Generic response avoids revealing whether an account exists or is already verified.
      sendJson(
        res,
        200,
        {
          configured: true,
          message: 'If this email is awaiting verification, a new 6-digit code has been sent.',
        },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      logger.error('auth_resend_otp_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function logout(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const body = await readBody(req, res, { allowEmpty: true });
      if (!body) return;
      if (!hasOnlyKeys(body, [])) {
        sendError(res, 400, 'INVALID_BODY', 'Logout does not accept any fields.');
        return;
      }

      const config = getSupabaseConfig(env);
      if (config.configured) {
        const cookieHeader = firstHeader(req.headers?.cookie);
        if (cookieHeader) {
          const accessCookie = cookieHeader
            .split(';')
            .map((part) => part.trim())
            .find((part) => part.startsWith('naava_at='));
          const rawToken = accessCookie ? accessCookie.slice('naava_at='.length) : '';
          let accessToken = '';
          try {
            accessToken = decodeURIComponent(rawToken);
          } catch {
            accessToken = rawToken;
          }
          if (isTokenLike(accessToken)) {
            const result = await supabaseFetchJson({
              config,
              path: '/auth/v1/logout?scope=local',
              method: 'POST',
              accessToken,
              fetchImpl,
              timeoutMs,
            });
            if (!result.ok) {
              logger.warn('auth_logout_upstream_failed', { status: result.status });
            }
          }
        }
      }

      sendJson(
        res,
        200,
        { configured: config.configured, user: null },
        { 'Cache-Control': 'no-store', 'Set-Cookie': clearSessionCookies(req) },
      );
    } catch {
      logger.error('auth_logout_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function recover(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['email'])) {
        sendError(res, 400, 'INVALID_BODY', 'Only email is accepted.');
        return;
      }
      const email = parseEmail(body.email);
      if (!email) {
        sendError(res, 400, 'INVALID_EMAIL', 'Enter a valid email address.');
        return;
      }
      if (!enforceRateLimit(req, res, 'recover')) return;

      const appOrigin = getAppOrigin(env);
      const path = appOrigin
        ? `/auth/v1/recover?redirect_to=${encodeURIComponent(appOrigin)}`
        : '/auth/v1/recover';
      const result = await supabaseFetchJson({
        config,
        path,
        method: 'POST',
        body: { email },
        fetchImpl,
        timeoutMs,
      });
      if (result.networkError || result.status >= 500) {
        logger.warn('auth_recover_failed', { status: result.status });
        sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable. Please try again.');
        return;
      }
      if (result.status === 429) {
        sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
        return;
      }
      // Always return the same response to avoid disclosing whether an email is registered.
      sendJson(
        res,
        200,
        {
          configured: true,
          message: 'If an account exists for that email, a password reset link has been sent.',
        },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      logger.error('auth_recover_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function password(req, res) {
    try {
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['password'])) {
        sendError(res, 400, 'INVALID_BODY', 'Only password is accepted.');
        return;
      }
      const nextPassword = parsePassword(body.password, { minLength: 8 });
      if (!nextPassword) {
        sendError(res, 400, 'WEAK_PASSWORD', 'Password must be between 8 and 128 characters.');
        return;
      }
      if (!enforceRateLimit(req, res, 'password')) return;

      const resolved = await resolveSession({ req, config, fetchImpl, timeoutMs });
      applySetCookies(res, resolved.cookies);
      if (resolved.status === 'unavailable') {
        sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable.');
        return;
      }
      if (resolved.status !== 'authenticated') {
        sendError(res, 401, 'UNAUTHENTICATED', 'Log in again to update your password.');
        return;
      }

      const result = await supabaseFetchJson({
        config,
        path: '/auth/v1/user',
        method: 'PUT',
        body: { password: nextPassword },
        accessToken: resolved.accessToken,
        fetchImpl,
        timeoutMs,
      });
      if (!result.ok) {
        logger.warn('auth_password_update_failed', { status: result.status });
        if (result.networkError || result.status >= 500) {
          sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable.');
        } else if (result.status === 429) {
          sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
        } else if (result.status === 401) {
          sendError(res, 401, 'SESSION_EXPIRED', 'Your session has expired. Request a new reset link.');
        } else {
          sendError(res, 400, 'WEAK_PASSWORD', 'Password does not meet the security requirements.');
        }
        return;
      }

      const user = sanitizeUser(result.data) || resolved.user;
      sendJson(
        res,
        200,
        { configured: true, user },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      logger.error('auth_password_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  function oauthVerifierCookie(req, verifier) {
    return serializeCookie(OAUTH_VERIFIER_COOKIE, verifier, {
      maxAge: verifier ? OAUTH_VERIFIER_MAX_AGE : 0,
      secure: isSecureRequest(req),
      path: OAUTH_CALLBACK_PATH,
    });
  }

  function redirectOAuthFailure(req, res, appOrigin, marker) {
    sendRedirect(res, buildOAuthAppUrl(appOrigin, marker), {
      'Set-Cookie': [oauthVerifierCookie(req, '')],
    });
  }

  async function google(req, res) {
    try {
      if (!preflight(req, res, { method: 'GET', json: false })) return;
      const config = getSupabaseConfig(env);
      const appOrigin = getAppOrigin(env);
      if (!config.configured || !appOrigin) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Google sign-in is not configured on this server.');
        return;
      }
      if (!enforceRateLimit(req, res, 'oauth-start')) return;

      const verifier = randomBytes(32).toString('base64url');
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      const authorizeUrl = new URL(`${config.url}/auth/v1/authorize`);
      authorizeUrl.searchParams.set('provider', 'google');
      authorizeUrl.searchParams.set('redirect_to', `${appOrigin}${OAUTH_CALLBACK_PATH}`);
      authorizeUrl.searchParams.set('code_challenge', challenge);
      authorizeUrl.searchParams.set('code_challenge_method', 's256');

      sendRedirect(res, authorizeUrl.toString(), {
        'Set-Cookie': [oauthVerifierCookie(req, verifier)],
      });
    } catch {
      logger.error('auth_google_start_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  async function oauthCallback(req, res) {
    const config = getSupabaseConfig(env);
    const appOrigin = getAppOrigin(env);
    if (!config.configured || !appOrigin) {
      sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
      return;
    }
    if (!isOriginAllowed(req)) {
      sendError(res, 403, 'CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed.');
      return;
    }

    let params;
    try {
      params = new URL(req.url || '/', 'http://localhost').searchParams;
    } catch {
      redirectOAuthFailure(req, res, appOrigin, 'google_failed');
      return;
    }

    const queryError = (params.get('error') || '').toLowerCase();
    const errorCode = (params.get('error_code') || '').toLowerCase();
    const errorDescription = (params.get('error_description') || '').toLowerCase();
    if (queryError || errorCode || errorDescription) {
      const cancelled =
        queryError === 'access_denied' ||
        errorCode === 'access_denied' ||
        errorDescription.includes('access_denied') ||
        errorDescription.includes('cancel');
      logger.warn('auth_oauth_callback_error', { cancelled });
      redirectOAuthFailure(req, res, appOrigin, cancelled ? 'google_cancelled' : 'google_failed');
      return;
    }

    const code = params.get('code') || '';
    const verifier = parseCookies(req)[OAUTH_VERIFIER_COOKIE] || '';
    if (
      !OAUTH_VERIFIER_PATTERN.test(verifier) ||
      !isTokenLike(code) ||
      code.length > 2048
    ) {
      logger.warn('auth_oauth_callback_invalid', {
        hasVerifier: Boolean(verifier),
        hasCode: Boolean(code),
      });
      redirectOAuthFailure(req, res, appOrigin, 'google_failed');
      return;
    }

    if (!enforceOAuthCallbackLimit(req)) {
      logger.warn('auth_oauth_callback_rate_limited');
      redirectOAuthFailure(req, res, appOrigin, 'google_failed');
      return;
    }

    const tokenResult = await supabaseFetchJson({
      config,
      path: '/auth/v1/token?grant_type=pkce',
      method: 'POST',
      body: { auth_code: code, code_verifier: verifier },
      fetchImpl,
      timeoutMs,
    });
    if (tokenResult.networkError || !tokenResult.ok) {
      logger.warn('auth_oauth_exchange_failed', { status: tokenResult.status });
      redirectOAuthFailure(req, res, appOrigin, 'google_failed');
      return;
    }

    const accessToken = isTokenLike(tokenResult.data?.access_token)
      ? tokenResult.data.access_token
      : '';
    const refreshToken = isTokenLike(tokenResult.data?.refresh_token)
      ? tokenResult.data.refresh_token
      : '';
    if (!accessToken || !refreshToken) {
      logger.warn('auth_oauth_exchange_invalid', { status: tokenResult.status });
      redirectOAuthFailure(req, res, appOrigin, 'google_failed');
      return;
    }

    const userResult = await supabaseFetchJson({
      config,
      path: '/auth/v1/user',
      accessToken,
      fetchImpl,
      timeoutMs,
    });
    const user = userResult.ok ? sanitizeUser(userResult.data) : null;
    if (!user) {
      logger.warn('auth_oauth_user_invalid', { status: userResult.status });
      redirectOAuthFailure(req, res, appOrigin, 'google_failed');
      return;
    }

    const cookies = [
      ...createSessionCookies(req, tokenResult.data),
      oauthVerifierCookie(req, ''),
    ];
    sendRedirect(res, buildOAuthAppUrl(appOrigin), { 'Set-Cookie': cookies });
  }

  function enforceOAuthCallbackLimit(req) {
    return rateLimiter.consume(`oauth-callback:${getClientIp(req)}`).allowed;
  }

  async function callback(req, res) {
    try {
      if (req.method === 'GET') {
        await oauthCallback(req, res);
        return;
      }
      if (req.method !== 'POST') {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET or POST for this endpoint.', {
          Allow: 'GET, POST',
        });
        return;
      }
      if (!preflight(req, res, { method: 'POST' })) return;
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Accounts are not configured on this server.');
        return;
      }
      const body = await readBody(req, res);
      if (!body) return;
      if (!hasOnlyKeys(body, ['access_token', 'refresh_token', 'type'])) {
        sendError(res, 400, 'INVALID_BODY', 'Unexpected callback fields.');
        return;
      }
      const accessToken = isTokenLike(body.access_token) ? body.access_token : '';
      const refreshToken = isTokenLike(body.refresh_token) ? body.refresh_token : '';
      const type =
        typeof body.type === 'string' && ALLOWED_CALLBACK_TYPES.has(body.type.toLowerCase())
          ? body.type.toLowerCase()
          : '';
      if (!accessToken || !refreshToken) {
        sendError(res, 400, 'INVALID_SESSION', 'This sign-in link is invalid or incomplete.');
        return;
      }
      if (!enforceRateLimit(req, res, 'callback')) return;

      const result = await supabaseFetchJson({
        config,
        path: '/auth/v1/user',
        accessToken,
        fetchImpl,
        timeoutMs,
      });
      if (result.networkError) {
        sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable.');
        return;
      }
      const user = result.ok ? sanitizeUser(result.data) : null;
      if (!user) {
        sendError(res, 401, 'INVALID_SESSION', 'This sign-in link is invalid or has expired.');
        return;
      }

      const cookies = createSessionCookies(req, {
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      sendJson(
        res,
        200,
        { configured: true, user, recovery: type === 'recovery' },
        { 'Cache-Control': 'no-store', 'Set-Cookie': cookies },
      );
    } catch {
      logger.error('auth_callback_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  }

  return { session, login, signup, verifyOtp, resendOtp, logout, recover, password, callback, google };
}
