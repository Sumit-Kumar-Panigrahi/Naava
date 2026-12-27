import { isValidChannelId, isValidVideoId } from './format.js';

export const LIBRARY_STORAGE_KEY = 'naava_library_v1';
export const LIBRARY_VERSION = 1;
export const LEGACY_LIKED_KEY = 'rhythmflow_liked';
export const LEGACY_RECENT_KEY = 'rhythmflow_recent';
export const MAX_RECENT_SONGS = 50;
export const MAX_PLAYLIST_SONGS = 500;

const PLAYLIST_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function validIso(value) {
  if (typeof value !== 'string') return '';
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return '';
  return new Date(timestamp).toISOString();
}

function normalizeTimestamp(value, fallback) {
  return validIso(value) || fallback;
}

function normalizeHttpUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return '';
  return value.trim().slice(0, 1000);
}

function normalizeDuration(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.round(seconds);
}

export function createPlaylistId() {
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function sanitizeSong(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!isValidVideoId(raw.videoId)) return null;
  const title = cleanText(raw.title, 500);
  if (!title) return null;

  return {
    videoId: raw.videoId,
    title,
    channel: cleanText(raw.channel, 200),
    channelId: isValidChannelId(raw.channelId) ? raw.channelId : null,
    thumbnail: normalizeHttpUrl(raw.thumbnail),
    publishedAt: validIso(raw.publishedAt) || null,
    durationSeconds: normalizeDuration(raw.durationSeconds),
  };
}

function sanitizeLikedSongs(raw, fallbackNow) {
  const result = {};
  if (!raw || typeof raw !== 'object') return result;

  const entries = Array.isArray(raw)
    ? raw.map((song) => [song?.videoId, song])
    : Object.entries(raw);

  for (const [key, value] of entries) {
    const song = sanitizeSong(value);
    if (!song) continue;
    if (key && key !== song.videoId) continue;
    result[song.videoId] = {
      ...song,
      likedAt: normalizeTimestamp(value.likedAt ?? value.liked_at, fallbackNow),
    };
  }
  return result;
}

export function sanitizePlaylist(raw, fallbackNow) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = cleanText(raw.name, 80);
  if (!name) return null;

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const id = PLAYLIST_ID_PATTERN.test(rawId) ? rawId : createPlaylistId();
  const seen = new Set();
  const songs = [];
  if (Array.isArray(raw.songs)) {
    for (const candidate of raw.songs) {
      const song = sanitizeSong(candidate);
      if (!song || seen.has(song.videoId)) continue;
      seen.add(song.videoId);
      songs.push(song);
      if (songs.length >= MAX_PLAYLIST_SONGS) break;
    }
  }

  const createdAt = normalizeTimestamp(raw.createdAt ?? raw.created_at, fallbackNow);
  const updatedAt = normalizeTimestamp(raw.updatedAt ?? raw.updated_at, createdAt);
  const requestedCover = typeof raw.coverVideoId === 'string' ? raw.coverVideoId : '';
  const coverVideoId = seen.has(requestedCover) ? requestedCover : null;

  return {
    id,
    name,
    description: cleanText(raw.description, 500),
    coverVideoId,
    songs,
    createdAt,
    updatedAt: updatedAt < createdAt ? createdAt : updatedAt,
  };
}

function sanitizePlaylists(raw, fallbackNow) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  const seenIds = new Set();
  for (const candidate of raw) {
    const playlist = sanitizePlaylist(candidate, fallbackNow);
    if (!playlist || seenIds.has(playlist.id)) continue;
    seenIds.add(playlist.id);
    result.push(playlist);
  }
  return result;
}

