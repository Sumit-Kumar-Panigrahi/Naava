const YOUTUBE_SEARCH_ENDPOINT = 'https://www.googleapis.com/youtube/v3/search';
const YOUTUBE_VIDEOS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/videos';
const MAX_QUERY_LENGTH = 100;
const MAX_ITEMS = 20;

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CACHE_MAX_ENTRIES = 200;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const DEFAULT_RATE_LIMIT_MAX = 20;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;

const SUCCESS_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
const DEPLOYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

// Only these query keys are accepted. `dpl` is an optional Vercel deployment
// routing parameter; it is validated, ignored, and never forwarded upstream.
const ALLOWED_QUERY_PARAMETERS = new Set(['q', 'order', 'recency', 'dpl']);
const ALLOWED_ORDERS = new Set(['relevance', 'viewCount', 'date']);
const RECENCY_WINDOWS_MS = {
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
  year: 365 * 24 * 60 * 60 * 1000,
};

const QUOTA_REASONS = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
  'rateLimitExceeded',
  'userRateLimitExceeded',
]);

const CONFIGURATION_REASONS = new Set([
  'keyInvalid',
  'API_KEY_INVALID',
  'ipRefererBlocked',
  'accessNotConfigured',
  'SERVICE_DISABLED',
  'PERMISSION_DENIED',
]);

function sendJson(res, status, body, headers = {}) {
  const serialized = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  res.end(serialized);
}

function sendError(res, status, code, message, headers = {}) {
  sendJson(
    res,
    status,
    { error: { code, message } },
    { 'Cache-Control': 'no-store', ...headers },
  );
}

function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  const forwardedValue = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof forwardedValue === 'string' && forwardedValue.trim()) {
    return forwardedValue.split(',')[0].trim();
  }
  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function parseQuery(req) {
  let requestUrl;
  try {
    requestUrl = new URL(req.url || '/', 'http://localhost');
  } catch {
    return { error: ['INVALID_REQUEST', 'Malformed request URL.'] };
  }

  const params = requestUrl.searchParams;
  const keys = [...new Set(params.keys())];
  if (keys.some((key) => !ALLOWED_QUERY_PARAMETERS.has(key))) {
    return {
      error: ['UNSUPPORTED_PARAMETER', 'Only q, order, and recency parameters are supported.'],
    };
  }

  if (keys.includes('dpl')) {
    const deploymentValues = params.getAll('dpl');
    if (
      deploymentValues.length !== 1 ||
      !DEPLOYMENT_ID_PATTERN.test(deploymentValues[0] || '')
    ) {
      return { error: ['UNSUPPORTED_PARAMETER', 'Unsupported platform parameter.'] };
    }
  }

  const values = params.getAll('q');
  if (values.length !== 1) {
    return { error: ['INVALID_QUERY', 'Provide exactly one q parameter.'] };
  }

  const rawQuery = values[0];
  if (rawQuery.length > 500 || hasControlCharacters(rawQuery)) {
    return { error: ['INVALID_QUERY', 'Query contains unsupported characters or is too long.'] };
  }

  const query = rawQuery.replace(/\s+/g, ' ').trim();
  if (!query) {
    return { error: ['INVALID_QUERY', 'Query parameter q is required.'] };
  }
  if (query.length > MAX_QUERY_LENGTH) {
    return { error: ['INVALID_QUERY', `Query must be ${MAX_QUERY_LENGTH} characters or fewer.`] };
  }

  const orderValues = params.getAll('order');
  if (orderValues.length > 1) {
    return { error: ['INVALID_PARAMETER', 'Provide at most one order parameter.'] };
  }
  const order = orderValues.length === 1 ? orderValues[0] : 'relevance';
  if (!ALLOWED_ORDERS.has(order)) {
    return {
      error: ['INVALID_PARAMETER', 'Parameter order must be one of: relevance, viewCount, date.'],
    };
  }

  const recencyValues = params.getAll('recency');
  if (recencyValues.length > 1) {
    return { error: ['INVALID_PARAMETER', 'Provide at most one recency parameter.'] };
  }
  const recency = recencyValues.length === 1 ? recencyValues[0] : 'any';
  if (recency !== 'any' && !Object.hasOwn(RECENCY_WINDOWS_MS, recency)) {
    return {
      error: ['INVALID_PARAMETER', 'Parameter recency must be one of: any, week, month, year.'],
    };
  }

  return { query, order, recency };
}

function extractUpstreamReasons(errorPayload) {
  const reasons = [];
  if (Array.isArray(errorPayload?.errors)) {
    for (const item of errorPayload.errors) {
      if (item?.reason) reasons.push(String(item.reason));
    }
  }
  if (Array.isArray(errorPayload?.details)) {
    for (const item of errorPayload.details) {
      if (item?.reason) reasons.push(String(item.reason));
    }
  }
  return [...new Set(reasons)].slice(0, 5);
}

function normalizePublishedAt(value) {
  if (typeof value !== 'string') return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString();
}

