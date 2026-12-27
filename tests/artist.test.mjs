import test from 'node:test';
import assert from 'node:assert/strict';
import { createArtistHandler } from '../api/artist.js';
import {
  ArtistError,
  buildArtistUrl,
  fetchArtist,
  findCollection,
  normalizeArtistPayload,
} from '../src/lib/artist.js';
import {
  buildRelatedSearches,
  deriveSearchChannels,
  getSearchSuggestions,
  SEARCH_IDEAS,
} from '../src/lib/searchExperience.js';

const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const UPLOADS_ID = 'UUabcdefghijklmnopqrstuv';
const DUMMY_KEY = 'unit-dummy-key-not-real';

function createRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    headersSent: false,
    writableEnded: false,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      this.body = body;
      this.writableEnded = true;
    },
  };
}

function invoke(handler, { method = 'GET', url = '/api/artist', headers = {}, socket = {} } = {}) {
  const req = { method, url, headers, socket: { remoteAddress: '127.0.0.1', ...socket } };
  const res = createRes();
  return Promise.resolve(handler(req, res)).then(() => ({
    status: res.statusCode,
    headers: res.headers,
    body: res.body ? JSON.parse(res.body) : null,
  }));
}

function jsonResponse(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    text: async () => JSON.stringify(body),
    json: async () => JSON.parse(JSON.stringify(body)),
  };
}

function makeUpstream({ includeUploads = true, channelDescription = 'Official &amp; channel' } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url.toString());
    calls.push(parsed);
    if (parsed.pathname.endsWith('/search')) {
      return jsonResponse({
        items: [
          {
            id: { channelId: CHANNEL_ID },
            snippet: { title: 'Mock Artist &amp; Band' },
          },
        ],
      });
    }
    if (parsed.pathname.endsWith('/channels')) {
      return jsonResponse({
        items: [
          {
            id: CHANNEL_ID,
            snippet: {
              title: 'Mock Artist &amp; Band',
              description: channelDescription,
              customUrl: '@mockartist',
              publishedAt: '2020-01-02T03:04:05.000Z',
              thumbnails: { high: { url: 'https://i.ytimg.com/channel.jpg' } },
            },
            contentDetails: { relatedPlaylists: { uploads: UPLOADS_ID } },
            statistics: { subscriberCount: '12345', videoCount: '7' },
          },
        ],
      });
    }
    if (parsed.pathname.endsWith('/playlistItems')) {
      if (!includeUploads) {
        return jsonResponse({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { ok: false, status: 403 });
      }
      return jsonResponse({
        pageInfo: { totalResults: 25 },
        items: [
          {
            contentDetails: { videoId: 'upload00001', videoPublishedAt: '2024-05-01T00:00:00.000Z' },
            snippet: {
              title: 'First Upload',
              channelTitle: 'Mock Artist',
              channelId: CHANNEL_ID,
              thumbnails: { high: { url: 'https://i.ytimg.com/vi/upload00001/hq.jpg' } },
            },
          },
          {
            contentDetails: { videoId: 'upload00002' },
            snippet: {
              title: 'private video',
              channelTitle: 'Mock Artist',
              channelId: CHANNEL_ID,
              thumbnails: {},
            },
          },
          {
            contentDetails: { videoId: 'upload00003' },
            snippet: {
              title: 'Second Upload &amp; More',
              channelTitle: 'Mock Artist',
              channelId: CHANNEL_ID,
              thumbnails: { medium: { url: 'https://i.ytimg.com/vi/upload00003/mq.jpg' } },
            },
          },
        ],
      });
    }
    if (parsed.pathname.endsWith('/videos')) {
      return jsonResponse({
        items: [
          { id: 'upload00001', contentDetails: { duration: 'PT4M5S' } },
          { id: 'upload00003', contentDetails: { duration: 'PT2M' } },
        ],
      });
    }
    throw new Error('Unexpected mock URL ' + parsed.pathname);
  };
  return { fetchImpl, calls };
}

test('buildArtistUrl only accepts valid channel IDs and otherwise sends a trimmed name', () => {
  assert.equal(buildArtistUrl({ channelId: CHANNEL_ID }), `/api/artist?channelId=${CHANNEL_ID}`);
  assert.equal(
    buildArtistUrl({ channelId: 'bad', name: '  Arijit   Singh  ' }),
    '/api/artist?name=Arijit+Singh',
  );
  assert.equal(buildArtistUrl({ name: '   ' }), '/api/artist');
  assert.equal(buildArtistUrl(), '/api/artist');
});

