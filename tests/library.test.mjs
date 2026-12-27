import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIBRARY_STORAGE_KEY,
  LEGACY_LIKED_KEY,
  LEGACY_RECENT_KEY,
  addSongToPlaylist,
  clearRecentlyPlayed,
  createEmptyLibrary,
  createPlaylist,
  deletePlaylist,
  loadLibrary,
  moveSongInPlaylist,
  recordRecentSong,
  removeSongFromPlaylist,
  sanitizeLibrary,
  saveLibrary,
  toggleLikedSong,
  updatePlaylist,
} from '../src/lib/library.js';

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    snapshot() {
      return Object.fromEntries(map);
    },
  };
}

function song(id, title = `Track ${id}`, channel = 'Test Channel') {
  return {
    videoId: id,
    title,
    channel,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    publishedAt: '2026-01-01T00:00:00.000Z',
    durationSeconds: 210,
  };
}

test('loads legacy liked and recent records and migrates them safely', () => {
  const storage = makeStorage({
    [LEGACY_LIKED_KEY]: JSON.stringify({
      aaaaaaaaaaa: { ...song('aaaaaaaaaaa', 'Legacy Like'), likedAt: '2025-05-01T00:00:00.000Z' },
      invalid: { videoId: 'invalid', title: 'Bad ID' },
    }),
    [LEGACY_RECENT_KEY]: JSON.stringify([
      song('bbbbbbbbbbb', 'Recent One'),
      song('bbbbbbbbbbb', 'Duplicate Recent'),
      song('ccccccccccc', 'Recent Two'),
    ]),
  });

  const loaded = loadLibrary(storage);
  assert.equal(loaded.version, 1);
  assert.equal(Object.keys(loaded.likedSongs).length, 1);
  assert.equal(loaded.likedSongs.aaaaaaaaaaa.title, 'Legacy Like');
  assert.deepEqual(loaded.recentlyPlayed.map((item) => item.videoId), ['bbbbbbbbbbb', 'ccccccccccc']);

  assert.equal(saveLibrary(loaded, storage), true);
  const snapshot = storage.snapshot();
  assert.ok(snapshot[LIBRARY_STORAGE_KEY]);
  assert.ok(snapshot[LEGACY_LIKED_KEY]);
  assert.ok(snapshot[LEGACY_RECENT_KEY]);
});

test('recovers from corrupted or partially invalid stored data', () => {
  const corrupt = makeStorage({ [LIBRARY_STORAGE_KEY]: '{not-json' });
  const empty = loadLibrary(corrupt);
  assert.deepEqual(empty.likedSongs, {});
  assert.deepEqual(empty.playlists, []);
  assert.deepEqual(empty.recentlyPlayed, []);

  const partiallyInvalid = sanitizeLibrary({
    version: 99,
    likedSongs: [null, song('ddddddddddd'), { videoId: 'bad', title: 'Nope' }],
    playlists: [
      { id: 'one', name: 'Good', songs: [song('eeeeeeeeeee'), song('eeeeeeeeeee')] },
      { id: 'one', name: 'Duplicate ID' },
      { id: 'two', name: '   ' },
    ],
    recentlyPlayed: [song('fffffffffff'), 'garbage'],
  });
  assert.equal(partiallyInvalid.version, 1);
  assert.deepEqual(Object.keys(partiallyInvalid.likedSongs), ['ddddddddddd']);
  assert.equal(partiallyInvalid.playlists.length, 1);
  assert.equal(partiallyInvalid.playlists[0].songs.length, 1);
  assert.equal(partiallyInvalid.recentlyPlayed.length, 1);
});

test('handles unavailable storage without throwing', () => {
  const broken = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  const loaded = loadLibrary(broken);
  assert.equal(loaded.version, 1);
  assert.equal(saveLibrary(loaded, broken), false);
});

test('toggles likes, records tombstones, and persists round-trip', () => {
  let library = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  library = toggleLikedSong(library, song('ggggggggggg'), '2026-01-02T00:00:00.000Z');
  assert.ok(library.likedSongs.ggggggggggg);
  assert.equal(library.likedSongs.ggggggggggg.likedAt, '2026-01-02T00:00:00.000Z');

  const storage = makeStorage();
  saveLibrary(library, storage);
  const reloaded = loadLibrary(storage);
  assert.equal(reloaded.likedSongs.ggggggggggg.title, 'Track ggggggggggg');

  const unliked = toggleLikedSong(reloaded, song('ggggggggggg'), '2026-01-03T00:00:00.000Z');
  assert.equal(unliked.likedSongs.ggggggggggg, undefined);
  assert.equal(unliked.tombstones.liked.ggggggggggg, '2026-01-03T00:00:00.000Z');

  const reLiked = toggleLikedSong(unliked, song('ggggggggggg'), '2026-01-04T00:00:00.000Z');
  assert.ok(reLiked.likedSongs.ggggggggggg);
  assert.equal(reLiked.tombstones.liked.ggggggggggg, undefined);
});

