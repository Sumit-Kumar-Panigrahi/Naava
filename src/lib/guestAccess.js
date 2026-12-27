import { isValidVideoId } from './format.js';

export const GUEST_PLAY_LIMIT = 3;
export const GUEST_PLAYS_STORAGE_KEY = 'naava_guest_plays';
const GUEST_PLAYS_ENDPOINT = '/api/guest-plays';

export function normalizeGuestVideoIds(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const ids = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !isValidVideoId(item) || seen.has(item)) continue;
    seen.add(item);
    ids.push(item);
    if (ids.length >= GUEST_PLAY_LIMIT) break;
  }
  return ids;
}

export function mergeGuestVideoIds(first, second) {
  return normalizeGuestVideoIds([
    ...(Array.isArray(first) ? first : []),
    ...(Array.isArray(second) ? second : []),
  ]);
}

export function readStoredGuestPlays() {
  try {
    const raw = window.localStorage.getItem(GUEST_PLAYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return normalizeGuestVideoIds(parsed);
  } catch {
    return [];
  }
}

export function writeStoredGuestPlays(videoIds) {
  const safeIds = normalizeGuestVideoIds(videoIds);
  try {
    window.localStorage.setItem(GUEST_PLAYS_STORAGE_KEY, JSON.stringify(safeIds));
  } catch {
    // Ignore storage failures in restricted browsing contexts.
  }
  return safeIds;
}

export function hasReachedGuestLimit(videoIds) {
  return normalizeGuestVideoIds(videoIds).length >= GUEST_PLAY_LIMIT;
}

export function canGuestPlaySong(videoIds, videoId) {
  if (!isValidVideoId(videoId)) return true;
  const safeIds = normalizeGuestVideoIds(videoIds);
  if (safeIds.length < GUEST_PLAY_LIMIT) return true;
  return safeIds.includes(videoId);
}

export function recordGuestPlayLocal(videoIds, videoId) {
  const safeIds = normalizeGuestVideoIds(videoIds);
  if (!isValidVideoId(videoId)) {
    return { videoIds: safeIds, added: false, limitReached: safeIds.length >= GUEST_PLAY_LIMIT };
  }
  if (safeIds.includes(videoId)) {
    return { videoIds: safeIds, added: false, limitReached: safeIds.length >= GUEST_PLAY_LIMIT };
  }
  if (safeIds.length >= GUEST_PLAY_LIMIT) {
    return { videoIds: safeIds, added: false, limitReached: true };
  }
  const nextIds = [...safeIds, videoId];
  writeStoredGuestPlays(nextIds);
  return { videoIds: nextIds, added: true, limitReached: nextIds.length >= GUEST_PLAY_LIMIT };
}

export async function fetchServerGuestPlays({ signal } = {}) {
  try {
    const response = await fetch(GUEST_PLAYS_ENDPOINT, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || typeof data !== 'object') return null;
    if (data.authenticated) {
      return { authenticated: true, videoIds: [] };
    }
    return {
      authenticated: false,
      videoIds: normalizeGuestVideoIds(data.videoIds),
    };
  } catch {
    return null;
  }
}

export async function reportServerGuestPlay(videoId) {
  if (!isValidVideoId(videoId)) return null;
  try {
    const response = await fetch(GUEST_PLAYS_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ videoId }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || typeof data !== 'object') return null;
    if (data.authenticated) {
      return { authenticated: true, videoIds: [], allowed: true };
    }
    return {
      authenticated: false,
      allowed: Boolean(data.allowed),
      videoIds: normalizeGuestVideoIds(data.videoIds),
    };
  } catch {
    return null;
  }
}