function normalizeItems(data) {
  const seenVideoIds = new Set();
  const seenTitleChannels = new Set();

  return data.items
    .map((item) => {
      const videoId = typeof item?.id?.videoId === 'string' ? item.id.videoId : '';
      const snippet = item?.snippet;
      if (!VIDEO_ID_PATTERN.test(videoId) || !snippet || typeof snippet.title !== 'string') {
        return null;
      }

      const channel = typeof snippet.channelTitle === 'string' ? snippet.channelTitle : '';
      const titleChannelKey = `${snippet.title.trim().toLowerCase()}|${channel.trim().toLowerCase()}`;
      if (seenVideoIds.has(videoId) || seenTitleChannels.has(titleChannelKey)) {
        return null;
      }
      seenVideoIds.add(videoId);
      seenTitleChannels.add(titleChannelKey);

      const thumbnails = snippet.thumbnails || {};
      const thumbnailUrl =
        thumbnails.high?.url ||
        thumbnails.medium?.url ||
        thumbnails.default?.url ||
        '';
      const channelId = typeof snippet.channelId === 'string' && CHANNEL_ID_PATTERN.test(snippet.channelId)
        ? snippet.channelId
        : null;

      return {
        videoId,
        title: snippet.title,
        thumbnail: typeof thumbnailUrl === 'string' ? thumbnailUrl : '',
        channel,
        channelId,
        publishedAt: normalizePublishedAt(snippet.publishedAt),
        durationSeconds: null,
      };
    })
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
}

function parseIsoDuration(value) {
  if (typeof value !== 'string') return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value);
  if (!match) return null;

  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  const seconds = Number(match[4] || 0);
  const totalSeconds = Math.round(days * 86400 + hours * 3600 + minutes * 60 + seconds);
  return totalSeconds > 0 ? totalSeconds : null;
}

async function readJsonResponse(response) {
  if (typeof response.text === 'function') {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (typeof response.json === 'function') {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }
  return null;
}

async function attachDurations(items, { apiKey, fetchImpl, timeoutMs, log }) {
  if (!items.length) return items;

  const detailsUrl = new URL(YOUTUBE_VIDEOS_ENDPOINT);
  detailsUrl.searchParams.set('part', 'contentDetails');
  detailsUrl.searchParams.set('id', items.map((item) => item.videoId).join(','));
  detailsUrl.searchParams.set('key', apiKey);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(detailsUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      log('warn', 'duration_lookup_failed', { status: response.status });
      return items;
    }

    const data = await readJsonResponse(response);
    const durations = new Map();
    if (Array.isArray(data?.items)) {
      for (const item of data.items) {
        if (typeof item?.id !== 'string') continue;
        const seconds = parseIsoDuration(item?.contentDetails?.duration);
        if (seconds !== null) durations.set(item.id, seconds);
      }
    }

    return items.map((item) => ({
      ...item,
      durationSeconds: durations.get(item.videoId) ?? null,
    }));
  } catch (error) {
    const isAbort = error?.name === 'AbortError';
    log('warn', isAbort ? 'duration_lookup_timeout' : 'duration_lookup_error', {
      errorName: typeof error?.name === 'string' ? error.name : 'Error',
    });
    return items;
  } finally {
    clearTimeout(timeout);
  }
}