test('creates, edits, dedupes, reorders, covers, and deletes playlists', () => {
  let library = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  const created = createPlaylist(library, { name: 'Road Trip', description: 'Driving songs' }, '2026-01-02T00:00:00.000Z');
  assert.ok(created.playlist);
  library = created.library;
  const playlistId = created.playlist.id;
  assert.equal(library.playlists.length, 1);
  assert.equal(created.playlist.songs.length, 0);

  let result = addSongToPlaylist(library, playlistId, song('hhhhhhhhhhh'), '2026-01-03T00:00:00.000Z');
  assert.equal(result.status, 'added');
  library = result.library;
  result = addSongToPlaylist(library, playlistId, song('hhhhhhhhhhh'), '2026-01-04T00:00:00.000Z');
  assert.equal(result.status, 'duplicate');
  assert.equal(result.library.playlists[0].songs.length, 1);
  result = addSongToPlaylist(result.library, playlistId, song('iiiiiiiiiii'), '2026-01-04T00:00:00.000Z');
  library = result.library;
  assert.deepEqual(library.playlists[0].songs.map((item) => item.videoId), ['hhhhhhhhhhh', 'iiiiiiiiiii']);

  library = updatePlaylist(library, playlistId, {
    name: 'Open Road',
    description: 'Updated description',
    coverVideoId: 'iiiiiiiiiii',
  }, '2026-01-05T00:00:00.000Z');
  assert.equal(library.playlists[0].name, 'Open Road');
  assert.equal(library.playlists[0].description, 'Updated description');
  assert.equal(library.playlists[0].coverVideoId, 'iiiiiiiiiii');

  library = moveSongInPlaylist(library, playlistId, 1, 0, '2026-01-06T00:00:00.000Z');
  assert.deepEqual(library.playlists[0].songs.map((item) => item.videoId), ['iiiiiiiiiii', 'hhhhhhhhhhh']);

  library = removeSongFromPlaylist(library, playlistId, 'iiiiiiiiiii', '2026-01-07T00:00:00.000Z');
  assert.deepEqual(library.playlists[0].songs.map((item) => item.videoId), ['hhhhhhhhhhh']);
  assert.equal(library.playlists[0].coverVideoId, null);

  library = deletePlaylist(library, playlistId, '2026-01-08T00:00:00.000Z');
  assert.equal(library.playlists.length, 0);
  assert.equal(library.tombstones.playlists[playlistId], '2026-01-08T00:00:00.000Z');
});

test('records recently played newest-first, dedupes, limits, and clears', () => {
  let library = createEmptyLibrary('2026-01-01T00:00:00.000Z');
  library = recordRecentSong(library, song('jjjjjjjjjjj'), '2026-01-02T00:00:00.000Z');
  library = recordRecentSong(library, song('kkkkkkkkkkk'), '2026-01-03T00:00:00.000Z');
  library = recordRecentSong(library, song('jjjjjjjjjjj'), '2026-01-04T00:00:00.000Z');
  assert.deepEqual(library.recentlyPlayed.map((item) => item.videoId), ['jjjjjjjjjjj', 'kkkkkkkkkkk']);
  assert.equal(library.recentlyPlayed[0].playedAt, '2026-01-04T00:00:00.000Z');

  for (let index = 0; index < 60; index += 1) {
    const id = `r${String(index).padStart(10, '0')}`;
    library = recordRecentSong(library, song(id), new Date(Date.UTC(2026, 1, 1, 0, 0, index)).toISOString());
  }
  assert.equal(library.recentlyPlayed.length, 50);
  assert.equal(library.recentlyPlayed[0].videoId, 'r0000000059');

  library = clearRecentlyPlayed(library, '2026-02-02T00:00:00.000Z');
  assert.deepEqual(library.recentlyPlayed, []);
  assert.equal(library.tombstones.recent, '2026-02-02T00:00:00.000Z');
});
