const YOUTUBE_SEARCH_ENDPOINT = 'https://www.googleapis.com/youtube/v3/search';
const YOUTUBE_CHANNELS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/channels';
const YOUTUBE_PLAYLIST_ITEMS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/playlistItems';
const YOUTUBE_VIDEOS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/videos';

const MAX_NAME_LENGTH = 100;
const MAX_UPLOAD_TRACKS = 12;

const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_CACHE_MAX_ENTRIES = 100;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const DEFAULT_RATE_LIMIT_MAX = 15;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;

const SUCCESS_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
const UPLOADS_PLAYLIST_PATTERN = /^UU[A-Za-z0-9_-]{22}$/;
const DEPLOYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const ALLOWED_QUERY_PARAMETERS = new Set(['channelId', 'name', 'dpl']);
const HIDDEN_TITLES = new Set(['private video', 'deleted video']);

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
      error: ['UNSUPPORTED_PARAMETER', 'Only channelId and name parameters are supported.'],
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

  const channelIdValues = params.getAll('channelId');
  if (channelIdValues.length > 1) {
    return { error: ['INVALID_PARAMETER', 'Provide at most one channelId parameter.'] };
  }
  const rawChannelId = channelIdValues.length === 1 ? channelIdValues[0] : '';
  if (rawChannelId && !CHANNEL_ID_PATTERN.test(rawChannelId)) {
    return { error: ['INVALID_PARAMETER', 'Parameter channelId is not a valid YouTube channel ID.'] };
  }

  const nameValues = params.getAll('name');
  if (nameValues.length > 1) {
    return { error: ['INVALID_PARAMETER', 'Provide at most one name parameter.'] };
  }
  const rawName = nameValues.length === 1 ? nameValues[0] : '';
  if (rawName.length > 500 || hasControlCharacters(rawName)) {
    return { error: ['INVALID_PARAMETER', 'Parameter name contains unsupported characters or is too long.'] };
  }
  const name = rawName.replace(/\s+/g, ' ').trim();
  if (name.length > MAX_NAME_LENGTH) {
    return { error: ['INVALID_PARAMETER', `Parameter name must be ${MAX_NAME_LENGTH} characters or fewer.`] };
  }

  if (!rawChannelId && !name) {
    return { error: ['INVALID_PARAMETER', 'Provide a channelId or name parameter.'] };
  }

  return { channelId: rawChannelId || '', name };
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

function parseCount(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed);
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

async function requestJson(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const data = await readJsonResponse(response);
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timeout);
  }
}

function bestThumbnail(thumbnails) {
  if (!thumbnails || typeof thumbnails !== 'object') return '';
  const url =
    thumbnails.high?.url ||
    thumbnails.medium?.url ||
    thumbnails.default?.url ||
    '';
  return typeof url === 'string' ? url : '';
}

function normalizePlaylistItems(data, fallbackChannel) {
  if (!Array.isArray(data?.items)) return [];

  const seenVideoIds = new Set();
  const seenTitleChannels = new Set();
  const tracks = [];

  for (const item of data.items) {
    const videoId = item?.contentDetails?.videoId || item?.snippet?.resourceId?.videoId;
    const snippet = item?.snippet;
    if (typeof videoId !== 'string' || !VIDEO_ID_PATTERN.test(videoId) || !snippet) continue;
    if (typeof snippet.title !== 'string') continue;
    const title = snippet.title.trim();
    if (!title || HIDDEN_TITLES.has(title.toLowerCase())) continue;

    const channel = typeof snippet.channelTitle === 'string' ? snippet.channelTitle : fallbackChannel;
    const titleChannelKey = `${title.toLowerCase()}|${channel.toLowerCase()}`;
    if (seenVideoIds.has(videoId) || seenTitleChannels.has(titleChannelKey)) continue;
    seenVideoIds.add(videoId);
    seenTitleChannels.add(titleChannelKey);

    const channelId =
      typeof snippet.channelId === 'string' && CHANNEL_ID_PATTERN.test(snippet.channelId)
        ? snippet.channelId
        : typeof snippet.videoOwnerChannelId === 'string' && CHANNEL_ID_PATTERN.test(snippet.videoOwnerChannelId)
          ? snippet.videoOwnerChannelId
          : null;

    tracks.push({
      videoId,
      title: snippet.title,
      channel,
      channelId,
      thumbnail: bestThumbnail(snippet.thumbnails),
      publishedAt: normalizePublishedAt(
        item?.contentDetails?.videoPublishedAt || snippet.publishedAt,
      ),
      durationSeconds: null,
    });

    if (tracks.length >= MAX_UPLOAD_TRACKS) break;
  }

  return tracks;
}