function sanitizeRecentSongs(raw, fallbackNow) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const fallbackTime = Date.parse(fallbackNow);
  const songs = [];

  raw.forEach((candidate, index) => {
    const song = sanitizeSong(candidate);
    if (!song || seen.has(song.videoId)) return;
    seen.add(song.videoId);
    const fallback = new Date(fallbackTime - index * 1000).toISOString();
    songs.push({
      ...song,
      playedAt: normalizeTimestamp(candidate.playedAt ?? candidate.played_at, fallback),
    });
  });

  return songs
    .map((song, index) => ({ song, index }))
    .sort((left, right) => {
      const difference = Date.parse(right.song.playedAt) - Date.parse(left.song.playedAt);
      return difference !== 0 ? difference : left.index - right.index;
    })
    .slice(0, MAX_RECENT_SONGS)
    .map((entry) => entry.song);
}

function sanitizeTombstones(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const liked = {};
  const playlists = {};
  if (source.liked && typeof source.liked === 'object' && !Array.isArray(source.liked)) {
    for (const [videoId, at] of Object.entries(source.liked)) {
      if (!isValidVideoId(videoId)) continue;
      const timestamp = validIso(at);
      if (timestamp) liked[videoId] = timestamp;
    }
  }
  if (source.playlists && typeof source.playlists === 'object' && !Array.isArray(source.playlists)) {
    for (const [id, at] of Object.entries(source.playlists)) {
      if (!PLAYLIST_ID_PATTERN.test(id)) continue;
      const timestamp = validIso(at);
      if (timestamp) playlists[id] = timestamp;
    }
  }
  return {
    liked,
    playlists,
    recent: validIso(source.recent) || null,
  };
}

function sanitizePreferences(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const parsedVolume = Number.parseInt(source.volume, 10);
  const volume = Number.isFinite(parsedVolume)
    ? Math.min(100, Math.max(0, parsedVolume))
    : 100;
  return { volume };
}

export function createEmptyLibrary(now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  return {
    version: LIBRARY_VERSION,
    likedSongs: {},
    playlists: [],
    recentlyPlayed: [],
    preferences: { volume: 100 },
    tombstones: { liked: {}, playlists: {}, recent: null },
    updatedAt: timestamp,
  };
}

export function sanitizeLibrary(raw, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyLibrary(timestamp);
  }

  const tombstones = sanitizeTombstones(
    raw.tombstones && typeof raw.tombstones === 'object' && !Array.isArray(raw.tombstones)
      ? raw.tombstones
      : {},
  );

  return {
    version: LIBRARY_VERSION,
    likedSongs: sanitizeLikedSongs(raw.likedSongs, timestamp),
    playlists: sanitizePlaylists(raw.playlists, timestamp),
    recentlyPlayed: sanitizeRecentSongs(raw.recentlyPlayed, timestamp),
    preferences: sanitizePreferences(raw.preferences),
    tombstones,
    updatedAt: normalizeTimestamp(raw.updatedAt, timestamp),
  };
}

function parseStoredJson(storage, key) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return { found: false, value: null };
    return { found: true, value: JSON.parse(raw) };
  } catch {
    return { found: false, value: null };
  }
}

export function migrateLegacyLibrary(storage, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  const library = createEmptyLibrary(timestamp);
  if (!storage) return library;

  const liked = parseStoredJson(storage, LEGACY_LIKED_KEY);
  if (liked.found) {
    library.likedSongs = sanitizeLikedSongs(liked.value, timestamp);
  }

  const recent = parseStoredJson(storage, LEGACY_RECENT_KEY);
  if (recent.found && Array.isArray(recent.value)) {
    library.recentlyPlayed = sanitizeRecentSongs(recent.value, timestamp);
  }

  return library;
}

export function loadLibrary(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  const now = new Date().toISOString();
  if (!storage) return createEmptyLibrary(now);

  try {
    const rawVersioned = storage.getItem(LIBRARY_STORAGE_KEY);
    if (rawVersioned) {
      try {
        const parsed = JSON.parse(rawVersioned);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return sanitizeLibrary(parsed, now);
        }
      } catch {
        // A corrupted versioned store falls through to safe legacy migration.
      }
    }
  } catch {
    return createEmptyLibrary(now);
  }

  return migrateLegacyLibrary(storage, now);
}

