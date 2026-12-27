import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addSongToPlaylist as addSongToPlaylistPure,
  clearRecentlyPlayed as clearRecentlyPlayedPure,
  createPlaylist as createPlaylistPure,
  deletePlaylist as deletePlaylistPure,
  findPlaylist,
  moveSongInPlaylist as moveSongInPlaylistPure,
  recordRecentSong as recordRecentSongPure,
  removeSongFromPlaylist as removeSongFromPlaylistPure,
  sanitizeLibrary,
  setPlaylistCover as setPlaylistCoverPure,
  toggleLikedSong as toggleLikedSongPure,
  updatePlaylist as updatePlaylistPure,
} from '../lib/library.js';

function nowIso() {
  return new Date().toISOString();
}

export function createEmptyLibrary(now = nowIso()) {
  return sanitizeLibrary(
    {
      version: 1,
      updatedAt: now,
      likedSongs: {},
      recentlyPlayed: [],
      playlists: [],
      tombstones: { liked: {}, playlists: {}, recent: null },
      preferences: {},
    },
    now,
  );
}

export function useLibrary({ activeUserId = '' } = {}) {
  const [library, setLibrary] = useState(() => createEmptyLibrary());
  const libraryRef = useRef(library);
  const activeUserIdRef = useRef(activeUserId);

  useEffect(() => {
    activeUserIdRef.current = activeUserId;
  }, [activeUserId]);

  const commit = useCallback((nextLibrary) => {
    if (!nextLibrary || nextLibrary === libraryRef.current) return false;
    libraryRef.current = nextLibrary;
    setLibrary(nextLibrary);
    return true;
  }, []);

  useEffect(() => {
    if (!activeUserId) return;
    try {
      const storageKey = `naava_library_user_${activeUserId}`;
      window.localStorage.setItem(storageKey, JSON.stringify(library));
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [library, activeUserId]);

  const resetLibrary = useCallback(() => {
    const empty = createEmptyLibrary();
    libraryRef.current = empty;
    setLibrary(empty);
    return empty;
  }, []);

  const loadAccountLibrary = useCallback((userId) => {
    if (!userId) return resetLibrary();
    try {
      const raw = window.localStorage.getItem(`naava_library_user_${userId}`);
      if (raw) {
        const parsed = sanitizeLibrary(JSON.parse(raw), nowIso());
        libraryRef.current = parsed;
        setLibrary(parsed);
        return parsed;
      }
    } catch {
      // Ignore storage read failures and start with a clean empty library for sync.
    }
    return resetLibrary();
  }, [resetLibrary]);

  const update = useCallback((updater) => {
    if (!activeUserIdRef.current) return libraryRef.current;
    const next = updater(libraryRef.current);
    commit(next);
    return next;
  }, [commit]);

  const toggleLike = useCallback((song) => {
    if (!activeUserIdRef.current) return;
    update((current) => toggleLikedSongPure(current, song, nowIso()));
  }, [update]);

  const recordRecent = useCallback((song) => {
    if (!activeUserIdRef.current) return;
    const current = libraryRef.current;
    if (!song?.videoId) return;
    if (current.recentlyPlayed[0]?.videoId === song.videoId) return;
    update((previous) => recordRecentSongPure(previous, song, nowIso()));
  }, [update]);

  const clearRecent = useCallback(() => {
    if (!activeUserIdRef.current) return;
    update((current) => clearRecentlyPlayedPure(current, nowIso()));
  }, [update]);

  const createPlaylist = useCallback((draft) => {
    if (!activeUserIdRef.current) return null;
    const result = createPlaylistPure(libraryRef.current, draft, nowIso());
    if (result.playlist) commit(result.library);
    return result.playlist;
  }, [commit]);

  const updatePlaylist = useCallback((playlistId, changes) => {
    if (!activeUserIdRef.current) return;
    update((current) => updatePlaylistPure(current, playlistId, changes, nowIso()));
  }, [update]);

  const deletePlaylist = useCallback((playlistId) => {
    if (!activeUserIdRef.current) return;
    update((current) => deletePlaylistPure(current, playlistId, nowIso()));
  }, [update]);

  const addSongToPlaylist = useCallback((playlistId, song) => {
    if (!activeUserIdRef.current) return 'unauthenticated';
    const result = addSongToPlaylistPure(libraryRef.current, playlistId, song, nowIso());
    commit(result.library);
    return result.status;
  }, [commit]);

  const removeSongFromPlaylist = useCallback((playlistId, videoId) => {
    if (!activeUserIdRef.current) return;
    update((current) => removeSongFromPlaylistPure(current, playlistId, videoId, nowIso()));
  }, [update]);

  const moveSongInPlaylist = useCallback((playlistId, fromIndex, toIndex) => {
    if (!activeUserIdRef.current) return;
    update((current) => moveSongInPlaylistPure(current, playlistId, fromIndex, toIndex, nowIso()));
  }, [update]);

  const setCover = useCallback((playlistId, videoId) => {
    if (!activeUserIdRef.current) return;
    update((current) => setPlaylistCoverPure(current, playlistId, videoId, nowIso()));
  }, [update]);

  const replaceLibrary = useCallback((nextLibrary) => {
    if (!activeUserIdRef.current) return resetLibrary();
    const loaded = sanitizeLibrary(nextLibrary, nowIso());
    commit(loaded);
    return loaded;
  }, [commit, resetLibrary]);

  const likedSongs = activeUserId ? library.likedSongs : {};
  const likedSongList = useMemo(() => (activeUserId ? Object.values(library.likedSongs) : []), [activeUserId, library.likedSongs]);

  return {
    library,
    likedSongs,
    likedSongList,
    recentlyPlayed: activeUserId ? library.recentlyPlayed : [],
    playlists: activeUserId ? library.playlists : [],
    preferences: activeUserId ? library.preferences : {},
    toggleLike,
    isLiked: (videoId) => Boolean(activeUserId && library.likedSongs[videoId]),
    recordRecent,
    clearRecent,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    moveSongInPlaylist,
    setPlaylistCover: setCover,
    getPlaylist: (playlistId) => (activeUserId ? findPlaylist(library, playlistId) : null),
    replaceLibrary,
    resetLibrary,
    loadAccountLibrary,
  };
}
