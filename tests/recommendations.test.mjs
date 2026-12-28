import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMadeForYouList,
  buildRediscoverList,
  buildTrendingForYou,
  createEmptyTasteProfile,
  dedupeAndDiversify,
  extractTasteProfile,
  filterArtistRecommendationTracks,
  inferPreferredLanguage,
  pickArtistRecommendationSeeds,
  scoreAndRankCandidates,
  SCORE_WEIGHTS,
  SIGNAL_WEIGHTS,
} from '../src/lib/recommendations.js';
import { createSearchHandler } from '../api/search.js';
import { createArtistHandler } from '../api/artist.js';
import { filterItemsByCategory, is90sHindiSong, isArijitSinghSong } from '../src/lib/categoryFilters.js';

const NOW = Date.parse('2026-12-28T00:00:00.000Z');
const RECENT_ISO = '2026-11-15T00:00:00.000Z';
const OLD_ISO = '2020-01-10T00:00:00.000Z';

function makeSong(overrides = {}) {
  const id = overrides.videoId || 'aaaaaaaaaaa';
  return {
    videoId: id,
    title: `Song ${id}`,
    channel: 'Channel One',
    channelId: 'UC1111111111111111111111',
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    publishedAt: RECENT_ISO,
    durationSeconds: 210,
    ...overrides,
  };
}

test('empty library produces an empty cold-start taste profile', () => {
  const profile = extractTasteProfile(null, []);
  assert.deepEqual(profile, createEmptyTasteProfile());
  assert.equal(profile.hasEnoughData, false);
  assert.equal(profile.totalSignals, 0);
  assert.equal(inferPreferredLanguage(profile), null);
});