export function saveLibrary(library, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage) return false;
  const safeLibrary = sanitizeLibrary(library);
  try {
    storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(safeLibrary));
    // Mirror the established keys so existing local records and older builds
    // keep working after the versioned store is introduced.
    storage.setItem(LEGACY_LIKED_KEY, JSON.stringify(safeLibrary.likedSongs));
    storage.setItem(LEGACY_RECENT_KEY, JSON.stringify(safeLibrary.recentlyPlayed));
    return true;
  } catch {
    return false;
  }
}

function touch(library, patch, now) {
  return {
    ...library,
    ...patch,
    version: LIBRARY_VERSION,
    updatedAt: validIso(now) || new Date().toISOString(),
  };
}

export function toggleLikedSong(library, song, now = new Date().toISOString()) {
  const safeSong = sanitizeSong(song);
  const timestamp = validIso(now) || new Date().toISOString();
  if (!safeSong) return library;

  const likedSongs = { ...library.likedSongs };
  const likedTombstones = { ...library.tombstones.liked };

  if (likedSongs[safeSong.videoId]) {
    delete likedSongs[safeSong.videoId];
    likedTombstones[safeSong.videoId] = timestamp;
  } else {
    likedSongs[safeSong.videoId] = { ...safeSong, likedAt: timestamp };
    delete likedTombstones[safeSong.videoId];
  }

  return touch(
    library,
    {
      likedSongs,
      tombstones: { ...library.tombstones, liked: likedTombstones },
    },
    timestamp,
  );
}

export function recordRecentSong(library, song, now = new Date().toISOString()) {
  const safeSong = sanitizeSong(song);
  const timestamp = validIso(now) || new Date().toISOString();
  if (!safeSong) return library;

  const recentlyPlayed = [
    { ...safeSong, playedAt: timestamp },
    ...(library.recentlyPlayed || []).filter((item) => item.videoId !== safeSong.videoId),
  ].slice(0, MAX_RECENT_SONGS);

  return touch(library, { recentlyPlayed }, timestamp);
}

export function clearRecentlyPlayed(library, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  return touch(
    library,
    {
      recentlyPlayed: [],
      tombstones: { ...library.tombstones, recent: timestamp },
    },
    timestamp,
  );
}

