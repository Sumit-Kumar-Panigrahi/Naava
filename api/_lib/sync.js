import { LIBRARY_VERSION, sanitizeLibrary } from '../../src/lib/library.js';
import {
  createRateLimiter,
  getClientIp,
  hasJsonContentType,
  isOriginAllowed,
  readJsonBody,
  sendError,
  sendJson,
} from './http.js';
import {
  applySetCookies,
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  getSupabaseConfig,
  resolveSession,
  supabaseFetchJson,
} from './supabase.js';

const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const DEFAULT_RATE_LIMIT_MAX = 60;
const MAX_SYNC_BODY_BYTES = 2 * 1024 * 1024;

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

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isLibraryPayload(value) {
  return (
    isPlainObject(value) &&
    value.version === LIBRARY_VERSION &&
    isPlainObject(value.likedSongs) &&
    Array.isArray(value.playlists) &&
    Array.isArray(value.recentlyPlayed) &&
    isPlainObject(value.preferences) &&
    isPlainObject(value.tombstones) &&
    isPlainObject(value.tombstones.liked) &&
    isPlainObject(value.tombstones.playlists) &&
    (value.tombstones.recent === null || typeof value.tombstones.recent === 'string')
  );
}

export function createSyncHandler(options = {}) {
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

  function timestamp() {
    const value = now();
    const date = new Date(Number.isFinite(value) ? value : Date.now());
    return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
  }

  return async function syncHandler(req, res) {
    try {
      if (req.method !== 'GET' && req.method !== 'POST') {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET or POST for this endpoint.', {
          Allow: 'GET, POST',
        });
        return;
      }
      const config = getSupabaseConfig(env);
      if (!config.configured) {
        sendError(res, 503, 'CONFIGURATION_ERROR', 'Cloud sync is not configured on this server.');
        return;
      }
      if (req.method === 'POST') {
        if (!isOriginAllowed(req)) {
          sendError(res, 403, 'CROSS_ORIGIN_REQUEST', 'Cross-origin requests are not allowed.');
          return;
        }
        if (!hasJsonContentType(req)) {
          sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
          return;
        }
      }

      const limit = rateLimiter.consume(getClientIp(req));
      if (!limit.allowed) {
        sendError(res, 429, 'RATE_LIMITED', 'Too many sync requests. Please wait and try again.', {
          'Retry-After': String(limit.retryAfter),
        });
        return;
      }

      const resolved = await resolveSession({ req, config, fetchImpl, timeoutMs });
      applySetCookies(res, resolved.cookies);
      if (resolved.status === 'unavailable') {
        sendError(res, 502, 'AUTH_UNAVAILABLE', 'Account service is temporarily unavailable.');
        return;
      }
      if (resolved.status !== 'authenticated') {
        sendError(res, 401, 'UNAUTHENTICATED', 'Log in to sync your library.');
        return;
      }

      const syncedAt = timestamp();
      let rpcPath = '/rest/v1/rpc/get_library';
      let rpcBody = {};

      if (req.method === 'POST') {
        let body;
        try {
          const parsed = await readJsonBody(req, { maxBytes: MAX_SYNC_BODY_BYTES });
          if (parsed.error) {
            sendError(res, 400, parsed.error[0], parsed.error[1]);
            return;
          }
          body = parsed.value;
        } catch (error) {
          if (error?.code === 'BODY_TOO_LARGE') {
            sendError(res, 413, 'BODY_TOO_LARGE', 'Library payload is too large to sync.');
          } else {
            sendError(res, 400, 'INVALID_BODY', 'Could not read the request body.');
          }
          return;
        }

        const keys = Object.keys(body);
        if (keys.length !== 1 || keys[0] !== 'library' || !isLibraryPayload(body.library)) {
          sendError(res, 400, 'INVALID_LIBRARY', 'Provide a complete Naava library object to sync.');
          return;
        }
        const library = sanitizeLibrary(body.library, syncedAt);
        rpcPath = '/rest/v1/rpc/sync_library';
        rpcBody = { p_library: library };
      }

      const rpcResult = await supabaseFetchJson({
        config,
        path: rpcPath,
        method: 'POST',
        body: rpcBody,
        accessToken: resolved.accessToken,
        fetchImpl,
        timeoutMs,
      });
      if (!rpcResult.ok) {
        logger.warn('sync_rpc_failed', { status: rpcResult.status });
        if (rpcResult.networkError) {
          sendError(res, 502, 'SYNC_UNAVAILABLE', 'Cloud sync is temporarily unavailable. Your local library was not changed.');
        } else if (rpcResult.status === 401) {
          sendError(res, 401, 'SESSION_EXPIRED', 'Your session has expired. Log in again to continue syncing.');
        } else if (rpcResult.status === 403) {
          sendError(res, 403, 'FORBIDDEN', 'You do not have access to this library.');
        } else if (rpcResult.status === 429) {
          sendError(res, 429, 'RATE_LIMITED', 'Cloud sync is busy. Please try again shortly.');
        } else {
          sendError(res, 502, 'SYNC_UNAVAILABLE', 'Cloud sync is temporarily unavailable. Your local library was not changed.');
        }
        return;
      }

      if (!isLibraryPayload(rpcResult.data)) {
        logger.warn('sync_invalid_response', { status: rpcResult.status });
        sendError(res, 502, 'INVALID_SYNC_RESPONSE', 'Cloud sync returned an unexpected response. Your local library was not changed.');
        return;
      }

      const library = sanitizeLibrary(rpcResult.data, syncedAt);
      sendJson(
        res,
        200,
        { configured: true, library, syncedAt },
        { 'Cache-Control': 'no-store' },
      );
    } catch {
      logger.error('sync_unhandled_error');
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      }
    }
  };
}