test('empty search history is handled safely', () => {
  const library = {
    likedSongs: {
      songA111111: makeSong({ videoId: 'songA111111', title: 'Hindi Melody', channel: 'Artist A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };
  const profile = extractTasteProfile(library, null);
  assert.equal(profile.hasEnoughData, true);
  assert.deepEqual(profile.searchTopics, []);
  assert.equal(profile.totalSignals, 1);
});

test('extractTasteProfile weights likes > playlists = recent > search and dedupes within each source', () => {
  const library = {
    likedSongs: [
      makeSong({ videoId: 'vidLike0001', title: 'Hindi Song 1', channel: 'Artist A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
      makeSong({ videoId: 'vidLike0001', title: 'Hindi Song 1 dup', channel: 'Artist A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    ],
    playlists: [
      {
        id: 'p1',
        name: 'My Hindi Mix',
        songs: [
          makeSong({ videoId: 'vidPlay0001', title: 'Track P1', channel: 'Artist B', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
          makeSong({ videoId: 'vidPlay0001', title: 'Track P1 dup', channel: 'Artist B', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
        ],
      },
    ],
    recentlyPlayed: [
      makeSong({ videoId: 'vidRec00001', title: 'Track R1', channel: 'Artist C', channelId: 'UCcccccccccccccccccccccc' }),
      makeSong({ videoId: 'vidRec00001', title: 'Track R1 dup', channel: 'Artist C', channelId: 'UCcccccccccccccccccccccc' }),
    ],
  };

  const profile = extractTasteProfile(library, ['Odia songs', 'odia songs']);
  const byId = Object.fromEntries(profile.topArtists.map((artist) => [artist.channelId, artist.weight]));

  assert.equal(byId.UCaaaaaaaaaaaaaaaaaaaaaa, SIGNAL_WEIGHTS.like);
  assert.equal(byId.UCbbbbbbbbbbbbbbbbbbbbbb, SIGNAL_WEIGHTS.playlist);
  assert.equal(byId.UCcccccccccccccccccccccc, SIGNAL_WEIGHTS.recent);
  assert.equal(profile.languageWeights.hindi, SIGNAL_WEIGHTS.like + SIGNAL_WEIGHTS.search);
  assert.equal(profile.languageWeights.odia, SIGNAL_WEIGHTS.search);
  assert.equal(profile.searchTopics.length, 1);
  assert.equal(profile.totalSignals, 4);
});

test('artist preference weighting ranks preferred artist above unrelated tracks', () => {
  const library = {
    likedSongs: {
      likedA11111: makeSong({ videoId: 'likedA11111', title: 'Alpha', channel: 'Fav Artist', channelId: 'UCffffffffffffffffffffff' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };
  const profile = extractTasteProfile(library, []);
  const candidates = [
    makeSong({ videoId: 'other000001', title: 'Other Song', channel: 'Other Artist', channelId: 'UCoooooooooooooooooooooo', publishedAt: OLD_ISO }),
    makeSong({ videoId: 'fav00000001', title: 'New From Fav', channel: 'Fav Artist', channelId: 'UCffffffffffffffffffffff', publishedAt: OLD_ISO }),
  ];

  const ranked = scoreAndRankCandidates(candidates, profile, { now: NOW });
  assert.equal(ranked[0].videoId, 'fav00000001');
  assert.equal(ranked[0].recommendationScore, SCORE_WEIGHTS.preferredArtist + SCORE_WEIGHTS.notRecentlyPlayed);
  assert.equal(ranked[1].recommendationScore, SCORE_WEIGHTS.notRecentlyPlayed);
});

test('playlist influence boosts matching playlist artists', () => {
  const library = {
    likedSongs: {},
    playlists: [
      {
        id: 'pl-1',
        name: 'Road Trip',
        songs: [
          makeSong({ videoId: 'plTrack0001', title: 'Drive On', channel: 'Road Artist', channelId: 'UCrrrrrrrrrrrrrrrrrrrrrr' }),
        ],
      },
    ],
    recentlyPlayed: [],
  };
  const profile = extractTasteProfile(library, []);
  assert.equal(profile.topArtists[0].channelId, 'UCrrrrrrrrrrrrrrrrrrrrrr');
  assert.equal(profile.topArtists[0].weight, SIGNAL_WEIGHTS.playlist);
});

test('recent-play influence penalizes songs already in recent top 10', () => {
  const recentTrack = makeSong({ videoId: 'recTop00001', title: 'Played Just Now', channel: 'Artist 1', channelId: 'UC1111111111111111111111', publishedAt: OLD_ISO });
  const freshTrack = makeSong({ videoId: 'fresh000001', title: 'Unheard Song', channel: 'Artist 1', channelId: 'UC1111111111111111111111', publishedAt: OLD_ISO });
  const profile = extractTasteProfile({ likedSongs: {}, playlists: [], recentlyPlayed: [recentTrack] }, []);

  const ranked = scoreAndRankCandidates([recentTrack, freshTrack], profile, { now: NOW });
  assert.equal(ranked[0].videoId, 'fresh000001');
  assert.equal(ranked[0].recommendationScore, SCORE_WEIGHTS.preferredArtist + SCORE_WEIGHTS.notRecentlyPlayed);
  assert.equal(ranked[1].videoId, 'recTop00001');
  assert.equal(ranked[1].recommendationScore, SCORE_WEIGHTS.preferredArtist + SCORE_WEIGHTS.inRecentTop);
});

test('search history adds weak exploratory language signal', () => {
  const profile = extractTasteProfile({ likedSongs: {}, playlists: [], recentlyPlayed: [] }, ['Punjabi bhangra']);
  assert.equal(profile.languageWeights.punjabi, SIGNAL_WEIGHTS.search);
  // Single search entry has weight 1 (< 2 threshold), so inference stays conservative.
  assert.equal(inferPreferredLanguage(profile), null);
});

test('language inference succeeds with reliable evidence', () => {
  const library = {
    likedSongs: {
      odia1111111: makeSong({ videoId: 'odia1111111', title: 'Odia Romantic Song', channel: 'Odia Label', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };
  const profile = extractTasteProfile(library, []);
  assert.equal(inferPreferredLanguage(profile), 'odia');
});

test('language inference returns null when signals are ambiguous or tied', () => {
  const library = {
    likedSongs: {
      h1111111111: makeSong({ videoId: 'h1111111111', title: 'Hindi Track', channel: 'Label H', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
      e1111111111: makeSong({ videoId: 'e1111111111', title: 'English Track', channel: 'Label E', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };
  const profile = extractTasteProfile(library, []);
  assert.equal(inferPreferredLanguage(profile), null);
});

test('duplicate videoId and normalized title+channel entries are removed', () => {
  const items = [
    makeSong({ videoId: 'dupId000001', title: 'My Song', channel: 'Channel A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'dupId000001', title: 'My Song Different Title', channel: 'Channel A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'otherId0002', title: '  my   song  ', channel: 'channel a', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'unique00003', title: 'Unique Track', channel: 'Channel B', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
  ];

  const deduped = dedupeAndDiversify(items, { maxPerChannel: 5, limit: 10 });
  assert.deepEqual(
    deduped.map((item) => item.videoId),
    ['dupId000001', 'unique00003'],
  );
});

test('artist diversity cap limits tracks per channel when alternatives exist', () => {
  const items = [
    makeSong({ videoId: 'a1111111111', title: 'A1', channel: 'Artist A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'a2222222222', title: 'A2', channel: 'Artist A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'a3333333333', title: 'A3', channel: 'Artist A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'b1111111111', title: 'B1', channel: 'Artist B', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
    makeSong({ videoId: 'c1111111111', title: 'C1', channel: 'Artist C', channelId: 'UCcccccccccccccccccccccc' }),
  ];

  const diversified = dedupeAndDiversify(items, { maxPerChannel: 2, limit: 4 });
  assert.deepEqual(
    diversified.map((item) => item.videoId),
    ['a1111111111', 'a2222222222', 'b1111111111', 'c1111111111'],
  );
});

test('buildRediscoverList excludes recently played tracks and invalid records, oldest likes first', () => {
  const library = {
    likedSongs: {
      oldLike0001: makeSong({ videoId: 'oldLike0001', title: 'Old Classic', likedAt: '2025-01-01T00:00:00.000Z' }),
      midLike0002: makeSong({ videoId: 'midLike0002', title: 'Mid Classic', likedAt: '2025-06-01T00:00:00.000Z' }),
      recLike0003: makeSong({ videoId: 'recLike0003', title: 'Recent Like', likedAt: '2025-02-01T00:00:00.000Z' }),
      bad: { videoId: 'bad', title: 'Invalid ID', likedAt: '2024-01-01T00:00:00.000Z' },
      noTitle0004: { videoId: 'noTitle0004', title: '   ', likedAt: '2024-01-01T00:00:00.000Z' },
    },
    recentlyPlayed: [
      makeSong({ videoId: 'recLike0003', title: 'Recent Like' }),
    ],
  };

  const rediscover = buildRediscoverList(library, { excludeRecentCount: 10, limit: 10 });
  assert.deepEqual(
    rediscover.map((item) => item.videoId),
    ['oldLike0001', 'midLike0002'],
  );
});

test('guest profile and cold-start users produce no personalized shelves', () => {
  const emptyProfile = extractTasteProfile(null, []);
  const pool = [makeSong({ videoId: 'cand0000001' }), makeSong({ videoId: 'cand0000002' })];

  assert.deepEqual(buildRediscoverList(null), []);
  assert.deepEqual(buildMadeForYouList(pool, emptyProfile), { items: [], isPersonalized: false });
  assert.deepEqual(buildTrendingForYou(pool, emptyProfile), {
    items: [],
    preferredLanguage: null,
    isPersonalized: false,
  });
});

test('account switching produces isolated taste profiles with zero cross-account leakage', () => {
  const userALibrary = {
    likedSongs: {
      userA000001: makeSong({ videoId: 'userA000001', title: 'Odia Song', channel: 'Odia Artist', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };
  const userBLibrary = {
    likedSongs: {
      userB000001: makeSong({ videoId: 'userB000001', title: 'English Song', channel: 'English Artist', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };

  const profileA = extractTasteProfile(userALibrary, ['Odia devotional']);
  const profileB = extractTasteProfile(userBLibrary, ['English pop']);

  assert.equal(inferPreferredLanguage(profileA), 'odia');
  assert.equal(inferPreferredLanguage(profileB), 'english');
  assert.deepEqual(profileA.likedVideoIds, ['userA000001']);
  assert.deepEqual(profileB.likedVideoIds, ['userB000001']);
});

test('Romantic and 90s Hindi Hits category rules remain strictly unchanged', () => {
  const arijit = makeSong({
    videoId: 'arijit00001',
    title: 'Tum Hi Ho',
    artistCredit: 'Arijit Singh',
    isCover: false,
    isCompilation: false,
  });
  const cover = makeSong({
    videoId: 'cover000001',
    title: 'Tum Hi Ho Cover',
    artistCredit: 'Arijit Singh',
    isCover: true,
    isCompilation: false,
  });
  const hindi90s = makeSong({
    videoId: 'hindi900001',
    title: 'Pehla Nasha',
    isHindi: true,
    releaseYear: 1992,
    isCompilation: false,
  });
  const non90s = makeSong({
    videoId: 'hindi202001',
    title: 'Modern Track',
    isHindi: true,
    releaseYear: 2020,
    isCompilation: false,
  });

  assert.equal(isArijitSinghSong(arijit), true);
  assert.equal(isArijitSinghSong(cover), false);
  assert.equal(is90sHindiSong(hindi90s), true);
  assert.equal(is90sHindiSong(non90s), false);
  assert.deepEqual(
    filterItemsByCategory([arijit, cover], 'romantic').map((i) => i.videoId),
    ['arijit00001'],
  );
  assert.deepEqual(
    filterItemsByCategory([hindi90s, non90s], 'hindi-90s').map((i) => i.videoId),
    ['hindi900001'],
  );
});

test('candidate ranking is deterministic and excludes covers/compilations by default', () => {
  const library = {
    likedSongs: {
      l1111111111: makeSong({ videoId: 'l1111111111', title: 'Hindi Classic', channel: 'Label X', channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx' }),
    },
    playlists: [],
    recentlyPlayed: [],
  };
  const profile = extractTasteProfile(library, []);
  const candidates = [
    makeSong({ videoId: 'cover000001', title: 'Hindi Cover', isCover: true, channel: 'Label X', channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx' }),
    makeSong({ videoId: 'comp0000001', title: 'Hindi Jukebox', isCompilation: true, channel: 'Label X', channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx' }),
    makeSong({ videoId: 'orig0000001', title: 'Hindi Original', channel: 'Label X', channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx', publishedAt: OLD_ISO }),
    makeSong({ videoId: 'orig0000002', title: 'Other Track', channel: 'Label Y', channelId: 'UCyyyyyyyyyyyyyyyyyyyyyy', publishedAt: RECENT_ISO }),
  ];

  const first = scoreAndRankCandidates(candidates, profile, { now: NOW, allowFreshness: true });
  const second = scoreAndRankCandidates(candidates, profile, { now: NOW, allowFreshness: true });
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.map((item) => item.videoId),
    ['orig0000001', 'orig0000002'],
  );

  // Freshness disabled gives no recency bonus (e.g. for 90s Hindi Hits).
  const noFreshness = scoreAndRankCandidates(
    [candidates[3]],
    createEmptyTasteProfile(),
    { now: NOW, allowFreshness: false },
  );
  assert.equal(noFreshness[0].recommendationScore, SCORE_WEIGHTS.notRecentlyPlayed);
});

test('pickArtistRecommendationSeeds selects at most two distinct valid channels', () => {
  const library = {
    likedSongs: {
      oldLike0001: makeSong({
        videoId: 'oldLike0001',
        channel: 'Old Artist',
        channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
        likedAt: '2025-01-01T00:00:00.000Z',
      }),
      newLike0002: makeSong({
        videoId: 'newLike0002',
        channel: 'Latest Artist',
        channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb',
        likedAt: '2026-12-01T00:00:00.000Z',
      }),
      noChannel03: makeSong({
        videoId: 'noChannel03',
        channel: 'No ID',
        channelId: null,
        likedAt: '2026-12-10T00:00:00.000Z',
      }),
    },
    recentlyPlayed: [
      makeSong({ videoId: 'recSame0001', channel: 'Latest Artist', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
      makeSong({ videoId: 'recOther002', channel: 'Recent Fav', channelId: 'UCcccccccccccccccccccccc' }),
      makeSong({ videoId: 'recOther003', channel: 'Recent Fav', channelId: 'UCcccccccccccccccccccccc' }),
      makeSong({ videoId: 'recMinor004', channel: 'Minor Artist', channelId: 'UCdddddddddddddddddddddd' }),
    ],
  };

  const seeds = pickArtistRecommendationSeeds(library);
  assert.equal(seeds.likedSeed.channelId, 'UCbbbbbbbbbbbbbbbbbbbbbb');
  assert.equal(seeds.recentSeed.channelId, 'UCcccccccccccccccccccccc');
  assert.equal(seeds.recentSeed.count, 2);

  // Guest / empty library returns null seeds.
  assert.deepEqual(pickArtistRecommendationSeeds(null), { likedSeed: null, recentSeed: null });
});

test('filterArtistRecommendationTracks excludes liked, recent, explicit ids, and enforces diversity cap', () => {
  const library = {
    likedSongs: {
      liked000001: makeSong({ videoId: 'liked000001', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    },
    recentlyPlayed: [
      makeSong({ videoId: 'recent00001', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    ],
  };
  const tracks = [
    makeSong({ videoId: 'liked000001', title: 'Already Liked', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'recent00001', title: 'Already Played', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'excl0000001', title: 'Shown Elsewhere', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'freshA00001', title: 'Fresh A1', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'freshA00002', title: 'Fresh A2', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'freshA00003', title: 'Fresh A3', channel: 'A', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' }),
    makeSong({ videoId: 'freshB00001', title: 'Fresh B1', channel: 'B', channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' }),
  ];

  const filtered = filterArtistRecommendationTracks(tracks, library, {
    limit: 3,
    maxPerChannel: 2,
    excludeVideoIds: ['excl0000001'],
  });
  assert.deepEqual(
    filtered.map((item) => item.videoId),
    ['freshA00001', 'freshA00002', 'freshB00001'],
  );
});

function createMockRes() {
  const headers = new Map();
  let body = '';
  return {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
    },
    getHeader(name) {
      return headers.get(name.toLowerCase());
    },
    end(chunk = '') {
      body += chunk;
      this.headersSent = true;
      this.writableEnded = true;
    },
    get parsed() {
      return body ? JSON.parse(body) : null;
    },
  };
}

test('api/search coalesces concurrent identical requests and separates quota vs rate-limit errors', async () => {
  let upstreamSearchCalls = 0;
  const searchHandler = createSearchHandler({
    env: { YOUTUBE_API_KEY: 'dummy-test-key' },
    logger: { error() {}, warn() {}, log() {} },
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('/search')) {
        upstreamSearchCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            items: [
              {
                id: { videoId: 'vid00000001' },
                snippet: {
                  title: 'Test Track',
                  channelTitle: 'Test Artist',
                  channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
                  publishedAt: RECENT_ISO,
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/vid00000001/hqdefault.jpg' } },
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ items: [] }),
      };
    },
  });

  const res1 = createMockRes();
  const res2 = createMockRes();
  await Promise.all([
    searchHandler({ method: 'GET', url: '/api/search?q=coalesce+test', headers: { 'x-real-ip': '1.1.1.1' } }, res1),
    searchHandler({ method: 'GET', url: '/api/search?q=coalesce+test', headers: { 'x-real-ip': '1.1.1.2' } }, res2),
  ]);

  assert.equal(upstreamSearchCalls, 1);
  assert.equal(res1.statusCode, 200);
  assert.equal(res2.statusCode, 200);
  assert.equal(res1.getHeader('x-cache'), 'MISS');
  assert.equal(res2.getHeader('x-cache'), 'COALESCED');

  const rateLimitedHandler = createSearchHandler({
    env: { YOUTUBE_API_KEY: 'dummy-test-key' },
    logger: { error() {}, warn() {}, log() {} },
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }),
    }),
  });
  const rateRes = createMockRes();
  await rateLimitedHandler({ method: 'GET', url: '/api/search?q=rate+check', headers: {} }, rateRes);
  assert.equal(rateRes.statusCode, 429);
  assert.equal(rateRes.parsed.error.code, 'RATE_LIMITED');

  const quotaHandler = createSearchHandler({
    env: { YOUTUBE_API_KEY: 'dummy-test-key' },
    logger: { error() {}, warn() {}, log() {} },
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: { errors: [{ reason: 'dailyLimitExceeded' }] } }),
    }),
  });
  const quotaRes = createMockRes();
  await quotaHandler({ method: 'GET', url: '/api/search?q=quota+check', headers: {} }, quotaRes);
  assert.equal(quotaRes.statusCode, 503);
  assert.equal(quotaRes.parsed.error.code, 'QUOTA_EXCEEDED');
  assert.match(quotaRes.parsed.error.message, /daily/i);
});

test('api/artist coalesces concurrent identical channelId requests', async () => {
  let channelCalls = 0;
  const artistHandler = createArtistHandler({
    env: { YOUTUBE_API_KEY: 'dummy-test-key' },
    logger: { error() {}, warn() {}, log() {} },
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('/channels')) {
        channelCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            items: [
              {
                id: 'UCaaaaaaaaaaaaaaaaaaaaaa',
                snippet: { title: 'Test Channel', description: '', thumbnails: {} },
                contentDetails: { relatedPlaylists: { uploads: 'UUaaaaaaaaaaaaaaaaaaaaaa' } },
                statistics: {},
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ items: [] }),
      };
    },
  });

  const res1 = createMockRes();
  const res2 = createMockRes();
  await Promise.all([
    artistHandler({ method: 'GET', url: '/api/artist?channelId=UCaaaaaaaaaaaaaaaaaaaaaa', headers: { 'x-real-ip': '2.2.2.1' } }, res1),
    artistHandler({ method: 'GET', url: '/api/artist?channelId=UCaaaaaaaaaaaaaaaaaaaaaa', headers: { 'x-real-ip': '2.2.2.2' } }, res2),
  ]);

  assert.equal(channelCalls, 1);
  assert.equal(res1.statusCode, 200);
  assert.equal(res2.statusCode, 200);
  assert.equal(res1.getHeader('x-cache'), 'MISS');
  assert.equal(res2.getHeader('x-cache'), 'COALESCED');
});