export function createPlaylist(library, draft, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  const name = cleanText(draft?.name, 80);
  if (!name) return { library, playlist: null };

  const playlist = {
    id: createPlaylistId(),
    name,
    description: cleanText(draft?.description, 500),
    coverVideoId: null,
    songs: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  return {
    library: touch(library, { playlists: [...library.playlists, playlist] }, timestamp),
    playlist,
  };
}

export function updatePlaylist(library, playlistId, changes, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  let changed = false;
  const playlists = library.playlists.map((playlist) => {
    if (playlist.id !== playlistId) return playlist;
    const nextName = changes?.name === undefined ? playlist.name : cleanText(changes.name, 80);
    if (!nextName) return playlist;
    const nextDescription = changes?.description === undefined
      ? playlist.description
      : cleanText(changes.description, 500);
    let nextCover = playlist.coverVideoId;
    if (Object.hasOwn(changes || {}, 'coverVideoId')) {
      const requested = typeof changes.coverVideoId === 'string' ? changes.coverVideoId : null;
      nextCover = requested && playlist.songs.some((song) => song.videoId === requested)
        ? requested
        : null;
    }
    if (nextName === playlist.name && nextDescription === playlist.description && nextCover === playlist.coverVideoId) {
      return playlist;
    }
    changed = true;
    return {
      ...playlist,
      name: nextName,
      description: nextDescription,
      coverVideoId: nextCover,
      updatedAt: timestamp,
    };
  });

  return changed ? touch(library, { playlists }, timestamp) : library;
}

export function deletePlaylist(library, playlistId, now = new Date().toISOString()) {
  if (!library.playlists.some((playlist) => playlist.id === playlistId)) return library;
  const timestamp = validIso(now) || new Date().toISOString();
  const playlists = library.playlists.filter((playlist) => playlist.id !== playlistId);
  const deleted = { ...library.tombstones.playlists, [playlistId]: timestamp };
  return touch(
    library,
    {
      playlists,
      tombstones: { ...library.tombstones, playlists: deleted },
    },
    timestamp,
  );
}

export function addSongToPlaylist(library, playlistId, song, now = new Date().toISOString()) {
  const safeSong = sanitizeSong(song);
  const timestamp = validIso(now) || new Date().toISOString();
  const playlist = library.playlists.find((item) => item.id === playlistId);
  if (!playlist) return { library, status: 'missing' };
  if (!safeSong) return { library, status: 'invalid' };
  if (playlist.songs.some((item) => item.videoId === safeSong.videoId)) {
    return { library, status: 'duplicate' };
  }
  if (playlist.songs.length >= MAX_PLAYLIST_SONGS) {
    return { library, status: 'full' };
  }

  const playlists = library.playlists.map((item) => {
    if (item.id !== playlistId) return item;
    return {
      ...item,
      songs: [...item.songs, safeSong],
      updatedAt: timestamp,
    };
  });
  return { library: touch(library, { playlists }, timestamp), status: 'added' };
}

export function removeSongFromPlaylist(library, playlistId, videoId, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  let removed = false;
  const playlists = library.playlists.map((playlist) => {
    if (playlist.id !== playlistId) return playlist;
    if (!playlist.songs.some((song) => song.videoId === videoId)) return playlist;
    removed = true;
    const songs = playlist.songs.filter((song) => song.videoId !== videoId);
    return {
      ...playlist,
      songs,
      coverVideoId: playlist.coverVideoId === videoId ? null : playlist.coverVideoId,
      updatedAt: timestamp,
    };
  });
  return removed ? touch(library, { playlists }, timestamp) : library;
}

export function moveSongInPlaylist(library, playlistId, fromIndex, toIndex, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  let moved = false;
  const playlists = library.playlists.map((playlist) => {
    if (playlist.id !== playlistId) return playlist;
    const length = playlist.songs.length;
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      fromIndex >= length ||
      toIndex < 0 ||
      toIndex >= length ||
      fromIndex === toIndex
    ) {
      return playlist;
    }
    const songs = [...playlist.songs];
    const [song] = songs.splice(fromIndex, 1);
    songs.splice(toIndex, 0, song);
    moved = true;
    return { ...playlist, songs, updatedAt: timestamp };
  });
  return moved ? touch(library, { playlists }, timestamp) : library;
}

export function setPlaylistCover(library, playlistId, videoId, now = new Date().toISOString()) {
  return updatePlaylist(library, playlistId, { coverVideoId: videoId || null }, now);
}

export function findPlaylist(library, playlistId) {
  return library?.playlists?.find((playlist) => playlist.id === playlistId) || null;
}

function laterTimestamp(left, right) {
  if (!left) return right || '';
  if (!right) return left;
  return Date.parse(right) >= Date.parse(left) ? right : left;
}

function isNewerOrEqual(candidate, baseline) {
  return Date.parse(candidate) >= Date.parse(baseline);
}

function pickNewerPlaylist(localPlaylist, remotePlaylist) {
  if (!localPlaylist) return remotePlaylist;
  if (!remotePlaylist) return localPlaylist;
  // Remote wins timestamp ties so the server merge is deterministic.
  return isNewerOrEqual(remotePlaylist.updatedAt, localPlaylist.updatedAt)
    ? remotePlaylist
    : localPlaylist;
}

function mergePlaylists(local, remote) {
  const localById = new Map(local.playlists.map((playlist) => [playlist.id, playlist]));
  const remoteById = new Map(remote.playlists.map((playlist) => [playlist.id, playlist]));
  const ids = new Set([
    ...localById.keys(),
    ...remoteById.keys(),
    ...Object.keys(local.tombstones.playlists),
    ...Object.keys(remote.tombstones.playlists),
  ]);

  const playlists = [];
  const tombstones = {};

  for (const id of ids) {
    const active = pickNewerPlaylist(localById.get(id), remoteById.get(id));
    const deletedAt = laterTimestamp(
      local.tombstones.playlists[id],
      remote.tombstones.playlists[id],
    );

    // A delete at the same timestamp as the last edit wins, avoiding resurrection.
    if (deletedAt && (!active || isNewerOrEqual(deletedAt, active.updatedAt))) {
      tombstones[id] = deletedAt;
    } else if (active) {
      playlists.push(active);
    }
  }

  playlists.sort((left, right) => {
    const created = Date.parse(left.createdAt) - Date.parse(right.createdAt);
    return created !== 0 ? created : left.id.localeCompare(right.id);
  });

  return { playlists, tombstones };
}

