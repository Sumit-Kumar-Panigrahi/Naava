import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addSongToPlaylist as addSongToPlaylistPure,
  clearRecentlyPlayed as clearRecentlyPlayedPure,
  createPlaylist as createPlaylistPure,
  deletePlaylist as deletePlaylistPure,
  findPlaylist,
  loadLibrary,
  moveSongInPlaylist as moveSongInPlaylistPure,
  recordRecentSong as recordRecentSongPure,
  removeSongFromPlaylist as removeSongFromPlaylistPure,
  sanitizeLibrary,
  saveLibrary,
  setPlaylistCover as setPlaylistCoverPure,
  toggleLikedSong as toggleLikedSongPure,
  updatePlaylist as updatePlaylistPure,
} from '../lib/library.js';

function nowIso() {
  return new Date().toISOString();
}

export function useLibrary() {
  const [library, setLibrary] = useState(() => loadLibrary());
  const libraryRef = useRef(library);

  const commit = useCallback((nextLibrary) => {
    if (!nextLibrary || nextLibrary === libraryRef.current) return false;
    libraryRef.current = nextLibrary;
    setLibrary(nextLibrary);
    return true;
  }, []);

  useEffect(() => {
    // Persist after render and repair migrated or sanitized data on mount.
    saveLibrary(library);
  }, [library]);

  const update = useCallback((updater) => {
    const next = updater(libraryRef.current);
    commit(next);
    return next;
  }, [commit]);

  const toggleLike = useCallback((song) => {
    update((current) => toggleLikedSongPure(current, song, nowIso()));
  }, [update]);

  const recordRecent = useCallback((song) => {
    const current = libraryRef.current;
    if (!song?.videoId) return;
    if (current.recentlyPlayed[0]?.videoId === song.videoId) return;
    update((previous) => recordRecentSongPure(previous, song, nowIso()));
  }, [update]);

  const clearRecent = useCallback(() => {
    update((current) => clearRecentlyPlayedPure(current, nowIso()));
  }, [update]);

  const createPlaylist = useCallback((draft) => {
    const result = createPlaylistPure(libraryRef.current, draft, nowIso());
    if (result.playlist) commit(result.library);
    return result.playlist;
  }, [commit]);

  const updatePlaylist = useCallback((playlistId, changes) => {
    update((current) => updatePlaylistPure(current, playlistId, changes, nowIso()));
  }, [update]);

  const deletePlaylist = useCallback((playlistId) => {
    update((current) => deletePlaylistPure(current, playlistId, nowIso()));
  }, [update]);

  const addSongToPlaylist = useCallback((playlistId, song) => {
    const result = addSongToPlaylistPure(libraryRef.current, playlistId, song, nowIso());
    commit(result.library);
    return result.status;
  }, [commit]);

  const removeSongFromPlaylist = useCallback((playlistId, videoId) => {
    update((current) => removeSongFromPlaylistPure(current, playlistId, videoId, nowIso()));
  }, [update]);

  const moveSongInPlaylist = useCallback((playlistId, fromIndex, toIndex) => {
    update((current) => moveSongInPlaylistPure(current, playlistId, fromIndex, toIndex, nowIso()));
  }, [update]);

  const setCover = useCallback((playlistId, videoId) => {
    update((current) => setPlaylistCoverPure(current, playlistId, videoId, nowIso()));
  }, [update]);

  const replaceLibrary = useCallback((nextLibrary) => {
    const loaded = sanitizeLibrary(nextLibrary, nowIso());
    commit(loaded);
    return loaded;
  }, [commit]);

  const likedSongs = library.likedSongs;
  const likedSongList = useMemo(() => Object.values(likedSongs), [likedSongs]);

  return {
    library,
    likedSongs,
    likedSongList,
    recentlyPlayed: library.recentlyPlayed,
    playlists: library.playlists,
    preferences: library.preferences,
    toggleLike,
    isLiked: (videoId) => Boolean(likedSongs[videoId]),
    recordRecent,
    clearRecent,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    moveSongInPlaylist,
    setPlaylistCover: setCover,
    getPlaylist: (playlistId) => findPlaylist(library, playlistId),
    replaceLibrary,
  };
}
