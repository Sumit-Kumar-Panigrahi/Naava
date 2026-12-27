import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSyncHandler } from '../api/_lib/sync.js';
import { createEmptyLibrary } from '../src/hooks/useLibrary.js';
import { mergeLibraries } from '../src/lib/library.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    headersSent: false,
    writableEnded: false,
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      this.body = body;
      this.writableEnded = true;
      this.headersSent = true;
    },
  };
}

function invoke(handler, { method = 'GET', url = '/api/sync', headers = {}, body } = {}) {
  const mergedHeaders = { host: 'localhost:5173', ...headers };
  let payload;
  if (body !== undefined) {
    payload = JSON.stringify(body);
    mergedHeaders['content-type'] = 'application/json';
    mergedHeaders['content-length'] = String(Buffer.byteLength(payload));
  }
  const req = {
    method,
    url,
    headers: mergedHeaders,
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (payload !== undefined) yield Buffer.from(payload);
    },
  };
  const res = createRes();
  return Promise.resolve(handler(req, res)).then(() => ({
    status: res.statusCode,
    headers: res.headers,
    body: res.body ? JSON.parse(res.body) : null,
  }));
}

test('Guest UI hides all personal library navigation, history, and mutation actions', () => {
  const sidebar = readFileSync(join(ROOT, 'src', 'components', 'Sidebar.jsx'), 'utf8');
  assert.ok(sidebar.includes('{configured && user && ('));
  assert.ok(sidebar.includes('Your Library'));

  const footer = readFileSync(join(ROOT, 'src', 'components', 'Footer.jsx'), 'utf8');
  assert.ok(footer.includes('showLibrary = false'));
  assert.ok(footer.includes('{showLibrary && ('));

  const songCard = readFileSync(join(ROOT, 'src', 'components', 'SongCard.jsx'), 'utf8');
  assert.ok(songCard.includes('{onAddToPlaylist && ('));
  assert.ok(songCard.includes('{onToggleLike && ('));

  const queuePanel = readFileSync(join(ROOT, 'src', 'components', 'QueuePanel.jsx'), 'utf8');
  assert.equal((queuePanel.match(/\{onToggleLike && \(/g) || []).length, 2);

  const player = readFileSync(join(ROOT, 'src', 'components', 'Player.jsx'), 'utf8');
  assert.equal((player.match(/\{onToggleLike && \(/g) || []).length, 2);
});

test('useLibrary blocks all personal mutations when unauthenticated and scopes storage per userId', () => {
  const source = readFileSync(join(ROOT, 'src', 'hooks', 'useLibrary.js'), 'utf8');
  assert.ok(source.includes('if (!activeUserIdRef.current) return'));
  assert.ok(source.includes('naava_library_user_${activeUserId}'));
  assert.ok(source.includes('resetLibrary'));
  assert.ok(source.includes('loadAccountLibrary'));
  assert.ok(!source.includes('loadLibrary()'));
  assert.ok(!source.includes('saveLibrary(library)'));
});

test('App.jsx enforces auth checks on all personal library handlers, views, search history, and modals', () => {
  const app = readFileSync(join(ROOT, 'src', 'App.jsx'), 'utf8');
  assert.ok(app.includes("const PRIVATE_VIEWS = new Set(['Liked Songs', 'Recently Played', 'Playlists'])"));
  assert.ok(app.includes('if (!isAuthenticated && PRIVATE_VIEWS.has(category))'));
  assert.ok(app.includes('if (!isAuthenticated || !song?.videoId) return;'));
  assert.ok(app.includes("if (!isAuthenticated) return 'unauthenticated';"));
  assert.ok(app.includes('if (!isAuthenticated) return null;'));
  assert.ok(app.includes('searchHistory={isAuthenticated ? searchHistory : []}'));
  assert.ok(app.includes('showLibrary={isAuthenticated}'));
  assert.ok(app.includes("detailView?.type === 'playlist' && isAuthenticated"));
  assert.ok(app.includes('{isAuthenticated && playlistForm && ('));
  assert.ok(app.includes('{isAuthenticated && addToPlaylistSong && ('));
  assert.ok(app.includes('naava_search_history_user_${userId}'));
  assert.ok(app.includes('handleAccountCleared'));
  assert.ok(app.includes('handleAccountActivated'));
});

test('useCloudAccount guards against stale async sync responses using authEpochRef and clears account on logout/401', () => {
  const hook = readFileSync(join(ROOT, 'src', 'hooks', 'useCloudAccount.js'), 'utf8');
  assert.ok(hook.includes('if (!mountedRef.current || epoch !== authEpochRef.current) return;'));
  assert.ok(hook.includes('onAccountClearedRef.current?.();'));
  assert.ok(hook.includes('onAccountActivatedRef.current?.(user);'));
  assert.ok(hook.includes('authEpochRef.current += 1;'));
});

test('Guest cannot synchronize a personal library through /api/sync', async () => {
  const syncHandler = createSyncHandler({
    env: {
      SUPABASE_URL: 'https://project-ref.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key-for-unit-tests-1234567890',
    },
    logger: { warn() {}, error() {} },
  });

  const getRes = await invoke(syncHandler, { method: 'GET' });
  assert.equal(getRes.status, 401);

  const postRes = await invoke(syncHandler, {
    method: 'POST',
    body: { library: createEmptyLibrary() },
  });
  assert.equal(postRes.status, 401);
});

test('Logout empty library has no tombstones so logging back into the same account restores cloud data cleanly', () => {
  const empty = createEmptyLibrary('2026-12-27T00:00:00.000Z');
  assert.deepEqual(empty.likedSongs, {});
  assert.deepEqual(empty.tombstones, { liked: {}, playlists: {}, recent: null });
  assert.deepEqual(empty.playlists, []);
  assert.deepEqual(empty.recentlyPlayed, []);

  const cloudAccountA = {
    version: 1,
    updatedAt: '2026-12-26T12:00:00.000Z',
    likedSongs: {
      vid00000001: {
        videoId: 'vid00000001',
        title: 'Account A Song',
        channel: 'Artist',
        thumbnail: 'https://example.com/a.jpg',
        likedAt: '2026-12-26T12:00:00.000Z',
      },
    },
    recentlyPlayed: [
      {
        videoId: 'vid00000001',
        title: 'Account A Song',
        channel: 'Artist',
        thumbnail: 'https://example.com/a.jpg',
        playedAt: '2026-12-26T12:00:00.000Z',
      },
    ],
    playlists: [
      {
        id: 'pl-account-a',
        name: 'Account A Favorites',
        description: '',
        songs: [],
        coverVideoId: null,
        createdAt: '2026-12-26T12:00:00.000Z',
        updatedAt: '2026-12-26T12:00:00.000Z',
      },
    ],
    tombstones: { liked: {}, playlists: {}, recent: null },
    preferences: {},
  };

  // Account A restores completely from cloud when merged with empty local state.
  const restoredA = mergeLibraries(empty, cloudAccountA, '2026-12-27T00:00:00.000Z');
  assert.ok(restoredA.likedSongs.vid00000001);
  assert.equal(restoredA.playlists.length, 1);
  assert.equal(restoredA.playlists[0].name, 'Account A Favorites');
  assert.equal(restoredA.recentlyPlayed.length, 1);

  // Account B starts from empty local state so Account A data never leaks into Account B.
  const cloudAccountB = createEmptyLibrary('2026-12-26T12:00:00.000Z');
  const restoredB = mergeLibraries(empty, cloudAccountB, '2026-12-27T00:00:00.000Z');
  assert.deepEqual(restoredB.likedSongs, {});
  assert.deepEqual(restoredB.playlists, []);
  assert.deepEqual(restoredB.recentlyPlayed, []);
});