export function createSearchHandler(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || ((url, init) => globalThis.fetch(url, init));
  const now = options.now || (() => Date.now());
  const logger = options.logger || console;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const cacheMaxEntries = options.cacheMaxEntries ?? DEFAULT_CACHE_MAX_ENTRIES;
  const rateLimitWindowMs = options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const rateLimitMax = options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX;
  const upstreamTimeoutMs = options.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;

  const cache = new Map();
  const rateBuckets = new Map();

  const log = (level, event, details = {}) => {
    try {
      const method = typeof logger[level] === 'function' ? level : 'error';
      logger[method](`[api/search] ${event}`, details);
    } catch {
      // Logging must never break request handling.
    }
  };

  return async function searchHandler(req, res) {
    try {
      const method = (req.method || 'GET').toUpperCase();
      if (method !== 'GET') {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Only GET requests are supported.', {
          Allow: 'GET',
        });
        return;
      }

      const parsed = parseQuery(req);
      if (parsed.error) {
        sendError(res, 400, parsed.error[0], parsed.error[1]);
        return;
      }
      const { query, order, recency } = parsed;

      const apiKey = typeof env.YOUTUBE_API_KEY === 'string' ? env.YOUTUBE_API_KEY.trim() : '';
      if (!apiKey) {
        log('error', 'missing_api_key');
        sendError(
          res,
          503,
          'CONFIGURATION_ERROR',
          'Music search is not configured on the server. Set YOUTUBE_API_KEY in the server environment.',
        );
        return;
      }

      const timestamp = now();
      const clientIp = getClientIp(req);
      const bucket = rateBuckets.get(clientIp);
      if (!bucket || bucket.resetAt <= timestamp) {
        rateBuckets.set(clientIp, { count: 1, resetAt: timestamp + rateLimitWindowMs });
      } else if (bucket.count >= rateLimitMax) {
        const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - timestamp) / 1000));
        sendError(
          res,
          429,
          'RATE_LIMITED',
          'Too many music requests. Please wait a moment and try again.',
          { 'Retry-After': String(retryAfterSeconds) },
        );
        return;
      } else {
        bucket.count += 1;
      }

      if (rateBuckets.size > 5000) {
        for (const [key, value] of rateBuckets) {
          if (value.resetAt <= timestamp) rateBuckets.delete(key);
        }
      }

      const cacheKey = `${query.toLowerCase()}|${order}|${recency}`;
      const cached = cache.get(cacheKey);
      if (cached && cached.expiresAt > timestamp) {
        cache.delete(cacheKey);
        cache.set(cacheKey, cached);
        sendJson(res, 200, cached.payload, {
          'Cache-Control': SUCCESS_CACHE_CONTROL,
          'X-Cache': 'HIT',
        });
        return;
      }
      if (cached) cache.delete(cacheKey);

      const upstreamUrl = new URL(YOUTUBE_SEARCH_ENDPOINT);
      upstreamUrl.searchParams.set('part', 'snippet');
      upstreamUrl.searchParams.set('q', query);
      upstreamUrl.searchParams.set('type', 'video');
      upstreamUrl.searchParams.set('maxResults', String(MAX_ITEMS));
      upstreamUrl.searchParams.set('videoCategoryId', '10');
      upstreamUrl.searchParams.set('order', order);
      if (recency !== 'any') {
        const publishedAfter = new Date(timestamp - RECENCY_WINDOWS_MS[recency]).toISOString();
        upstreamUrl.searchParams.set('publishedAfter', publishedAfter);
      }
      upstreamUrl.searchParams.set('key', apiKey);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), upstreamTimeoutMs);
      let upstreamResponse;
      let data = null;

      try {
        upstreamResponse = await fetchImpl(upstreamUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        data = await readJsonResponse(upstreamResponse);
      } catch (error) {
        const isAbort = error?.name === 'AbortError';
        log(isAbort ? 'warn' : 'error', isAbort ? 'upstream_timeout' : 'upstream_network_error', {
          errorName: typeof error?.name === 'string' ? error.name : 'Error',
          causeCode: typeof error?.cause?.code === 'string' ? error.cause.code : null,
        });
        if (isAbort) {
          sendError(res, 504, 'UPSTREAM_TIMEOUT', 'The music service took too long to respond. Please try again.');
        } else {
          sendError(res, 502, 'UPSTREAM_UNAVAILABLE', 'The music service is currently unavailable. Please try again later.');
        }
        return;
      } finally {
        clearTimeout(timeout);
      }

      if (!upstreamResponse.ok) {
        const reasons = extractUpstreamReasons(data?.error);
        const isQuotaError =
          upstreamResponse.status === 429 || reasons.some((reason) => QUOTA_REASONS.has(reason));
        const isConfigurationError = reasons.some((reason) => CONFIGURATION_REASONS.has(reason));

        log('error', 'upstream_error', {
          status: upstreamResponse.status,
          reasons,
        });

        if (isQuotaError) {
          sendError(
            res,
            503,
            'QUOTA_EXCEEDED',
            'Music search is temporarily unavailable because the service quota has been reached. Please try again later.',
          );
        } else if (isConfigurationError) {
          sendError(
            res,
            503,
            'CONFIGURATION_ERROR',
            'Music search is not configured correctly on the server. Please try again later.',
          );
        } else {
          sendError(res, 502, 'UPSTREAM_ERROR', 'The music service returned an error. Please try again later.');
        }
        return;
      }

      if (!data || !Array.isArray(data.items)) {
        log('error', 'invalid_upstream_response');
        sendError(res, 502, 'INVALID_UPSTREAM_RESPONSE', 'The music service returned an unexpected response.');
        return;
      }

      const normalizedItems = normalizeItems(data);
      const items = await attachDurations(normalizedItems, {
        apiKey,
        fetchImpl,
        timeoutMs: upstreamTimeoutMs,
        log,
      });

      const payload = {
        items,
        query,
        order,
        recency,
        totalResults:
          typeof data.pageInfo?.totalResults === 'number'
            ? data.pageInfo.totalResults
            : undefined,
      };

      cache.set(cacheKey, {
        payload,
        expiresAt: timestamp + cacheTtlMs,
      });
      if (cache.size > cacheMaxEntries) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
      }

      sendJson(res, 200, payload, {
        'Cache-Control': SUCCESS_CACHE_CONTROL,
        'X-Cache': 'MISS',
      });
    } catch (error) {
      log('error', 'unhandled_error', {
        errorName: typeof error?.name === 'string' ? error.name : 'Error',
      });
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };
}

export default createSearchHandler();