test('normalizeArtistPayload decodes metadata, filters unusable tracks, and never fabricates albums', () => {
  const payload = normalizeArtistPayload({
    channel: {
      channelId: CHANNEL_ID,
      title: 'Mock &amp; Artist',
      description: 'Line one &amp; more',
      customUrl: '@mock',
      thumbnail: 'https://i.ytimg.com/channel.jpg',
      publishedAt: '2020-01-02T03:04:05.000Z',
      subscriberCount: 123,
      videoCount: 4,
      resolvedByName: false,
    },
    tracks: [
      {
        videoId: 'upload00001',
        title: 'First &amp; Best',
        channel: 'Mock &amp; Artist',
        channelId: CHANNEL_ID,
        thumbnail: 'https://i.ytimg.com/vi/upload00001/hq.jpg',
        durationSeconds: 245,
        publishedAt: '2024-05-01T00:00:00.000Z',
      },
      { videoId: 'bad', title: 'Invalid', channel: 'x' },
      {
        videoId: 'upload00003',
        title: 'Second',
        channel: 'Mock',
        channelId: 'not-a-channel',
        thumbnail: 'javascript:alert(1)',
      },
    ],
    collections: [],
  });

  assert.equal(payload.channel.channelId, CHANNEL_ID);
  assert.equal(payload.channel.title, 'Mock & Artist');
  assert.equal(payload.channel.description, 'Line one & more');
  assert.equal(payload.channel.channelUrl, `https://www.youtube.com/channel/${CHANNEL_ID}`);
  assert.equal(payload.tracks.length, 2);
  assert.equal(payload.tracks[0].title, 'First & Best');
  assert.equal(payload.tracks[0].durationSeconds, 245);
  assert.equal(payload.tracks[1].channelId, null);
  assert.equal(payload.tracks[1].thumbnail, '');
  assert.equal(payload.collections.length, 1);
  assert.equal(payload.collections[0].id, 'uploads');
  assert.equal(payload.collections[0].kind, 'channel-uploads');
  assert.match(payload.collections[0].description, /not an official album/i);
  assert.equal(findCollection(payload, 'uploads').songs.length, 2);
  assert.equal(findCollection(payload, 'missing'), null);
});

test('normalizeArtistPayload rejects malformed responses with a typed error', () => {
  assert.throws(() => normalizeArtistPayload(null), (error) => {
    return error instanceof ArtistError && error.code === 'INVALID_RESPONSE';
  });
  assert.throws(() => normalizeArtistPayload({ channel: { channelId: 'bad', title: 'x' } }), {
    code: 'INVALID_RESPONSE',
  });
});

test('search experience helpers suggest, dedupe, derive channels, and build related searches without network calls', () => {
  assert.ok(SEARCH_IDEAS.length >= 4);
  const empty = getSearchSuggestions({ query: '', history: ['Odia', 'slow query'] });
  assert.deepEqual(empty.history, ['Odia', 'slow query']);
  assert.ok(empty.suggestions.length > 0);
  assert.ok(empty.suggestions.every((item) => !empty.history.some((h) => h.toLowerCase() === item.toLowerCase())));
  assert.deepEqual(empty.relatedSearches, []);

  const typed = getSearchSuggestions({ query: 'hindi', history: ['Hindi songs', 'odia'] });
  assert.ok(typed.suggestions.includes('Hindi songs'));
  assert.equal(new Set(typed.suggestions.map((item) => item.toLowerCase())).size, typed.suggestions.length);
  assert.equal(typed.relatedSearches[0], 'hindi songs');
  assert.equal(getSearchSuggestions({ query: 'a', history: [] }).relatedSearches.length, 0);

  assert.deepEqual(buildRelatedSearches('  Arijit   Singh ', 2), ['Arijit Singh songs', 'Arijit Singh live']);
  assert.deepEqual(buildRelatedSearches('', 3), []);

  const channels = deriveSearchChannels([
    {
      videoId: 'aaaaaaaaaaa',
      channel: 'Music &amp; Co',
      channelId: CHANNEL_ID,
      thumbnail: 'https://i.ytimg.com/a.jpg',
    },
    { videoId: 'bbbbbbbbbbb', channel: 'Music &amp; Co', channelId: CHANNEL_ID, thumbnail: '' },
    { videoId: 'ccccccccccc', channel: 'Naava Test', channelId: null, thumbnail: '' },
    { videoId: 'ddddddddddd', channel: 'Naava Test', channelId: 'bad', thumbnail: 'javascript:x' },
    { videoId: 'eeeeeeeeeee', channel: '', channelId: null },
  ]);
  assert.equal(channels.length, 2);
  assert.equal(channels[0].name, 'Music & Co');
  assert.equal(channels[0].channelId, CHANNEL_ID);
  assert.equal(channels[0].count, 2);
  assert.equal(channels[1].channelId, null);
  assert.equal(channels[1].thumbnail, '');
  assert.deepEqual(deriveSearchChannels(null), []);
});