async function attachDurations(tracks, { apiKey, fetchImpl, timeoutMs, log }) {
  if (!tracks.length) return tracks;

  const detailsUrl = new URL(YOUTUBE_VIDEOS_ENDPOINT);
  detailsUrl.searchParams.set('part', 'contentDetails');
  detailsUrl.searchParams.set('id', tracks.map((track) => track.videoId).join(','));
  detailsUrl.searchParams.set('key', apiKey);

  try {
    const result = await requestJson(fetchImpl, detailsUrl, timeoutMs);
    if (!result.ok) {
      log('warn', 'duration_lookup_failed', { status: result.status });
      return tracks;
    }
    const durations = new Map();
    if (Array.isArray(result.data?.items)) {
      for (const item of result.data.items) {
        if (typeof item?.id !== 'string') continue;
        const seconds = parseIsoDuration(item?.contentDetails?.duration);
        if (seconds !== null) durations.set(item.id, seconds);
      }
    }
    return tracks.map((track) => ({
      ...track,
      durationSeconds: durations.get(track.videoId) ?? null,
    }));
  } catch (error) {
    const isAbort = error?.name === 'AbortError';
    log('warn', isAbort ? 'duration_lookup_timeout' : 'duration_lookup_error', {
      errorName: typeof error?.name === 'string' ? error.name : 'Error',
    });
    return tracks;
  }
}

