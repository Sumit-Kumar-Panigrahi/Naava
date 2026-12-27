import { decodeHtmlEntities } from './format.js';

export const SEARCH_IDEAS = [
  'Bollywood hits',
  'Hindi songs',
  'English pop',
  'Punjabi music',
  'Lo-fi study',
  'Workout mix',
  'Romantic songs',
  'Devotional songs',
];

const RELATED_MODIFIERS = ['songs', 'live', 'acoustic', 'remix', 'cover'];

export function buildRelatedSearches(query, limit = 5) {
  const trimmed = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : '';
  if (trimmed.length < 2) return [];

  const lower = trimmed.toLowerCase();
  const results = [];
  const seen = new Set([lower]);

  for (const modifier of RELATED_MODIFIERS) {
    const candidate = `${trimmed} ${modifier}`;
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(candidate);
    if (results.length >= limit) break;
  }
  return results;
}

export function getSearchSuggestions({ query = '', history = [] } = {}) {
  const safeHistory = Array.isArray(history)
    ? history.filter((item) => typeof item === 'string' && item.trim()).slice(0, 10)
    : [];
  const trimmedQuery = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : '';
  const lower = trimmedQuery.toLowerCase();

  if (!lower) {
    return {
      history: safeHistory.slice(0, 6),
      suggestions: SEARCH_IDEAS
        .slice(0, 5)
        .filter((idea) => !safeHistory.some((item) => item.toLowerCase() === idea.toLowerCase())),
      relatedSearches: [],
    };
  }

  const historyMatches = safeHistory
    .filter((item) => item.toLowerCase().includes(lower) && item.toLowerCase() !== lower)
    .slice(0, 3);
  const ideaMatches = SEARCH_IDEAS
    .filter((idea) => idea.toLowerCase().includes(lower) && idea.toLowerCase() !== lower)
    .slice(0, 3);
  const suggestions = [...historyMatches, ...ideaMatches].filter(
    (item, index, list) => list.findIndex((other) => other.toLowerCase() === item.toLowerCase()) === index,
  );

  return {
    history: safeHistory.slice(0, 6),
    suggestions: suggestions.slice(0, 5),
    relatedSearches: buildRelatedSearches(trimmedQuery, 4),
  };
}

export function deriveSearchChannels(items) {
  if (!Array.isArray(items)) return [];
  const map = new Map();

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const name = typeof item.channel === 'string' ? decodeHtmlEntities(item.channel).trim() : '';
    const channelId = typeof item.channelId === 'string' && /^UC[A-Za-z0-9_-]{22}$/.test(item.channelId)
      ? item.channelId
      : null;
    if (!name && !channelId) continue;
    const key = channelId ? `id:${channelId}` : `name:${name.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (!existing.thumbnail && typeof item.thumbnail === 'string' && /^https?:\/\//i.test(item.thumbnail)) {
        existing.thumbnail = item.thumbnail;
      }
    } else {
      map.set(key, {
        key,
        channelId,
        name: name || 'YouTube channel',
        count: 1,
        thumbnail:
          typeof item.thumbnail === 'string' && /^https?:\/\//i.test(item.thumbnail)
            ? item.thumbnail
            : '',
      });
    }
  }

  return [...map.values()].sort((left, right) => {
    if (right.count !== left.count) return right.count - left.count;
    return left.name.localeCompare(right.name);
  });
}