test('fetchArtist calls the server endpoint and maps errors safely', async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, init) => {
      seen.push({ url, init });
      return jsonResponse({
        channel: {
          channelId: CHANNEL_ID,
          title: 'Server Artist',
          thumbnail: 'https://i.ytimg.com/c.jpg',
        },
        tracks: [],
        collections: [],
        fetchedAt: '2025-01-01T00:00:00.000Z',
      });
    };
    const result = await fetchArtist({ name: 'Server Artist' });
    assert.equal(result.channel.title, 'Server Artist');
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/api/artist?name=Server+Artist');
    assert.equal(seen[0].init.headers.Accept, 'application/json');

    globalThis.fetch = async () =>
      jsonResponse(
        { error: { code: 'ARTIST_NOT_FOUND', message: 'No matching YouTube channel was found.' } },
        { ok: false, status: 404 },
      );
    await assert.rejects(fetchArtist({ name: 'Nobody' }), (error) => {
      return error instanceof ArtistError && error.code === 'ARTIST_NOT_FOUND' && error.status === 404;
    });

    await assert.rejects(fetchArtist({ name: '   ' }), { code: 'INVALID_QUERY' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('artist handler validates method and parameters without calling upstream', async () => {
  const { fetchImpl, calls } = makeUpstream();
  const handler = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl,
    logger: { error() {}, warn() {}, log() {} },
  });

  const post = await invoke(handler, { method: 'POST', url: '/api/artist?name=x' });
  assert.equal(post.status, 405);
  assert.equal(post.body.error.code, 'METHOD_NOT_ALLOWED');
  assert.equal(post.headers.allow, 'GET');
  assert.equal(post.headers['cache-control'], 'no-store');

  const unknownParam = await invoke(handler, { url: '/api/artist?name=x&key=leak' });
  assert.equal(unknownParam.status, 400);
  assert.equal(unknownParam.body.error.code, 'UNSUPPORTED_PARAMETER');

  const badChannel = await invoke(handler, { url: '/api/artist?channelId=not-valid' });
  assert.equal(badChannel.status, 400);
  assert.equal(badChannel.body.error.code, 'INVALID_PARAMETER');

  const missing = await invoke(handler, { url: '/api/artist' });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, 'INVALID_PARAMETER');

  const tooLong = await invoke(handler, { url: `/api/artist?name=${'a'.repeat(101)}` });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.body.error.code, 'INVALID_PARAMETER');

  assert.equal(calls.length, 0);
});

test('artist handler returns channel profile, uploads, durations, cache headers, and never leaks the API key', async () => {
  const { fetchImpl, calls } = makeUpstream();
  let timestamp = 1_000_000;
  const handler = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl,
    now: () => timestamp,
    cacheTtlMs: 60_000,
    rateLimitMax: 100,
    logger: { error() {}, warn() {}, log() {} },
  });

  const first = await invoke(handler, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(first.status, 200);
  assert.equal(first.headers['x-cache'], 'MISS');
  assert.match(first.headers['cache-control'], /s-maxage=300/);
  assert.equal(first.body.channel.channelId, CHANNEL_ID);
  assert.equal(first.body.channel.title, 'Mock Artist &amp; Band');
  assert.equal(first.body.channel.subscriberCount, 12345);
  assert.equal(first.body.channel.videoCount, 7);
  assert.equal(first.body.availableUploads, 25);
  assert.equal(first.body.tracks.length, 2);
  assert.equal(first.body.tracks[0].videoId, 'upload00001');
  assert.equal(first.body.tracks[0].durationSeconds, 245);
  assert.equal(first.body.tracks[1].durationSeconds, 120);
  assert.equal(first.body.collections.length, 1);
  assert.equal(first.body.collections[0].trackCount, 25);
  assert.match(first.body.collections[0].description, /not an official album/i);
  assert.ok(!JSON.stringify(first.body).includes(DUMMY_KEY));
  assert.equal(calls.filter((url) => url.pathname.endsWith('/channels')).length, 1);

  timestamp += 10_000;
  const second = await invoke(handler, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(second.status, 200);
  assert.equal(second.headers['x-cache'], 'HIT');
  assert.equal(calls.filter((url) => url.pathname.endsWith('/channels')).length, 1);
  assert.ok(calls.every((url) => !JSON.stringify(second.body).includes('unit-dummy-key')));

  timestamp += 61_000;
  const refreshed = await invoke(handler, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(refreshed.headers['x-cache'], 'MISS');
  assert.equal(calls.filter((url) => url.pathname.endsWith('/channels')).length, 2);
});

test('artist handler resolves a channel by name and caches the resolved profile', async () => {
  const { fetchImpl, calls } = makeUpstream();
  const handler = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl,
    rateLimitMax: 100,
    logger: { error() {}, warn() {}, log() {} },
  });

  const byName = await invoke(handler, { url: '/api/artist?name=%20Mock%20Artist%20' });
  assert.equal(byName.status, 200);
  assert.equal(byName.body.channel.channelId, CHANNEL_ID);
  assert.equal(byName.body.channel.resolvedByName, true);
  assert.ok(calls.some((url) => url.pathname.endsWith('/search') && url.searchParams.get('type') === 'channel'));

  const cached = await invoke(handler, { url: '/api/artist?name=mock%20artist' });
  assert.equal(cached.status, 200);
  assert.equal(cached.headers['x-cache'], 'HIT');
  assert.equal(calls.filter((url) => url.pathname.endsWith('/search')).length, 1);
});

