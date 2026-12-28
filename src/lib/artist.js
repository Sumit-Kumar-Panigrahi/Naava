import { normalizeCatalogItems } from './catalog.js';
import { decodeHtmlEntities, isValidChannelId } from './format.js';

const COLLECTION_ID_PATTERN = /^[A-Za-z0-9:_-]{1,80}$/;

export class ArtistError extends Error {
  constructor(message, { code = 'REQUEST_FAILED', status = 0 } = {}) {
    super(message);
    this.name = 'ArtistError';
    this.code = code;
    this.status = status;
  }
}

export function buildArtistUrl({ channelId = '', name = '' } = {}) {
  const params = new URLSearchParams();
  if (isValidChannelId(channelId)) {
    params.set('channelId', channelId);
  } else {
    const trimmedName =
      typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    if (trimmedName) params.set('name', trimmedName);
  }
  const search = params.toString();
  return search ? `/api/artist?${search}` : '/api/artist';
}

function normalizeCount(value) {
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function normalizeChannel(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!isValidChannelId(raw.channelId)) return null;
  const title = decodeHtmlEntities(typeof raw.title === 'string' ? raw.title : '').trim().slice(0, 200);
  if (!title) return null;

  const thumbnail = typeof raw.thumbnail === 'string' && /^https?:\/\//i.test(raw.thumbnail)
    ? raw.thumbnail
    : '';
  const publishedAt =
    typeof raw.publishedAt === 'string' && Number.isFinite(Date.parse(raw.publishedAt))
      ? new Date(raw.publishedAt).toISOString()
      : null;
  const customUrl = typeof raw.customUrl === 'string' ? raw.customUrl.trim().slice(0, 200) : '';

  return {
    channelId: raw.channelId,
    title,
    description: decodeHtmlEntities(typeof raw.description === 'string' ? raw.description : '')
      .trim()
      .slice(0, 5000),
    customUrl,
    thumbnail,
    publishedAt,
    subscriberCount: normalizeCount(raw.subscriberCount),
    videoCount: normalizeCount(raw.videoCount),
    resolvedByName: Boolean(raw.resolvedByName),
    channelUrl: `https://www.youtube.com/channel/${raw.channelId}`,
  };
}

function normalizeCollections(rawCollections, fallbackTracks) {
  const collections = [];
  const seenIds = new Set();

  const pushCollection = (candidate) => {
    if (!candidate || typeof candidate !== 'object') return;
    const id = typeof candidate.id === 'string' && COLLECTION_ID_PATTERN.test(candidate.id)
      ? candidate.id
      : '';
    if (!id || seenIds.has(id)) return;
    const title = decodeHtmlEntities(typeof candidate.title === 'string' ? candidate.title : '')
      .trim()
      .slice(0, 120);
    if (!title) return;
    seenIds.add(id);
    const songs = normalizeCatalogItems(candidate.songs);
    collections.push({
      id,
      title,
      kind: typeof candidate.kind === 'string' ? candidate.kind.slice(0, 60) : 'channel-uploads',
      description: decodeHtmlEntities(
        typeof candidate.description === 'string' ? candidate.description : '',
      )
        .trim()
        .slice(0, 500),
      trackCount: Number.isFinite(candidate.trackCount) && candidate.trackCount >= 0
        ? Math.round(candidate.trackCount)
        : songs.length,
      songs,
    });
  };

  if (Array.isArray(rawCollections)) {
    rawCollections.forEach(pushCollection);
  }

  if (collections.length === 0 && Array.isArray(fallbackTracks)) {
    pushCollection({
      id: 'uploads',
      title: 'Channel uploads',
      kind: 'channel-uploads',
      description:
        'Videos from this YouTube channel’s public uploads playlist. Derived from YouTube channel data — not an official album or verified discography.',
      songs: fallbackTracks,
    });
  }

  return collections;
}

export function normalizeArtistPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new ArtistError('The artist service returned an unexpected response.', {
      code: 'INVALID_RESPONSE',
    });
  }

  const channel = normalizeChannel(raw.channel);
  if (!channel) {
    throw new ArtistError('The artist service returned an unexpected response.', {
      code: 'INVALID_RESPONSE',
    });
  }

  const tracks = normalizeCatalogItems(raw.tracks);
  const collections = normalizeCollections(raw.collections, tracks);

  return {
    channel,
    tracks,
    collections,
    availableUploads:
      Number.isFinite(raw.availableUploads) && raw.availableUploads >= 0
        ? Math.round(raw.availableUploads)
        : null,
    source: 'youtube-data-api',
    fetchedAt:
      typeof raw.fetchedAt === 'string' && Number.isFinite(Date.parse(raw.fetchedAt))
        ? new Date(raw.fetchedAt).toISOString()
        : null,
  };
}

const inFlightArtistRequests = new Map();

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

async function performArtistFetch(url) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ArtistError('Unable to reach the music service. Check your connection and try again.', {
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
      : 'Unable to load this artist right now. Please try again.';
    const code = typeof data?.error?.code === 'string' ? data.error.code : 'REQUEST_FAILED';
    throw new ArtistError(message, { code, status: response.status });
  }

  return normalizeArtistPayload(data);
}

export async function fetchArtist({ channelId = '', name = '' } = {}, { signal } = {}) {
  const url = buildArtistUrl({ channelId, name });
  if (url === '/api/artist') {
    throw new ArtistError('Choose a valid artist name or channel to open this profile.', {
      code: 'INVALID_QUERY',
    });
  }
  if (signal?.aborted) throw createAbortError();

  let shared = inFlightArtistRequests.get(url);
  if (!shared) {
    shared = performArtistFetch(url).finally(() => {
      if (inFlightArtistRequests.get(url) === shared) {
        inFlightArtistRequests.delete(url);
      }
    });
    inFlightArtistRequests.set(url, shared);
  }

  return raceWithAbort(shared, signal);
}

export function findCollection(artist, collectionId) {
  if (!artist || !Array.isArray(artist.collections)) return null;
  return artist.collections.find((collection) => collection.id === collectionId) || null;
}
