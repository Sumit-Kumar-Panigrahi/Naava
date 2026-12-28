import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildMediaArtwork,
  buildMediaMetadataInit,
  createMediaSessionController,
  MEDIA_SESSION_ACTIONS,
} from '../src/lib/mediaSession.js';
import { createShuffleOrder, getAdjacentIndex, getUpcomingEntries } from '../src/lib/queue.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

class FakeMediaMetadata {
  constructor(init) {
    Object.assign(this, init);
  }
}

class FakeMediaSession {
  constructor({ unsupportedActions = [] } = {}) {
    this.unsupportedActions = new Set(unsupportedActions);
    this.handlers = new Map();
    this.clearedActions = [];
    this.metadata = null;
    this.playbackState = 'none';
    this.positionState = null;
    this.positionClears = 0;
  }

  setActionHandler(action, handler) {
    if (this.unsupportedActions.has(action)) {
      throw new TypeError(`Unsupported action: ${action}`);
    }
    if (handler === null) {
      this.clearedActions.push(action);
      this.handlers.delete(action);
      return;
    }
    this.handlers.set(action, handler);
  }

  setPositionState(state) {
    if (state === undefined) {
      this.positionClears += 1;
      this.positionState = null;
      return;
    }
    if (!(state.duration > 0) || state.position < 0 || state.position > state.duration) {
      throw new TypeError('Invalid position state');
    }
    this.positionState = { ...state };
  }
}

const SAMPLE_SONG = {
  videoId: 'dQw4w9WgXcQ',
  title: 'Track &amp; Tune',
  channel: 'Artist &amp; Co',
  thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg?sqp=test',
  durationSeconds: 213,
};

test('Media Session metadata and artwork are built from the active song', () => {
  const metadata = buildMediaMetadataInit(SAMPLE_SONG);
  assert.deepEqual(metadata, {
    title: 'Track & Tune',
    artist: 'Artist & Co',
    album: '',
    artwork: [
      {
        src: SAMPLE_SONG.thumbnail,
        sizes: '480x360',
        type: 'image/jpeg',
      },
    ],
  });

  const fallback = buildMediaMetadataInit({
    title: '  Solo Track  ',
    artistCredit: 'Credit &amp; Singer',
    thumbnail: 'javascript:alert(1)',
  });
  assert.equal(fallback.title, 'Solo Track');
  assert.equal(fallback.artist, 'Credit & Singer');
  assert.deepEqual(fallback.artwork, []);
  assert.equal(buildMediaMetadataInit({ title: '   ' }), null);
  assert.equal(buildMediaMetadataInit(null), null);
  assert.deepEqual(buildMediaArtwork({ thumbnail: 'not-a-url' }), []);
});

test('Media Session controller feature-detects actions and maps them to existing player controls', () => {
  const calls = [];
  const session = new FakeMediaSession({ unsupportedActions: ['seekforward', 'previoustrack'] });
  const controller = createMediaSessionController({
    mediaSession: session,
    MediaMetadata: FakeMediaMetadata,
  });

  const registered = controller.registerActionHandlers({
    play: () => calls.push(['play']),
    pause: () => calls.push(['pause']),
    previous: () => calls.push(['previous']),
    next: () => calls.push(['next']),
    seekTo: (seconds) => calls.push(['seekTo', seconds]),
    seekBy: (seconds) => calls.push(['seekBy', seconds]),
  });

  assert.deepEqual(
    registered.slice().sort(),
    ['nexttrack', 'pause', 'play', 'seekbackward', 'seekto'].sort(),
  );
  assert.ok(!session.handlers.has('seekforward'));
  assert.ok(!session.handlers.has('previoustrack'));
  assert.equal(MEDIA_SESSION_ACTIONS.includes('seekto'), true);

  session.handlers.get('play')();
  session.handlers.get('pause')();
  session.handlers.get('nexttrack')();
  session.handlers.get('seekto')({ seekTime: 42.5 });
  session.handlers.get('seekto')({ seekTime: Number.NaN });
  session.handlers.get('seekbackward')({ seekOffset: 15 });
  session.handlers.get('seekbackward')({});

  assert.deepEqual(calls, [
    ['play'],
    ['pause'],
    ['next'],
    ['seekTo', 42.5],
    ['seekBy', -15],
    ['seekBy', -10],
  ]);
});