export function createArtistHandler(options = {}) {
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
      logger[method](`[api/artist] ${event}`, details);
    } catch {
      // Logging must never break request handling.
    }
  };

  const forwardUpstreamError = (res, status, data) => {
    const reasons = extractUpstreamReasons(data?.error);
    const isQuotaError =
      status === 429 || reasons.some((reason) => QUOTA_REASONS.has(reason));
    const isConfigurationError = reasons.some((reason) => CONFIGURATION_REASONS.has(reason));

    log('error', 'upstream_error', { status, reasons });

    if (isQuotaError) {
      sendError(
        res,
        503,
        'QUOTA_EXCEEDED',
        'Artist information is temporarily unavailable because the service quota has been reached. Please try again later.',
      );
    } else if (isConfigurationError) {
      sendError(
        res,
        503,
        'CONFIGURATION_ERROR',
        'Artist information is not configured correctly on the server. Please try again later.',
      );
    } else {
      sendError(res, 502, 'UPSTREAM_ERROR', 'The music service returned an error. Please try again later.');
    }
  };

  return async function artistHandler(req, res) {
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
      const { channelId: requestedChannelId, name } = parsed;

      const apiKey = typeof env.YOUTUBE_API_KEY === 'string' ? env.YOUTUBE_API_KEY.trim() : '';
      if (!apiKey) {
        log('error', 'missing_api_key');
        sendError(
          res,
          503,
          'CONFIGURATION_ERROR',
          'Artist information is not configured on the server. Set YOUTUBE_API_KEY in the server environment.',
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
          'Too many artist requests. Please wait a moment and try again.',
          { 'Retry-After': String(retryAfterSeconds) },
        );
        return;
      } else {
        bucket.count += 1;
      }

      if (rateBuckets.size > 2000) {
        for (const [key, value] of rateBuckets) {
          if (value.resetAt <= timestamp) rateBuckets.delete(key);
        }
      }

      const cacheKey = requestedChannelId
        ? `id:${requestedChannelId}`
        : `name:${name.toLowerCase()}`;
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

      let channelId = requestedChannelId;
      let resolvedChannelTitle = '';

      if (!channelId) {
        const searchUrl = new URL(YOUTUBE_SEARCH_ENDPOINT);
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'channel');
        searchUrl.searchParams.set('q', name);
        searchUrl.searchParams.set('maxResults', '1');
        searchUrl.searchParams.set('key', apiKey);

        let searchResult;
        try {
          searchResult = await requestJson(fetchImpl, searchUrl, upstreamTimeoutMs);
        } catch (error) {
          const isAbort = error?.name === 'AbortError';
          log(isAbort ? 'warn' : 'error', isAbort ? 'upstream_timeout' : 'upstream_network_error', {
            stage: 'channel_search',
            errorName: typeof error?.name === 'string' ? error.name : 'Error',
            causeCode: typeof error?.cause?.code === 'string' ? error.cause.code : null,
          });
          if (isAbort) {
            sendError(res, 504, 'UPSTREAM_TIMEOUT', 'The music service took too long to respond. Please try again.');
          } else {
            sendError(res, 502, 'UPSTREAM_UNAVAILABLE', 'The music service is currently unavailable. Please try again later.');
          }
          return;
        }

        if (!searchResult.ok) {
          forwardUpstreamError(res, searchResult.status, searchResult.data);
          return;
        }
        if (!searchResult.data || !Array.isArray(searchResult.data.items)) {
          log('error', 'invalid_upstream_response', { stage: 'channel_search' });
          sendError(res, 502, 'INVALID_UPSTREAM_RESPONSE', 'The music service returned an unexpected response.');
          return;
        }

        const match = searchResult.data.items.find((item) => {
          const candidateId = item?.id?.channelId;
          return typeof candidateId === 'string' && CHANNEL_ID_PATTERN.test(candidateId);
        });
        if (!match) {
          sendError(res, 404, 'ARTIST_NOT_FOUND', 'No matching YouTube channel was found for that artist name.');
          return;
        }
        channelId = match.id.channelId;
        resolvedChannelTitle = typeof match.snippet?.title === 'string' ? match.snippet.title : '';
      }

      const channelUrl = new URL(YOUTUBE_CHANNELS_ENDPOINT);
      channelUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
      channelUrl.searchParams.set('id', channelId);
      channelUrl.searchParams.set('key', apiKey);

      let channelResult;
      try {
        channelResult = await requestJson(fetchImpl, channelUrl, upstreamTimeoutMs);
      } catch (error) {
        const isAbort = error?.name === 'AbortError';
        log(isAbort ? 'warn' : 'error', isAbort ? 'upstream_timeout' : 'upstream_network_error', {
          stage: 'channel_details',
          errorName: typeof error?.name === 'string' ? error.name : 'Error',
          causeCode: typeof error?.cause?.code === 'string' ? error.cause.code : null,
        });
        if (isAbort) {
          sendError(res, 504, 'UPSTREAM_TIMEOUT', 'The music service took too long to respond. Please try again.');
        } else {
          sendError(res, 502, 'UPSTREAM_UNAVAILABLE', 'The music service is currently unavailable. Please try again later.');
        }
        return;
      }

      if (!channelResult.ok) {
        forwardUpstreamError(res, channelResult.status, channelResult.data);
        return;
      }
      if (!channelResult.data || !Array.isArray(channelResult.data.items)) {
        log('error', 'invalid_upstream_response', { stage: 'channel_details' });
        sendError(res, 502, 'INVALID_UPSTREAM_RESPONSE', 'The music service returned an unexpected response.');
        return;
      }

      const channelItem = channelResult.data.items[0];
      const snippet = channelItem?.snippet;
      if (
        !channelItem ||
        channelItem.id !== channelId ||
        !snippet ||
        typeof snippet.title !== 'string' ||
        !snippet.title.trim()
      ) {
        sendError(res, 404, 'ARTIST_NOT_FOUND', 'That YouTube channel could not be found or is unavailable.');
        return;
      }

      const uploadsPlaylistId = channelItem?.contentDetails?.relatedPlaylists?.uploads;
      let tracks = [];
      let availableUploads = null;

      if (typeof uploadsPlaylistId === 'string' && UPLOADS_PLAYLIST_PATTERN.test(uploadsPlaylistId)) {
        const uploadsUrl = new URL(YOUTUBE_PLAYLIST_ITEMS_ENDPOINT);
        uploadsUrl.searchParams.set('part', 'snippet,contentDetails');
        uploadsUrl.searchParams.set('playlistId', uploadsPlaylistId);
        uploadsUrl.searchParams.set('maxResults', String(MAX_UPLOAD_TRACKS));
        uploadsUrl.searchParams.set('key', apiKey);

        try {
          const uploadsResult = await requestJson(fetchImpl, uploadsUrl, upstreamTimeoutMs);
          if (uploadsResult.ok && Array.isArray(uploadsResult.data?.items)) {
            const normalizedTracks = normalizePlaylistItems(uploadsResult.data, snippet.title);
            tracks = await attachDurations(normalizedTracks, {
              apiKey,
              fetchImpl,
              timeoutMs: upstreamTimeoutMs,
              log,
            });
            if (Number.isFinite(uploadsResult.data?.pageInfo?.totalResults)) {
              availableUploads = uploadsResult.data.pageInfo.totalResults;
            }
          } else if (!uploadsResult.ok) {
            const reasons = extractUpstreamReasons(uploadsResult.data?.error);
            log('warn', 'uploads_unavailable', { status: uploadsResult.status, reasons });
          }
        } catch (error) {
          const isAbort = error?.name === 'AbortError';
          log('warn', isAbort ? 'uploads_timeout' : 'uploads_error', {
            errorName: typeof error?.name === 'string' ? error.name : 'Error',
          });
        }
      }

      const customUrl = typeof snippet.customUrl === 'string' ? snippet.customUrl.trim().slice(0, 200) : '';
      const description = typeof snippet.description === 'string' ? snippet.description.slice(0, 5000) : '';
      const subscriberCount =
        channelItem?.statistics?.hiddenSubscriberCount === true
          ? null
          : parseCount(channelItem?.statistics?.subscriberCount);
      const videoCount = parseCount(channelItem?.statistics?.videoCount);

      const payload = {
        channel: {
          channelId,
          title: snippet.title,
          description,
          customUrl,
          thumbnail: bestThumbnail(snippet.thumbnails),
          publishedAt: normalizePublishedAt(snippet.publishedAt),
          subscriberCount,
          videoCount,
          resolvedByName: !requestedChannelId,
          resolvedChannelTitle: resolvedChannelTitle || snippet.title,
        },
        tracks,
        collections: [
          {
            id: 'uploads',
            title: 'Channel uploads',
            kind: 'channel-uploads',
            description:
              'Recent videos from this YouTube channel’s public uploads playlist, ordered newest first. Derived from YouTube channel data — not an official album or verified discography.',
            trackCount: availableUploads ?? tracks.length,
            songs: tracks,
          },
        ],
        availableUploads,
        source: 'youtube-data-api',
        fetchedAt: new Date(timestamp).toISOString(),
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

export default createArtistHandler();
