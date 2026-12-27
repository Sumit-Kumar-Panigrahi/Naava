const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
const HTML_ENTITY_MAP = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

let entityTextarea = null;

export function isValidVideoId(videoId) {
  return typeof videoId === 'string' && VIDEO_ID_PATTERN.test(videoId);
}

export function isValidChannelId(channelId) {
  return typeof channelId === 'string' && CHANNEL_ID_PATTERN.test(channelId);
}

export function decodeHtmlEntities(value) {
  if (typeof value !== 'string') return '';
  if (!value.includes('&')) return value;

  if (typeof document !== 'undefined') {
    if (!entityTextarea) entityTextarea = document.createElement('textarea');
    entityTextarea.innerHTML = value;
    return entityTextarea.value;
  }

  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const codePoint = entity[1].toLowerCase() === 'x'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return match;
    }
    return HTML_ENTITY_MAP[entity.toLowerCase()] ?? match;
  });
}

export function formatDuration(totalSeconds) {
  const seconds = Number(totalSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const rounded = Math.floor(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const remainingSeconds = rounded % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

export function formatPlaybackTime(totalSeconds) {
  return formatDuration(totalSeconds) || '0:00';
}

export function formatPublishedDate(isoDate) {
  if (typeof isoDate !== 'string') return '';
  const timestamp = Date.parse(isoDate);
  if (!Number.isFinite(timestamp)) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function isDateWithinDays(isoDate, days, now = Date.now()) {
  if (typeof isoDate !== 'string') return false;
  const timestamp = Date.parse(isoDate);
  if (!Number.isFinite(timestamp)) return false;
  const age = now - timestamp;
  return age >= -24 * 60 * 60 * 1000 && age <= days * 24 * 60 * 60 * 1000;
}