function mergeLikedSongs(local, remote) {
  const likedSongs = {};
  const tombstones = {};
  const ids = new Set([
    ...Object.keys(local.likedSongs),
    ...Object.keys(remote.likedSongs),
    ...Object.keys(local.tombstones.liked),
    ...Object.keys(remote.tombstones.liked),
  ]);

  for (const id of ids) {
    const localSong = local.likedSongs[id];
    const remoteSong = remote.likedSongs[id];
    let active = null;
    if (localSong && remoteSong) {
      active = isNewerOrEqual(remoteSong.likedAt, localSong.likedAt) ? remoteSong : localSong;
    } else {
      active = localSong || remoteSong || null;
    }

    const deletedAt = laterTimestamp(local.tombstones.liked[id], remote.tombstones.liked[id]);
    if (deletedAt && (!active || isNewerOrEqual(deletedAt, active.likedAt))) {
      tombstones[id] = deletedAt;
    } else if (active) {
      likedSongs[id] = { ...active };
    }
  }

  return { likedSongs, tombstones };
}

function mergeRecentSongs(local, remote) {
  const mergedByVideo = new Map();
  for (const entry of [...local.recentlyPlayed, ...remote.recentlyPlayed]) {
    const existing = mergedByVideo.get(entry.videoId);
    if (!existing || Date.parse(entry.playedAt) >= Date.parse(existing.playedAt)) {
      mergedByVideo.set(entry.videoId, entry);
    }
  }

  const clearedAt = laterTimestamp(local.tombstones.recent, remote.tombstones.recent);
  const recentlyPlayed = [...mergedByVideo.values()]
    .filter((entry) => !clearedAt || Date.parse(entry.playedAt) > Date.parse(clearedAt))
    .sort((left, right) => {
      const played = Date.parse(right.playedAt) - Date.parse(left.playedAt);
      return played !== 0 ? played : left.videoId.localeCompare(right.videoId);
    })
    .slice(0, MAX_RECENT_SONGS);

  return { recentlyPlayed, clearedAt };
}

/**
 * Deterministically reconcile two library snapshots. Active records and
 * tombstones are compared by their own timestamps, so deletions propagate
 * across devices without resurrecting older data. The function is pure and
 * never mutates its inputs.
 */
export function mergeLibraries(localRaw, remoteRaw, now = new Date().toISOString()) {
  const timestamp = validIso(now) || new Date().toISOString();
  const local = sanitizeLibrary(localRaw, timestamp);
  const remote = sanitizeLibrary(remoteRaw, timestamp);

  const likes = mergeLikedSongs(local, remote);
  const playlists = mergePlaylists(local, remote);
  const recent = mergeRecentSongs(local, remote);
  const useLocalPreferences = Date.parse(local.updatedAt) > Date.parse(remote.updatedAt);
  const updatedAt = Date.parse(local.updatedAt) >= Date.parse(remote.updatedAt)
    ? local.updatedAt
    : remote.updatedAt;

  return sanitizeLibrary(
    {
      version: LIBRARY_VERSION,
      likedSongs: likes.likedSongs,
      playlists: playlists.playlists,
      recentlyPlayed: recent.recentlyPlayed,
      preferences: useLocalPreferences ? local.preferences : remote.preferences,
      tombstones: {
        liked: likes.tombstones,
        playlists: playlists.tombstones,
        recent: recent.clearedAt || null,
      },
      updatedAt,
    },
    timestamp,
  );
}