test('Media Session metadata, playback state, position state, and cleanup stay synchronized', () => {
  const session = new FakeMediaSession();
  const controller = createMediaSessionController({
    mediaSession: session,
    MediaMetadata: FakeMediaMetadata,
  });
  controller.registerActionHandlers({
    play: () => {},
    pause: () => {},
    previous: () => {},
    next: () => {},
    seekTo: () => {},
    seekBy: () => {},
  });

  assert.equal(controller.updateMetadata(SAMPLE_SONG), true);
  assert.equal(session.metadata.title, 'Track & Tune');
  assert.equal(session.metadata.artist, 'Artist & Co');
  assert.equal(session.metadata.artwork[0].src, SAMPLE_SONG.thumbnail);

  assert.equal(controller.setPlaybackState('playing'), true);
  assert.equal(session.playbackState, 'playing');
  assert.equal(controller.setPlaybackState('buffering'), false);
  assert.equal(session.playbackState, 'playing');

  assert.equal(controller.setPositionState({ duration: 120, position: 150, playbackRate: 1 }), true);
  assert.deepEqual(session.positionState, {
    duration: 120,
    playbackRate: 1,
    position: 120,
  });
  assert.equal(controller.setPositionState({ duration: 0, position: 10 }), true);
  assert.equal(session.positionState, null);
  assert.equal(session.positionClears, 1);

  controller.updateMetadata(null);
  assert.equal(session.metadata, null);
  controller.updateMetadata(SAMPLE_SONG);

  controller.cleanup();
  assert.equal(session.metadata, null);
  assert.equal(session.playbackState, 'none');
  assert.equal(session.handlers.size, 0);
  assert.equal(session.clearedActions.length, MEDIA_SESSION_ACTIONS.length);
  assert.equal(session.positionState, null);
  assert.ok(session.positionClears >= 2);

  controller.cleanup();
  assert.equal(session.clearedActions.length, MEDIA_SESSION_ACTIONS.length);
});

test('Media Session controller safely no-ops when the API is unavailable or incomplete', () => {
  const unavailable = createMediaSessionController({ mediaSession: null, MediaMetadata: null });
  assert.deepEqual(unavailable.registerActionHandlers({ play: () => {} }), []);
  assert.equal(unavailable.updateMetadata(SAMPLE_SONG), false);
  assert.equal(unavailable.setPlaybackState('playing'), false);
  assert.equal(unavailable.setPositionState({ duration: 100, position: 5 }), false);
  unavailable.cleanup();

  const incompleteSession = new FakeMediaSession();
  const noMetadata = createMediaSessionController({
    mediaSession: incompleteSession,
    MediaMetadata: null,
  });
  assert.equal(noMetadata.updateMetadata(SAMPLE_SONG), false);
  assert.equal(incompleteSession.metadata, null);
});

