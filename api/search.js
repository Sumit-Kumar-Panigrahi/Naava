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

const DAILY_QUOTA_REASONS = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
]);

const RATE_LIMIT_REASONS = new Set([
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

// Verified channel IDs only. Do not invent IDs or fall back to spoofable display names.
const VERIFIED_ARIJIT_CHANNEL_IDS = new Set([]);

const COMPILATION_TITLE_PATTERN = /\b(?:jukebox|mashup|non[\s-]?stop|compilation|best\s+of|evergreen\s+hits|full\s+album|audio\s+jukebox|video\s+jukebox|all\s+songs|back[\s-]?to[\s-]?back|playlist|mixtape)\b/i;
const REMASTER_DESCRIPTION_PATTERN = /\b(?:remastered|re-?release[d]?|compilation|jukebox|best\s+of|evergreen\s+hits|non[\s-]?stop|collection|anniversary\s+edition)\b/i;
const COVER_OR_TRIBUTE_PATTERN = /\b(?:cover\s+by|cover\s+version|tribute\s+to|unplugged\s+cover|recreated\s+by|sung\s+by\s+(?!arijit\s+singh\b)|vocals?\s+by\s+(?!arijit\s+singh\b)|karaoke|instrumental|8d\s+audio|slowed\s*(?:\+|&|and)\s*reverb)\b/i;
const CREDIT_STOP_SECTION_PATTERN = /^(?:original\s+(?:song|track|music)?\s*credits?|cover\s+credits?|recreation\s+credits?|credits\s+for\s+original|follow\s+us|subscribe|listen\s+on|stream\s+on|available\s+on|enjoy\s+&\s+stay\s+connected|also\s+watch|tracklist|songs?\s+list)\b/i;
const HINDI_EVIDENCE_PATTERN = /\b(?:hindi|bollywood)\b|[\u0900-\u097F]/i;
const NON_HINDI_LANGUAGE_PATTERN = /\b(?:language\s*[:\-–—]\s*(?:tamil|telugu|malayalam|kannada|punjabi|bengali|marathi|gujarati|bhojpuri|odia|oriya|urdu|english)|tamil\s+song|telugu\s+song|malayalam\s+song|kannada\s+song|punjabi\s+song|bengali\s+song|marathi\s+song|gujarati\s+song|bhojpuri\s+song|odia\s+song)\b/i;

function isCompilationOrMashup(snippet) {
  const title = typeof snippet?.title === 'string' ? snippet.title : '';
  const description = typeof snippet?.description === 'string' ? snippet.description : '';
  if (COMPILATION_TITLE_PATTERN.test(title)) return true;
  if (REMASTER_DESCRIPTION_PATTERN.test(description)) return true;
  return false;
}

function isCoverOrTribute(snippet) {
  const title = typeof snippet?.title === 'string' ? snippet.title : '';
  if (/\b(?:cover|tribute|karaoke|instrumental|recreated|parody|mashup|jukebox|8d\s+audio|slowed\s*(?:\+|&|and)\s*reverb)\b/i.test(title)) {
    return true;
  }
  const description = typeof snippet?.description === 'string' ? snippet.description : '';
  return COVER_OR_TRIBUTE_PATTERN.test(description);
}

function hasCredibleHindiEvidence(snippet) {
  if (!snippet || typeof snippet !== 'object') return false;
  const title = typeof snippet.title === 'string' ? snippet.title : '';
  const description = typeof snippet.description === 'string' ? snippet.description : '';
  const tags = Array.isArray(snippet.tags) ? snippet.tags.join(' ') : '';
  const combined = `${title}\n${description}\n${tags}`;

  if (NON_HINDI_LANGUAGE_PATTERN.test(combined)) return false;

  // Explicit language metadata line takes precedence.
  const explicitLanguage = /\blanguage\s*[:\-–—]\s*([a-z]+)/i.exec(description);
  if (explicitLanguage) {
    return explicitLanguage[1].toLowerCase() === 'hindi';
  }

  return HINDI_EVIDENCE_PATTERN.test(combined);
}

function extractArtistCredit(snippet) {
  if (!snippet || typeof snippet !== 'object') return null;
  if (isCoverOrTribute(snippet)) return null;

  const description = typeof snippet.description === 'string' ? snippet.description : '';
  const channelId = typeof snippet.channelId === 'string' ? snippet.channelId.trim() : '';

  if (description) {
    const lines = description.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

    // 1. Check YouTube Music / Topic structured line right after "Provided to YouTube by"
    const providedIndex = lines.findIndex((line) => /^provided to youtube by\b/i.test(line));
    if (providedIndex >= 0) {
      const nextLine = lines[providedIndex + 1] || '';
      const dotIndex = nextLine.indexOf('·');
      if (dotIndex !== -1) {
        const afterDot = nextLine.slice(dotIndex + 1).trim().slice(0, 200);
        if (afterDot) return afterDot;
      }
    }

    // 2. Extract only the PRIMARY singer/vocal credit block before any original/cover/promo section.
    const primaryCreditPattern = /^(?:singers?|vocals?|sung\s+by|performed\s+by)\s*[:\-–—]\s*(.+)$/i;
    for (const line of lines) {
      if (CREDIT_STOP_SECTION_PATTERN.test(line)) break;
      if (/\boriginal\b/i.test(line)) continue;
      const match = primaryCreditPattern.exec(line);
      if (match && match[1]) {
        const value = match[1].trim().slice(0, 200);
        if (value) return value;
      }
    }
  }

  // 3. Channel fallback only for explicitly verified channel IDs (never display name).
  if (channelId && VERIFIED_ARIJIT_CHANNEL_IDS.has(channelId)) {
    return 'Arijit Singh';
  }

  return null;
}

function extractReleaseYear(snippet) {
  if (!snippet || typeof snippet !== 'object') return null;
  if (isCompilationOrMashup(snippet)) return null;

  const description = typeof snippet.description === 'string' ? snippet.description : '';
  if (!description) return null;

  const isValidYear = (raw) => {
    const year = Number.parseInt(raw, 10);
    return Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
  };

  // 1. YouTube Music / Topic structured release line: "Released on: 1995-10-20"
  const releasedOnMatch = /\breleased\s+on\s*[:\-–—]\s*(\d{4})(?:-\d{2}-\d{2})?/i.exec(description);
  if (releasedOnMatch) {
    const year = isValidYear(releasedOnMatch[1]);
    if (year) return year;
  }

  // 2. Explicit original release year / film / movie release line
  const originalReleaseMatch = /\boriginal\s+(?:release(?:\s+date|\s+year)?|year)\s*[:\-–—]\s*[^\r\n]{0,40}?\b((?:19|20)\d{2})\b/i.exec(description);
  if (originalReleaseMatch) {
    const year = isValidYear(originalReleaseMatch[1]);
    if (year) return year;
  }

  const mediaMatch = /\b(?:film|movie)\s*[:\-–—]\s*[^\r\n]{1,80}?\(((?:19|20)\d{2})\)/i.exec(description);
  if (mediaMatch) {
    const year = isValidYear(mediaMatch[1]);
    if (year) return year;
  }

  // 3. Explicit "Release Date:" / "Release Year:" label (excluding remaster/re-release lines)
  const lines = description.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const labelPattern = /^(?:release\s+date|release\s+year|year\s+of\s+release|movie\s+year)\s*[:\-–—]\s*([^\r\n]{1,40})$/i;
  for (const line of lines) {
    if (/\b(?:remaster|re-?release|compilation|award|edition)\b/i.test(line)) continue;
    const match = labelPattern.exec(line);
    if (!match) continue;
    const yearMatch = /\b((?:19|20)\d{2})\b/.exec(match[1]);
    if (yearMatch) {
      const year = isValidYear(yearMatch[1]);
      if (year) return year;
    }
  }

  // Intentionally do NOT fall back to ℗ / © copyright lines alone because
  // re-releases and compilations often carry a later or 90s copyright year.
  return null;
}

async function attachDurations(items, { apiKey, fetchImpl, timeoutMs, log }) {
  if (!items.length) return items;

  const detailsUrl = new URL(YOUTUBE_VIDEOS_ENDPOINT);
  detailsUrl.searchParams.set('part', 'contentDetails,snippet');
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
    const details = new Map();
    if (Array.isArray(data?.items)) {
      for (const item of data.items) {
        if (typeof item?.id !== 'string') continue;
        const seconds = parseIsoDuration(item?.contentDetails?.duration);
        const artistCredit = extractArtistCredit(item?.snippet);
        const releaseYear = extractReleaseYear(item?.snippet);
        details.set(item.id, {
          durationSeconds: seconds,
          artistCredit,
          releaseYear,
          isHindi: hasCredibleHindiEvidence(item?.snippet),
          isCompilation: isCompilationOrMashup(item?.snippet),
          isCover: isCoverOrTribute(item?.snippet),
        });
      }
    }

    return items.map((item) => {
      const info = details.get(item.videoId);
      return {
        ...item,
        durationSeconds: info?.durationSeconds ?? null,
        artistCredit: info?.artistCredit ?? null,
        releaseYear: info?.releaseYear ?? null,
        isHindi: Boolean(info?.isHindi),
        isCompilation: Boolean(info?.isCompilation),
        isCover: Boolean(info?.isCover),
      };
    });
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
  const inFlight = new Map();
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

      const pendingRequest = inFlight.get(cacheKey);
      if (pendingRequest) {
        const shared = await pendingRequest;
        if (shared.ok) {
          sendJson(res, 200, shared.payload, {
            'Cache-Control': SUCCESS_CACHE_CONTROL,
            'X-Cache': 'COALESCED',
          });
        } else {
          sendError(res, shared.status, shared.code, shared.message, shared.headers);
        }
        return;
      }

      const fetchAndCache = async () => {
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
            return {
              ok: false,
              status: 504,
              code: 'UPSTREAM_TIMEOUT',
              message: 'The music service took too long to respond. Please try again.',
            };
          }
          return {
            ok: false,
            status: 502,
            code: 'UPSTREAM_UNAVAILABLE',
            message: 'The music service is currently unavailable. Please try again later.',
          };
        } finally {
          clearTimeout(timeout);
        }

        if (!upstreamResponse.ok) {
          const reasons = extractUpstreamReasons(data?.error);
          const isDailyQuotaError = reasons.some((reason) => DAILY_QUOTA_REASONS.has(reason));
          const isRateLimitError =
            !isDailyQuotaError &&
            (upstreamResponse.status === 429 || reasons.some((reason) => RATE_LIMIT_REASONS.has(reason)));
          const isConfigurationError = reasons.some((reason) => CONFIGURATION_REASONS.has(reason));

          log('error', 'upstream_error', {
            status: upstreamResponse.status,
            reasons,
          });

          if (isDailyQuotaError) {
            return {
              ok: false,
              status: 503,
              code: 'QUOTA_EXCEEDED',
              message: 'The daily YouTube music quota has been reached. Search and new releases will resume after the daily reset. Please try again later.',
            };
          }
          if (isRateLimitError) {
            return {
              ok: false,
              status: 429,
              code: 'RATE_LIMITED',
              message: 'YouTube is temporarily rate limiting requests. Please wait a moment and try again.',
              headers: { 'Retry-After': '60' },
            };
          }
          if (isConfigurationError) {
            return {
              ok: false,
              status: 503,
              code: 'CONFIGURATION_ERROR',
              message: 'Music search is not configured correctly on the server. Please try again later.',
            };
          }
          return {
            ok: false,
            status: 502,
            code: 'UPSTREAM_ERROR',
            message: 'The music service returned an error. Please try again later.',
          };
        }

        if (!data || !Array.isArray(data.items)) {
          log('error', 'invalid_upstream_response');
          return {
            ok: false,
            status: 502,
            code: 'INVALID_UPSTREAM_RESPONSE',
            message: 'The music service returned an unexpected response.',
          };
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

        return { ok: true, payload };
      };

      const requestPromise = fetchAndCache();
      inFlight.set(cacheKey, requestPromise);
      let result;
      try {
        result = await requestPromise;
      } finally {
        if (inFlight.get(cacheKey) === requestPromise) {
          inFlight.delete(cacheKey);
        }
      }

      if (!result.ok) {
        sendError(res, result.status, result.code, result.message, result.headers);
        return;
      }

      sendJson(res, 200, result.payload, {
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
