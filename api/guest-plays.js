import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  getClientIp,
  hasJsonContentType,
  hasOnlyKeys,
  isOriginAllowed,
  isSecureRequest,
  parseCookies,
  readJsonBody,
  sendError,
  sendJson,
  serializeCookie,
} from '../server/http.js';
import { applySetCookies, getSupabaseConfig, resolveSession } from '../server/supabase.js';

export const GUEST_PLAY_LIMIT = 3;
export const GUEST_PLAYS_COOKIE = 'naava_gp';
const GUEST_PLAYS_MAX_AGE = 30 * 24 * 60 * 60; // 30 days
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const MIN_SECRET_LENGTH = 16;

function getGuestCookieSecret(env) {
  const raw = typeof env?.GUEST_COOKIE_SECRET === 'string' ? env.GUEST_COOKIE_SECRET.trim() : '';
  return raw.length >= MIN_SECRET_LENGTH ? raw : '';
}

function signPayload(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function encodeSignedGuestCookie(videoIds, secret) {
  const safeIds = [];
  const seen = new Set();
  if (Array.isArray(videoIds)) {
    for (const id of videoIds) {
      if (typeof id !== 'string' || !VIDEO_ID_PATTERN.test(id) || seen.has(id)) continue;
      seen.add(id);
      safeIds.push(id);
      if (safeIds.length >= GUEST_PLAY_LIMIT) break;
    }
  }
  const payload = Buffer.from(safeIds.join(','), 'utf8').toString('base64url');
  const signature = signPayload(payload, secret);
  return `${payload}.${signature}`;
}

export function decodeSignedGuestCookie(raw, secret) {
  if (typeof raw !== 'string' || !raw || !secret) {
    return { valid: false, videoIds: [] };
  }
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, videoIds: [] };
  }
  const [payload, providedSig] = parts;
  const expectedSig = signPayload(payload, secret);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, videoIds: [] };
  }

  let decoded;
  try {
    decoded = Buffer.from(payload, 'base64url').toString('utf8');
  } catch {
    return { valid: false, videoIds: [] };
  }
  if (!decoded) return { valid: true, videoIds: [] };

  const seen = new Set();
  const ids = [];
  for (const part of decoded.split(',')) {
    const id = part.trim();
    if (!VIDEO_ID_PATTERN.test(id)) {
      return { valid: false, videoIds: [] };
    }
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= GUEST_PLAY_LIMIT) break;
  }
  return { valid: true, videoIds: ids };
}

function appendSetCookie(res, cookies) {
  if (!Array.isArray(cookies) || cookies.length === 0) return;
  const existing = res.getHeader?.('Set-Cookie');
  const current = Array.isArray(existing) ? existing : existing ? [existing] : [];
  res.setHeader('Set-Cookie', [...current, ...cookies]);
}

function buildGuestPayload(videoIds, { authenticated = false } = {}) {
  if (authenticated) {
    return {
      authenticated: true,
      limit: GUEST_PLAY_LIMIT,
      count: 0,
      remaining: null,
      limitReached: false,
      videoIds: [],
    };
  }
  const safeIds = Array.isArray(videoIds) ? videoIds.slice(0, GUEST_PLAY_LIMIT) : [];
  const count = safeIds.length;
  return {
    authenticated: false,
    limit: GUEST_PLAY_LIMIT,
    count,
    remaining: Math.max(0, GUEST_PLAY_LIMIT - count),
    limitReached: count >= GUEST_PLAY_LIMIT,
    videoIds: safeIds,
  };
}

export function createGuestPlaysHandler(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  return async function guestPlaysHandler(req, res) {
    try {
      const method = (req.method || 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'POST') {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET or POST for this endpoint.', {
          Allow: 'GET, POST',
        });
        return;
      }

      if (!isOriginAllowed(req)) {
        sendError(res, 403, 'CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed.');
        return;
      }

      const secure = isSecureRequest(req);
      const config = getSupabaseConfig(env);
      if (config.configured) {
        const session = await resolveSession({
          req,
          config,
          fetchImpl,
        });
        applySetCookies(res, session?.cookies);
        if (session?.status === 'unavailable') {
          sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable.');
          return;
        }
        if (session?.status === 'authenticated') {
          const payload = buildGuestPayload([], { authenticated: true });
          sendJson(res, 200, method === 'POST' ? { ...payload, allowed: true } : payload, {
            'Cache-Control': 'no-store',
          });
          return;
        }
      }

      const secret = getGuestCookieSecret(env);
      if (!secret) {
        sendError(
          res,
          503,
          'CONFIGURATION_ERROR',
          'Guest listening protection is not configured on this server.',
        );
        return;
      }

      const cookies = parseCookies(req);
      const rawCookie = typeof cookies[GUEST_PLAYS_COOKIE] === 'string' ? cookies[GUEST_PLAYS_COOKIE] : '';
      const hasRawCookie = rawCookie.length > 0;
      const decoded = hasRawCookie ? decodeSignedGuestCookie(rawCookie, secret) : { valid: true, videoIds: [] };
      const existingIds = decoded.valid ? decoded.videoIds : [];

      if (method === 'GET') {
        if (hasRawCookie && !decoded.valid) {
          appendSetCookie(res, [
            serializeCookie(GUEST_PLAYS_COOKIE, '', { maxAge: 0, secure, path: '/' }),
          ]);
        }
        sendJson(res, 200, buildGuestPayload(existingIds), {
          'Cache-Control': 'no-store',
        });
        return;
      }

      if (!hasJsonContentType(req)) {
        sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON with Content-Type: application/json.');
        return;
      }

      let parsed;
      try {
        parsed = await readJsonBody(req, { maxBytes: 1024 });
      } catch (error) {
        if (error?.code === 'BODY_TOO_LARGE') {
          sendError(res, 413, 'BODY_TOO_LARGE', 'Request body is too large.');
          return;
        }
        sendError(res, 400, 'INVALID_BODY', 'Invalid request body.');
        return;
      }
      if (parsed.error) {
        sendError(res, 400, parsed.error[0], parsed.error[1]);
        return;
      }

      const body = parsed.value;
      if (!hasOnlyKeys(body, ['videoId']) || typeof body.videoId !== 'string' || !VIDEO_ID_PATTERN.test(body.videoId)) {
        sendError(res, 400, 'INVALID_VIDEO_ID', 'Provide a valid videoId.');
        return;
      }

      const { videoId } = body;
      const alreadyCounted = existingIds.includes(videoId);
      if (!alreadyCounted && existingIds.length >= GUEST_PLAY_LIMIT) {
        sendJson(
          res,
          200,
          { ...buildGuestPayload(existingIds), allowed: false },
          { 'Cache-Control': 'no-store' },
        );
        return;
      }

      const nextIds = alreadyCounted ? existingIds : [...existingIds, videoId].slice(0, GUEST_PLAY_LIMIT);
      const signedValue = encodeSignedGuestCookie(nextIds, secret);
      appendSetCookie(res, [
        serializeCookie(GUEST_PLAYS_COOKIE, signedValue, {
          maxAge: GUEST_PLAYS_MAX_AGE,
          secure,
          path: '/',
        }),
      ]);

      sendJson(
        res,
        200,
        { ...buildGuestPayload(nextIds), allowed: true },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      const ip = getClientIp(req);
      if (ip && !res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'Unable to verify guest listening state.');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };
}

export default createGuestPlaysHandler();