test('useMusicPlayer wires Media Session to existing playback state without fake media or PiP hacks', () => {
  const playerHook = readFileSync(join(ROOT, 'src', 'hooks', 'useMusicPlayer.js'), 'utf8');
  const helper = readFileSync(join(ROOT, 'src', 'lib', 'mediaSession.js'), 'utf8');

  assert.ok(playerHook.includes('createMediaSessionController'));
  assert.ok(playerHook.includes('controller.registerActionHandlers({'));
  assert.ok(playerHook.includes('controller.updateMetadata(currentSong)'));
  assert.ok(playerHook.includes("controller.setPlaybackState(isPlaying ? 'playing' : 'paused')"));
  assert.ok(playerHook.includes('controller.setPositionState({ duration, position: currentTime, playbackRate: 1 })'));
  assert.ok(playerHook.includes('controller.cleanup()'));
  assert.ok(helper.includes('navigator?.mediaSession'));
  assert.ok(helper.includes('session.setActionHandler(action, handlerFactories[action]())'));
  assert.ok(helper.includes('session.setActionHandler(action, null)'));
  assert.ok(helper.includes('session.metadata = null'));

  assert.ok(!/visibilitychange|document\.hidden/.test(playerHook));
  assert.ok(!/new Audio|createElement\(['"]audio|<audio/i.test(playerHook));
  assert.ok(!/requestPictureInPicture|pictureInPictureEnabled|documentPictureInPicture/i.test(playerHook));
  assert.ok(!/requestPictureInPicture|pictureInPictureEnabled|documentPictureInPicture/i.test(helper));
});

test('floating mini player stays in the persistent root shell with safe-area spacing and touch controls', () => {
  const player = readFileSync(join(ROOT, 'src', 'components', 'Player.jsx'), 'utf8');
  const app = readFileSync(join(ROOT, 'src', 'App.jsx'), 'utf8');
  const css = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8');
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

  assert.ok(player.includes('mini-player-shell'));
  assert.ok(player.includes('mini-player-card'));
  assert.ok(player.includes('Open full player for'));
  assert.ok(player.includes('Close mini player'));
  assert.ok(player.includes('Previous song'));
  assert.ok(player.includes('Next song'));
  assert.ok(player.includes('{!overlayOpen && currentSong && isMiniVisible && ('));
  assert.ok(player.includes('h-11 w-11') && player.includes('h-10 w-10'));

  const mainCloseIndex = app.indexOf('</main>');
  const playerIndex = app.indexOf('<Player');
  assert.ok(mainCloseIndex > 0 && playerIndex > mainCloseIndex);
  assert.ok(app.includes('hasVisibleMiniPlayer'));
  assert.ok(app.includes('toast-above-mini'));

  assert.ok(css.includes('.mini-player-shell'));
  assert.ok(css.includes('env(safe-area-inset-bottom'));
  assert.ok(css.includes('env(safe-area-inset-top'));
  assert.ok(css.includes('.mini-player-card'));
  assert.ok(css.includes('@keyframes miniPlayerIn'));
  assert.ok(css.includes('.footer-with-mini'));
  assert.ok(css.includes('.toast-above-mini'));
  assert.ok(html.includes('viewport-fit=cover'));
});

test('queue, shuffle, repeat, next, and previous behavior remains intact', () => {
  const queue = [
    { videoId: 'aaaaaaaaaaa', title: 'A' },
    { videoId: 'bbbbbbbbbbb', title: 'B' },
    { videoId: 'ccccccccccc', title: 'C' },
  ];

  assert.equal(getAdjacentIndex({ queue, currentIndex: 1, shuffle: false, shuffleOrder: [], repeat: 'off' }, 1), 2);
  assert.equal(getAdjacentIndex({ queue, currentIndex: 1, shuffle: false, shuffleOrder: [], repeat: 'off' }, -1), 0);
  assert.equal(getAdjacentIndex({ queue, currentIndex: 2, shuffle: false, shuffleOrder: [], repeat: 'off' }, 1), -1);
  assert.equal(getAdjacentIndex({ queue, currentIndex: 2, shuffle: false, shuffleOrder: [], repeat: 'all' }, 1), 0);
  assert.equal(getAdjacentIndex({ queue, currentIndex: 0, shuffle: false, shuffleOrder: [], repeat: 'all' }, -1), 2);
  assert.equal(
    getAdjacentIndex({ queue, currentIndex: 1, shuffle: false, shuffleOrder: [], repeat: 'one' }, 1, { fromEnded: true }),
    1,
  );

  const shuffleOrder = createShuffleOrder(queue, 0, () => 0.5);
  assert.equal(shuffleOrder[0], 'aaaaaaaaaaa');
  assert.deepEqual([...shuffleOrder].sort(), ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']);
  assert.deepEqual(
    getUpcomingEntries({ queue, currentIndex: 0, shuffle: true, shuffleOrder: ['aaaaaaaaaaa', 'ccccccccccc', 'bbbbbbbbbbb'], repeat: 'off' })
      .map((entry) => entry.song.videoId),
    ['ccccccccccc', 'bbbbbbbbbbb'],
  );
  assert.equal(
    getAdjacentIndex({
      queue,
      currentIndex: 1,
      shuffle: true,
      shuffleOrder: ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'],
      repeat: 'off',
    }, 1),
    2,
  );
});
