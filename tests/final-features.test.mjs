import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSearchHandler } from '../api/search.js';
import {
  createGuestPlaysHandler,
  decodeSignedGuestCookie,
  encodeSignedGuestCookie,
  GUEST_PLAYS_COOKIE,
} from '../api/guest-plays.js';
import { DISCOVER_CATEGORIES } from '../src/lib/discovery.js';
import {
  filterItemsByCategory,
  is90sHindiSong,
  isArijitSinghSong,
} from '../src/lib/categoryFilters.js';
import {
  canGuestPlaySong,
  GUEST_PLAY_LIMIT,
  hasReachedGuestLimit,
  mergeGuestVideoIds,
  normalizeGuestVideoIds,
} from '../src/lib/guestAccess.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEST_SECRET = 'test-guest-cookie-secret-at-least-32-chars!';
const SUPABASE_ENV = {
  SUPABASE_URL: 'https://project-ref.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key-for-unit-tests-1234567890',
  GUEST_COOKIE_SECRET: TEST_SECRET,
};

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    headersSent: false,
    writableEnded: false,
    body: '',
    getHeader(name) {
      return this.headers[name.toLowerCase()];
    },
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

function invoke(handler, { method = 'GET', url = '/', headers = {}, body } = {}) {
  const mergedHeaders = { host: 'localhost:5173', ...headers };
  let payload;
  if (body !== undefined) {
    payload = JSON.stringify(body);
    mergedHeaders['content-type'] = mergedHeaders['content-type'] || 'application/json';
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

function cookieValueFromSetCookie(setCookie, name) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const line = list.find((entry) => entry.startsWith(`${name}=`)) || '';
  const match = /^[^=]+=([^;]*)/.exec(line);
  return match ? decodeURIComponent(match[1]) : '';
}

function jsonResponse(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

// ---------------------------------------------------------------------------
// Fix 4: Romantic category — Arijit Singh attribution
// ---------------------------------------------------------------------------

test('Romantic filter allows verified Arijit Singh solo/duet credits and rejects spoofed/cover/compilation items', () => {
  const items = [
    {
      videoId: 'vid00000001',
      title: 'Tum Hi Ho Official Video',
      channel: 'T-Series',
      artistCredit: 'Arijit Singh',
      isCover: false,
      isCompilation: false,
    },
    {
      videoId: 'vid00000002',
      title: 'Gerua Duet',
      channel: 'Sony Music India',
      artistCredit: 'Arijit Singh, Antara Mitra',
      isCover: false,
      isCompilation: false,
    },
    {
      videoId: 'vid00000003',
      title: 'Arijit Singh Best Love Song Fake Title',
      channel: 'Random Music Label',
      artistCredit: 'Atif Aslam',
      isCover: false,
      isCompilation: false,
    },
    {
      videoId: 'vid00000004',
      title: 'Arijit Singh Spoof Channel',
      channel: 'Arijit Singh - Topic',
      artistCredit: null,
      isCover: false,
      isCompilation: false,
    },
    {
      videoId: 'vid00000005',
      title: 'Channa Mereya (Cover)',
      channel: 'Someone Else',
      artistCredit: 'Arijit Singh',
      isCover: true,
      isCompilation: false,
    },
    {
      videoId: 'vid00000006',
      title: 'Romantic Hits Jukebox',
      channel: 'Label',
      artistCredit: 'Arijit Singh',
      isCover: false,
      isCompilation: true,
    },
  ];

  assert.equal(isArijitSinghSong(items[0]), true);
  assert.equal(isArijitSinghSong(items[1]), true);
  assert.equal(isArijitSinghSong(items[2]), false);
  assert.equal(isArijitSinghSong(items[3]), false); // No display-name fallback
  assert.equal(isArijitSinghSong(items[4]), false); // Cover rejected
  assert.equal(isArijitSinghSong(items[5]), false); // Compilation rejected

  const filtered = filterItemsByCategory(items, 'romantic');
  assert.deepEqual(
    filtered.map((item) => item.videoId),
    ['vid00000001', 'vid00000002'],
  );

  // Other categories remain unaffected.
  assert.equal(filterItemsByCategory(items, 'sad').length, items.length);
  assert.equal(filterItemsByCategory(items, 'odia').length, items.length);
  assert.equal(filterItemsByCategory(items, 'hindi').length, items.length);
});

// ---------------------------------------------------------------------------
// Fix 3: 90s Hindi Hits category
// ---------------------------------------------------------------------------

test('90s Hindi Hits requires verified Hindi evidence, 1990-1999 year, and rejects compilations', () => {
  const hindi = DISCOVER_CATEGORIES.find((c) => c.id === 'hindi');
  const romantic = DISCOVER_CATEGORIES.find((c) => c.id === 'romantic');
  const hindi90s = DISCOVER_CATEGORIES.find((c) => c.id === 'hindi-90s');

  assert.ok(hindi);
  assert.equal(hindi.label, 'Hindi');
  assert.ok(romantic);
  assert.equal(romantic.label, 'Romantic');
  assert.ok(hindi90s);
  assert.equal(hindi90s.label, '90s Hindi Hits');

  const items = [
    { videoId: 'vid19890001', title: '1989 Song', releaseYear: 1989, isHindi: true, isCompilation: false },
    { videoId: 'vid19900001', title: '1990 Song', releaseYear: 1990, isHindi: true, isCompilation: false },
    { videoId: 'vid19950001', title: '1995 Hindi Song', releaseYear: 1995, isHindi: true, isCompilation: false },
    { videoId: 'vid19950002', title: '1995 Tamil Song', releaseYear: 1995, isHindi: false, isCompilation: false },
    { videoId: 'vid19960001', title: '90s Hindi Hits Jukebox', releaseYear: 1996, isHindi: true, isCompilation: true },
    { videoId: 'vid19990001', title: '1999 Song', releaseYear: 1999, isHindi: true, isCompilation: false },
    { videoId: 'vid20000001', title: '2000 Song', releaseYear: 2000, isHindi: true, isCompilation: false },
    { videoId: 'vid00000000', title: 'Unknown Year Song', releaseYear: null, isHindi: true, isCompilation: false },
  ];

  assert.equal(is90sHindiSong(items[0]), false);
  assert.equal(is90sHindiSong(items[1]), true);
  assert.equal(is90sHindiSong(items[2]), true);
  assert.equal(is90sHindiSong(items[3]), false);
  assert.equal(is90sHindiSong(items[4]), false);
  assert.equal(is90sHindiSong(items[5]), true);
  assert.equal(is90sHindiSong(items[6]), false);
  assert.equal(is90sHindiSong(items[7]), false);

  const filtered = filterItemsByCategory(items, 'hindi-90s');
  assert.deepEqual(
    filtered.map((item) => item.videoId),
    ['vid19900001', 'vid19950001', 'vid19990001'],
  );

  // Deduplication and 20-item cap
  const withDupes = [
    ...Array.from({ length: 24 }, (_, idx) => ({
      videoId: `vid199${String(idx).padStart(7, '0')}`,
      title: `90s Track ${idx}`,
      releaseYear: 1990 + (idx % 10),
      isHindi: true,
      isCompilation: false,
    })),
    { videoId: 'vid1990000000', title: 'Duplicate Track', releaseYear: 1990, isHindi: true, isCompilation: false },
  ];
  const deduped = filterItemsByCategory(withDupes, 'hindi-90s');
  assert.equal(deduped.length, 20);
  assert.equal(new Set(deduped.map((item) => item.videoId)).size, 20);

  // Targeted bounded queries exist only on hindi-90s; other categories remain unchanged.
  assert.ok(Array.isArray(hindi90s.queries) && hindi90s.queries.length >= 5 && hindi90s.queries.length <= 10);
  assert.equal(hindi.queries, undefined);
  assert.equal(romantic.queries, undefined);
  for (const cat of DISCOVER_CATEGORIES) {
    if (cat.id !== 'hindi-90s') {
      assert.equal(cat.queries, undefined, `${cat.id} must remain unchanged`);
    }
  }
});

test('api/search rejects ℗/©-only years, remasters, covers, and original-song credit spoofing', async () => {
  const handler = createSearchHandler({
    env: { YOUTUBE_API_KEY: 'test-youtube-key' },
    logger: { warn() {}, error() {} },
    fetchImpl: async (url) => {
      const parsed = new URL(String(url));
      if (parsed.pathname === '/youtube/v3/search') {
        return jsonResponse({
          items: [
            {
              id: { videoId: 'ok1995track' },
              snippet: {
                title: 'Tujhe Dekha To (Hindi)',
                channelTitle: 'YRF',
                channelId: 'UC1234567890123456789012',
                publishedAt: '2018-04-01T00:00:00Z',
              },
            },
            {
              id: { videoId: 'remaster95x' },
              snippet: {
                title: 'Old 70s Track Remastered',
                channelTitle: 'Label',
                channelId: 'UC1234567890123456789013',
                publishedAt: '2020-01-01T00:00:00Z',
              },
            },
            {
              id: { videoId: 'copyright95' },
              snippet: {
                title: 'Classic Song',
                channelTitle: 'Label',
                channelId: 'UC1234567890123456789014',
                publishedAt: '2019-01-01T00:00:00Z',
              },
            },
            {
              id: { videoId: 'arijitduet1' },
              snippet: {
                title: 'Gerua Official',
                channelTitle: 'Sony Music India',
                channelId: 'UC1234567890123456789015',
                publishedAt: '2015-11-18T00:00:00Z',
              },
            },
            {
              id: { videoId: 'covertrack1' },
              snippet: {
                title: 'Tum Hi Ho Acoustic Version',
                channelTitle: 'Random Singer',
                channelId: 'UC1234567890123456789016',
                publishedAt: '2021-01-01T00:00:00Z',
              },
            },
            {
              id: { videoId: 'nonhindisng' },
              snippet: {
                title: 'Tamil Hit 1995',
                channelTitle: 'Label',
                channelId: 'UC1234567890123456789017',
                publishedAt: '2018-01-01T00:00:00Z',
              },
            },
          ],
        });
      }
      if (parsed.pathname === '/youtube/v3/videos') {
        return jsonResponse({
          items: [
            {
              id: 'ok1995track',
              contentDetails: { duration: 'PT5M02S' },
              snippet: {
                title: 'Tujhe Dekha To (Hindi)',
                description:
                  'Provided to YouTube by YRF\n\nTujhe Dekha To · Kumar Sanu · Lata Mangeshkar\n\nReleased on: 1995-10-20\n\nLanguage: Hindi',
              },
            },
            {
              id: 'remaster95x',
              contentDetails: { duration: 'PT4M00S' },
              snippet: {
                title: 'Old 70s Track Remastered',
                description: 'Remastered edition.\nReleased on: 1995-01-01\nLanguage: Hindi',
              },
            },
            {
              id: 'copyright95',
              contentDetails: { duration: 'PT4M10S' },
              snippet: {
                title: 'Classic Song',
                description: '℗ 1995 Super Cassettes Industries Ltd.\nLanguage: Hindi',
              },
            },
            {
              id: 'arijitduet1',
              contentDetails: { duration: 'PT5M45S' },
              snippet: {
                title: 'Gerua Official',
                description: 'Song: Gerua\nSingers: Arijit Singh, Antara Mitra\nLanguage: Hindi',
              },
            },
            {
              id: 'covertrack1',
              contentDetails: { duration: 'PT3M30S' },
              snippet: {
                title: 'Tum Hi Ho Acoustic Version',
                description:
                  'Performed by: Random Singer\n\nOriginal Song Credits\nSinger: Arijit Singh',
              },
            },
            {
              id: 'nonhindisng',
              contentDetails: { duration: 'PT4M15S' },
              snippet: {
                title: 'Tamil Hit 1995',
                description: 'Released on: 1995-06-01\nLanguage: Tamil',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${parsed}`);
    },
  });

  const res = await invoke(handler, { url: '/api/search?q=regression+check' });
  assert.equal(res.status, 200);
  const byId = new Map(res.body.items.map((item) => [item.videoId, item]));

  // Verified 90s Hindi song passes.
  assert.equal(is90sHindiSong(byId.get('ok1995track')), true);
  assert.equal(byId.get('ok1995track').releaseYear, 1995);

  // Remastered song rejected.
  assert.equal(is90sHindiSong(byId.get('remaster95x')), false);
  assert.equal(byId.get('remaster95x').releaseYear, null);

  // ℗ / © copyright year alone does NOT establish original release year.
  assert.equal(is90sHindiSong(byId.get('copyright95')), false);
  assert.equal(byId.get('copyright95').releaseYear, null);

  // Non-Hindi 1995 song rejected.
  assert.equal(byId.get('nonhindisng').isHindi, false);
  assert.equal(is90sHindiSong(byId.get('nonhindisng')), false);

  // Genuine Arijit Singh duet passes.
  assert.equal(isArijitSinghSong(byId.get('arijitduet1')), true);
  assert.equal(byId.get('arijitduet1').artistCredit, 'Arijit Singh, Antara Mitra');

  // Cover with "Original Song Credits: Singer: Arijit Singh" is rejected.
  assert.equal(isArijitSinghSong(byId.get('covertrack1')), false);
  assert.equal(byId.get('covertrack1').artistCredit, 'Random Singer');
});

// ---------------------------------------------------------------------------
// Phase 4: Cinematic intro timing (unchanged check)
// ---------------------------------------------------------------------------

test('CinematicIntro preserves video asset, design, muted autoplay, no skip button, and targets 4.5s', () => {
  const source = readFileSync(join(ROOT, 'src', 'components', 'CinematicIntro.jsx'), 'utf8');
  assert.ok(source.includes('/intro/intro-video.mp4'));
  assert.ok(source.includes('Beyond the Sound'));
  assert.ok(source.includes('intro-spinner'));
  assert.ok(source.includes('muted'));
  assert.ok(source.includes('TARGET_INTRO_DURATION_SECONDS = 4.5'));
  assert.ok(source.includes('playbackRate'));
  assert.ok(!/skip/i.test(source));
});

// ---------------------------------------------------------------------------
// Fixes 1 & 2: Guest access API, resolveSession signature, HMAC cookie signing
// ---------------------------------------------------------------------------

test('guestAccess helpers deduplicate video IDs and enforce the 3-song limit', () => {
  assert.equal(GUEST_PLAY_LIMIT, 3);
  assert.deepEqual(normalizeGuestVideoIds(['bad', 'vid00000001', 'vid00000001']), ['vid00000001']);

  const two = ['vid00000001', 'vid00000002'];
  assert.equal(hasReachedGuestLimit(two), false);
  assert.equal(canGuestPlaySong(two, 'vid00000003'), true);

  const three = mergeGuestVideoIds(two, ['vid00000003', 'vid00000004']);
  assert.equal(three.length, 3);
  assert.equal(hasReachedGuestLimit(three), true);
  assert.equal(canGuestPlaySong(three, 'vid00000001'), true);
  assert.equal(canGuestPlaySong(three, 'vid00000004'), false);
});

test('api/guest-plays fails safely when GUEST_COOKIE_SECRET is missing', async () => {
  const handler = createGuestPlaysHandler({ env: {} });
  const res = await invoke(handler, { method: 'GET', url: '/api/guest-plays' });
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'CONFIGURATION_ERROR');
});

test('api/guest-plays works for anonymous GET/POST when Supabase env is configured (regression for resolveSession bug)', async () => {
  const handler = createGuestPlaysHandler({
    env: SUPABASE_ENV,
    fetchImpl: async () => {
      throw new Error('Anonymous request with no auth cookies must not call Supabase');
    },
  });

  const initial = await invoke(handler, { method: 'GET', url: '/api/guest-plays' });
  assert.equal(initial.status, 200);
  assert.equal(initial.body.authenticated, false);
  assert.equal(initial.body.count, 0);
  assert.equal(initial.body.remaining, 3);
  assert.equal(initial.body.limitReached, false);

  // Song 1
  const p1 = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    body: { videoId: 'vid00000001' },
  });
  assert.equal(p1.status, 200);
  assert.equal(p1.body.allowed, true);
  assert.equal(p1.body.count, 1);
  const c1 = cookieValueFromSetCookie(p1.headers['set-cookie'], GUEST_PLAYS_COOKIE);
  assert.ok(c1.includes('.'));
  assert.deepEqual(decodeSignedGuestCookie(c1, TEST_SECRET), {
    valid: true,
    videoIds: ['vid00000001'],
  });
  assert.match(p1.headers['set-cookie'][0], /HttpOnly/);

  // Replaying song 1 does not increment count.
  const replay = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    headers: { cookie: `${GUEST_PLAYS_COOKIE}=${encodeURIComponent(c1)}` },
    body: { videoId: 'vid00000001' },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.allowed, true);
  assert.equal(replay.body.count, 1);

  // Song 2 & Song 3
  const p2 = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    headers: { cookie: `${GUEST_PLAYS_COOKIE}=${encodeURIComponent(c1)}` },
    body: { videoId: 'vid00000002' },
  });
  const c2 = cookieValueFromSetCookie(p2.headers['set-cookie'], GUEST_PLAYS_COOKIE);
  const p3 = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    headers: { cookie: `${GUEST_PLAYS_COOKIE}=${encodeURIComponent(c2)}` },
    body: { videoId: 'vid00000003' },
  });
  assert.equal(p3.status, 200);
  assert.equal(p3.body.allowed, true);
  assert.equal(p3.body.count, 3);
  assert.equal(p3.body.limitReached, true);
  const c3 = cookieValueFromSetCookie(p3.headers['set-cookie'], GUEST_PLAYS_COOKIE);

  // 4th distinct song is blocked.
  const p4 = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    headers: { cookie: `${GUEST_PLAYS_COOKIE}=${encodeURIComponent(c3)}` },
    body: { videoId: 'vid00000004' },
  });
  assert.equal(p4.status, 200);
  assert.equal(p4.body.allowed, false);
  assert.equal(p4.body.limitReached, true);
  assert.equal(p4.body.count, 3);
});

test('api/guest-plays works for authenticated GET/POST and lifts guest limits immediately', async () => {
  const handler = createGuestPlaysHandler({
    env: SUPABASE_ENV,
    fetchImpl: async (url) => {
      const parsed = new URL(String(url));
      if (parsed.pathname === '/auth/v1/user') {
        return jsonResponse({ id: 'user-123', email: 'user@example.com' });
      }
      return jsonResponse({}, { ok: false, status: 404 });
    },
  });

  const authHeaders = {
    cookie: `naava_at=valid-access-token-12345; ${GUEST_PLAYS_COOKIE}=${encodeURIComponent(
      encodeSignedGuestCookie(['vid00000001', 'vid00000002', 'vid00000003'], TEST_SECRET),
    )}`,
  };

  const getRes = await invoke(handler, {
    method: 'GET',
    url: '/api/guest-plays',
    headers: authHeaders,
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.body.authenticated, true);
  assert.equal(getRes.body.limitReached, false);
  assert.equal(getRes.body.remaining, null);

  const postRes = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    headers: authHeaders,
    body: { videoId: 'vid00000004' },
  });
  assert.equal(postRes.status, 200);
  assert.equal(postRes.body.authenticated, true);
  assert.equal(postRes.body.allowed, true);
  assert.equal(postRes.body.limitReached, false);
});

test('api/guest-plays rejects invalid/tampered cookies safely and starts a fresh signed session', async () => {
  const handler = createGuestPlaysHandler({ env: { GUEST_COOKIE_SECRET: TEST_SECRET } });

  // Plain unsigned cookie forged by client
  const forgedGet = await invoke(handler, {
    method: 'GET',
    url: '/api/guest-plays',
    headers: { cookie: `${GUEST_PLAYS_COOKIE}=vid00000001,vid00000002` },
  });
  assert.equal(forgedGet.status, 200);
  assert.equal(forgedGet.body.count, 0);
  assert.match(forgedGet.headers['set-cookie'][0], /Max-Age=0/);

  // Tampered signature on a signed cookie
  const valid = encodeSignedGuestCookie(['vid00000001', 'vid00000002', 'vid00000003'], TEST_SECRET);
  const [payload, sig] = valid.split('.');
  const tampered = `${payload}.${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
  const tamperedPost = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    headers: { cookie: `${GUEST_PLAYS_COOKIE}=${encodeURIComponent(tampered)}` },
    body: { videoId: 'vid00000009' },
  });
  assert.equal(tamperedPost.status, 200);
  assert.equal(tamperedPost.body.allowed, true);
  assert.equal(tamperedPost.body.count, 1);
  assert.deepEqual(tamperedPost.body.videoIds, ['vid00000009']);

  // Signed with a different secret is rejected
  const wrongSecret = encodeSignedGuestCookie(['vid00000001'], 'different-secret-value-123456789');
  assert.deepEqual(decodeSignedGuestCookie(wrongSecret, TEST_SECRET), { valid: false, videoIds: [] });

  // Invalid videoId and cross-origin rejected
  const bad = await invoke(handler, {
    method: 'POST',
    url: '/api/guest-plays',
    body: { videoId: 'invalid' },
  });
  assert.equal(bad.status, 400);

  const crossOrigin = await invoke(handler, {
    method: 'GET',
    url: '/api/guest-plays',
    headers: { origin: 'https://evil.example' },
  });
  assert.equal(crossOrigin.status, 403);
});

test('GuestLimitModal provides the three required options', () => {
  const modal = readFileSync(join(ROOT, 'src', 'components', 'GuestLimitModal.jsx'), 'utf8');
  assert.ok(modal.includes('Sign up for free'));
  assert.ok(modal.includes('Already have an account? Log in'));
  assert.ok(modal.includes('Maybe later'));
});
