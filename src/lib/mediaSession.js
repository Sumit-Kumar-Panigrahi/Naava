import { decodeHtmlEntities } from './format.js';

export const MEDIA_SESSION_ACTIONS = Object.freeze([
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'seekto',
  'seekbackward',
  'seekforward',
]);

const THUMBNAIL_SIZE_PATTERN = /\/(default|mqdefault|hqdefault|sddefault|maxresdefault)\.(?:jpe?g|png|webp)(?:$|[?#])/i;
const THUMBNAIL_SIZES = {
  default: '120x90',
  mqdefault: '320x180',
  hqdefault: '480x360',
  sddefault: '640x480',
  maxresdefault: '1280x720',
};

function cleanText(value) {
  return typeof value === 'string' ? decodeHtmlEntities(value).trim() : '';
}

export function buildMediaArtwork(song) {
  if (!song || typeof song !== 'object') return [];
  const src = typeof song.thumbnail === 'string' ? song.thumbnail.trim() : '';
  if (!/^https?:\/\//i.test(src)) return [];

  const artwork = { src };
  const sizeMatch = src.match(THUMBNAIL_SIZE_PATTERN);
  if (sizeMatch) {
    const sizes = THUMBNAIL_SIZES[sizeMatch[1].toLowerCase()];
    if (sizes) artwork.sizes = sizes;
  }

  const typeMatch = src.match(/\.(jpe?g|png|webp|gif)(?:$|[?#])/i);
  if (typeMatch) {
    const extension = typeMatch[1].toLowerCase();
    artwork.type = extension === 'jpg' || extension === 'jpeg'
      ? 'image/jpeg'
      : `image/${extension}`;
  }

  return [artwork];
}

export function buildMediaMetadataInit(song) {
  if (!song || typeof song !== 'object') return null;
  const title = cleanText(song.title);
  if (!title) return null;

  const artist =
    cleanText(song.artist) ||
    cleanText(song.channel) ||
    cleanText(song.artistCredit) ||
    'Unknown artist';

  return {
    title,
    artist,
    album: cleanText(song.album),
    artwork: buildMediaArtwork(song),
  };
}

export function getMediaSession() {
  try {
    if (typeof navigator !== 'undefined' && navigator?.mediaSession) {
      return navigator.mediaSession;
    }
  } catch {
    // Restricted browsing contexts can deny access to navigator properties.
  }
  return null;
}

function getMediaMetadataConstructor() {
  try {
    return typeof globalThis !== 'undefined' && typeof globalThis.MediaMetadata === 'function'
      ? globalThis.MediaMetadata
      : null;
  } catch {
    return null;
  }
}

export function createMediaSessionController({
  mediaSession = getMediaSession(),
  MediaMetadata = getMediaMetadataConstructor(),
  actions = {},
} = {}) {
  const session = mediaSession;
  const metadataConstructor = MediaMetadata;
  let actionBindings = { ...actions };
  const registeredActions = new Set();
  let cleanedUp = false;

  const callAction = (name, argument) => {
    if (cleanedUp) return;
    const handler = actionBindings[name];
    if (typeof handler !== 'function') return;
    try {
      handler(argument);
    } catch {
      // A rejected media action must not break the existing playback UI.
    }
  };

  const handlerFactories = {
    play: () => () => callAction('play'),
    pause: () => () => callAction('pause'),
    previoustrack: () => () => callAction('previous'),
    nexttrack: () => () => callAction('next'),
    seekto: () => (details) => {
      const seekTime = Number(details?.seekTime);
      if (Number.isFinite(seekTime)) callAction('seekTo', seekTime);
    },
    seekbackward: () => (details) => {
      const requestedOffset = Math.abs(Number(details?.seekOffset));
      const offset = Number.isFinite(requestedOffset) && requestedOffset > 0 ? requestedOffset : 10;
      callAction('seekBy', -offset);
    },
    seekforward: () => (details) => {
      const requestedOffset = Math.abs(Number(details?.seekOffset));
      const offset = Number.isFinite(requestedOffset) && requestedOffset > 0 ? requestedOffset : 10;
      callAction('seekBy', offset);
    },
  };

  const clearPositionState = () => {
    if (!session || typeof session.setPositionState !== 'function') return false;
    try {
      session.setPositionState();
      return true;
    } catch {
      return false;
    }
  };

  const setActions = (nextActions = {}) => {
    if (!nextActions || typeof nextActions !== 'object') return;
    actionBindings = { ...actionBindings, ...nextActions };
  };

  const registerActionHandlers = (nextActions = null) => {
    if (nextActions) setActions(nextActions);
    if (!session || typeof session.setActionHandler !== 'function' || cleanedUp) return [];

    for (const action of MEDIA_SESSION_ACTIONS) {
      if (registeredActions.has(action)) continue;
      try {
        session.setActionHandler(action, handlerFactories[action]());
        registeredActions.add(action);
      } catch {
        // Some browsers expose Media Session but reject unsupported actions.
      }
    }

    return [...registeredActions];
  };

  const updateMetadata = (song) => {
    if (!session) return false;
    const metadataInit = buildMediaMetadataInit(song);
    if (!metadataInit) {
      try {
        session.metadata = null;
        return true;
      } catch {
        return false;
      }
    }
    if (typeof metadataConstructor !== 'function') return false;

    try {
      session.metadata = new metadataConstructor(metadataInit);
      return true;
    } catch {
      return false;
    }
  };

  const setPlaybackState = (state) => {
    if (!session || !['none', 'paused', 'playing'].includes(state)) return false;
    try {
      session.playbackState = state;
      return true;
    } catch {
      return false;
    }
  };

  const setPositionState = ({ duration, position, playbackRate = 1 } = {}) => {
    if (!session || typeof session.setPositionState !== 'function') return false;
    const safeDuration = Number(duration);
    if (!Number.isFinite(safeDuration) || safeDuration <= 0) return clearPositionState();

    const requestedPosition = Number(position);
    const safePosition = Math.min(
      Math.max(0, Number.isFinite(requestedPosition) ? requestedPosition : 0),
      safeDuration,
    );
    const requestedRate = Number(playbackRate);
    const safeRate = Number.isFinite(requestedRate) && requestedRate > 0 ? requestedRate : 1;

    try {
      session.setPositionState({
        duration: safeDuration,
        playbackRate: safeRate,
        position: safePosition,
      });
      return true;
    } catch {
      return false;
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    if (session) {
      if (typeof session.setActionHandler === 'function') {
        for (const action of registeredActions) {
          try {
            session.setActionHandler(action, null);
          } catch {
            // Ignore handlers that became unavailable during teardown.
          }
        }
      }
      try {
        session.metadata = null;
      } catch {
        // Ignore read-only or restricted Media Session objects.
      }
      try {
        session.playbackState = 'none';
      } catch {
        // Ignore read-only or restricted Media Session objects.
      }
      clearPositionState();
    }
    registeredActions.clear();
    actionBindings = {};
    cleanedUp = true;
  };

  return {
    cleanup,
    clearPositionState,
    getRegisteredActions: () => [...registeredActions],
    registerActionHandlers,
    setActions,
    setPlaybackState,
    setPositionState,
    updateMetadata,
  };
}
