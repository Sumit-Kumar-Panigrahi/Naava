import { decodeHtmlEntities, isValidChannelId, isValidVideoId } from './format.js';

const ALLOWED_ORDERS = new Set(['relevance', 'viewCount', 'date']);
const ALLOWED_RECENCIES = new Set(['any', 'week', 'month', 'year']);

export class CatalogError extends Error {
  constructor(message, { code = 'REQUEST_FAILED', status = 0 } = {}) {
    super(message);
    this.name = 'CatalogError';
    this.code = code;
    this.status = status;
  }
}

export function buildCatalogUrl({ query, order = 'relevance', recency = 'any' } = {}) {
  const params = new URLSearchParams();
  const trimmedQuery = typeof query === 'string' ? query.trim() : '';
  if (trimmedQuery) params.set('q', trimmedQuery);
  if (ALLOWED_ORDERS.has(order) && order !== 'relevance') params.set('order', order);
  if (ALLOWED_RECENCIES.has(recency) && recency !== 'any') params.set('recency', recency);
  const search = params.toString();
  return search ? `/api/search?${search}` : '/api/search';
}

function normalizeCatalogItem(item) {
  if (!item || typeof item !== 'object') return null;
  if (!isValidVideoId(item.videoId)) return null;
  if (typeof item.title !== 'string' || !item.title.trim()) return null;

  const title = decodeHtmlEntities(item.title).trim().slice(0, 500);
  const channel = typeof item.channel === 'string'
    ? decodeHtmlEntities(item.channel).trim().slice(0, 200)
    : '';
  const thumbnail = typeof item.thumbnail === 'string' && /^https?:\/\//i.test(item.thumbnail)
    ? item.thumbnail
    : '';
  const durationSeconds = Number.isFinite(item.durationSeconds) && item.durationSeconds > 0
    ? Math.round(item.durationSeconds)
    : null;
  const publishedAt = typeof item.publishedAt === 'string' && Number.isFinite(Date.parse(item.publishedAt))
    ? new Date(item.publishedAt).toISOString()
    : null;
  const artistCredit = typeof item.artistCredit === 'string' && item.artistCredit.trim()
    ? decodeHtmlEntities(item.artistCredit).trim().slice(0, 300)
    : null;
  const releaseYear = Number.isInteger(item.releaseYear) && item.releaseYear >= 1900 && item.releaseYear <= 2100
    ? item.releaseYear
    : null;

  return {
    videoId: item.videoId,
    title,
    channel,
    channelId: isValidChannelId(item.channelId) ? item.channelId : null,
    thumbnail,
    durationSeconds,
    publishedAt,
    artistCredit,
    releaseYear,
    isHindi: Boolean(item.isHindi),
    isCompilation: Boolean(item.isCompilation),
    isCover: Boolean(item.isCover),
  };
}

export function normalizeCatalogItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const seenVideoIds = new Set();
  const seenTitleChannels = new Set();
  const normalized = [];

  for (const rawItem of rawItems) {
    const item = normalizeCatalogItem(rawItem);
    if (!item) continue;
    const titleChannelKey = `${item.title.toLowerCase()}|${item.channel.toLowerCase()}`;
    if (seenVideoIds.has(item.videoId) || seenTitleChannels.has(titleChannelKey)) continue;
    seenVideoIds.add(item.videoId);
    seenTitleChannels.add(titleChannelKey);
    normalized.push(item);
  }

  return normalized;
}

const inFlightCatalogRequests = new Map();

function createAbortError() {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function raceWithAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

async function performCatalogFetch(url, query) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new CatalogError('Unable to reach the music service. Check your connection and try again.', {
      code: 'NETWORK_ERROR',
    });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message = typeof data?.error?.message === 'string'
      ? data.error.message
      : 'Unable to load music right now. Please try again.';
    const code = typeof data?.error?.code === 'string' ? data.error.code : 'REQUEST_FAILED';
    throw new CatalogError(message, { code, status: response.status });
  }

  if (!data || !Array.isArray(data.items)) {
    throw new CatalogError('The music service returned an unexpected response.', {
      code: 'INVALID_RESPONSE',
      status: response.status,
    });
  }

  return {
    items: normalizeCatalogItems(data.items),
    query: typeof data.query === 'string' ? data.query : query,
    totalResults: Number.isFinite(data.totalResults) ? data.totalResults : null,
  };
}

export async function fetchCatalog({ query, order = 'relevance', recency = 'any' }, { signal } = {}) {
  const url = buildCatalogUrl({ query, order, recency });
  if (signal?.aborted) throw createAbortError();

  let shared = inFlightCatalogRequests.get(url);
  if (!shared) {
    shared = performCatalogFetch(url, query).finally(() => {
      if (inFlightCatalogRequests.get(url) === shared) {
        inFlightCatalogRequests.delete(url);
      }
    });
    inFlightCatalogRequests.set(url, shared);
  }

  return raceWithAbort(shared, signal);
}