test('artist handler still returns profile when uploads are quota-limited, and maps hard errors safely', async () => {
  const { fetchImpl } = makeUpstream({ includeUploads: false });
  const handler = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl,
    rateLimitMax: 100,
    logger: { error() {}, warn() {}, log() {} },
  });

  const partial = await invoke(handler, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(partial.status, 200);
  assert.equal(partial.body.channel.channelId, CHANNEL_ID);
  assert.equal(partial.body.tracks.length, 0);
  assert.equal(partial.body.collections[0].songs.length, 0);

  const upstreamFail = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl: async () => jsonResponse({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { ok: false, status: 403 }),
    logger: { error() {}, warn() {}, log() {} },
  });
  const quota = await invoke(upstreamFail, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(quota.status, 503);
  assert.equal(quota.body.error.code, 'QUOTA_EXCEEDED');

  const notFound = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl: async () => jsonResponse({ items: [] }),
    logger: { error() {}, warn() {}, log() {} },
  });
  const missing = await invoke(notFound, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'ARTIST_NOT_FOUND');

  const network = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl: async () => {
      throw new TypeError('offline');
    },
    logger: { error() {}, warn() {}, log() {} },
  });
  const offline = await invoke(network, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(offline.status, 502);
  assert.equal(offline.body.error.code, 'UPSTREAM_UNAVAILABLE');
});

test('artist handler rate limits per client, reports configuration errors, and never leaks upstream messages', async () => {
  const { fetchImpl } = makeUpstream();
  const limited = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl,
    now: () => 5000,
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1,
    logger: { error() {}, warn() {}, log() {} },
  });
  const first = await invoke(limited, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(first.status, 200);
  const second = await invoke(limited, { url: `/api/artist?channelId=${CHANNEL_ID}` });
  assert.equal(second.status, 429);
  assert.equal(second.body.error.code, 'RATE_LIMITED');
  assert.equal(second.headers['retry-after'], '60');
  assert.equal(second.headers['cache-control'], 'no-store');

  const otherClient = await invoke(limited, {
    url: `/api/artist?channelId=${CHANNEL_ID}`,
    socket: { remoteAddress: '10.0.0.2' },
  });
  assert.equal(otherClient.status, 200);

  const unconfigured = createArtistHandler({
    env: {},
    fetchImpl,
    logger: { error() {}, warn() {}, log() {} },
  });
  const missingKey = await invoke(unconfigured, { url: `/api/artist?name=test` });
  assert.equal(missingKey.status, 503);
  assert.equal(missingKey.body.error.code, 'CONFIGURATION_ERROR');

  const leaking = createArtistHandler({
    env: { YOUTUBE_API_KEY: DUMMY_KEY },
    fetchImpl: async () =>
      jsonResponse(
        { error: { message: `Bad key ${DUMMY_KEY}`, errors: [{ reason: 'keyInvalid' }] } },
        { ok: false, status: 400 },
      ),
    logger: { error() {}, warn() {}, log() {} },
  });
  const configError = await invoke(leaking, { url: `/api/artist?name=test` });
  assert.equal(configError.status, 503);
  assert.equal(configError.body.error.code, 'CONFIGURATION_ERROR');
  assert.ok(!JSON.stringify(configError.body).includes(DUMMY_KEY));
});
