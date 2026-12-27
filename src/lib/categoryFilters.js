const ARIJIT_CREDIT_PATTERN = /\barijit\s+singh\b/i;
const COMPILATION_TITLE_PATTERN = /\b(?:jukebox|mashup|non[\s-]?stop|compilation|best\s+of|evergreen\s+hits|full\s+album)\b/i;
const COVER_TITLE_PATTERN = /\b(?:cover|tribute|karaoke|instrumental|recreated|parody|mashup|jukebox|8d\s+audio|slowed\s*(?:\+|&|and)\s*reverb)\b/i;

export function isArijitSinghSong(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.isCover === true || item.isCompilation === true) return false;
  const title = typeof item.title === 'string' ? item.title : '';
  if (COVER_TITLE_PATTERN.test(title)) return false;

  const artistCredit = typeof item.artistCredit === 'string' ? item.artistCredit.trim() : '';
  if (!artistCredit) return false;
  return ARIJIT_CREDIT_PATTERN.test(artistCredit);
}

export function is90sHindiSong(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.isCompilation === true) return false;
  const title = typeof item.title === 'string' ? item.title : '';
  if (COMPILATION_TITLE_PATTERN.test(title)) return false;
  if (item.isHindi !== true) return false;

  const year = item.releaseYear;
  return Number.isInteger(year) && year >= 1990 && year <= 1999;
}

export const HINDI_90S_MAX_ITEMS = 20;

export function dedupeAndCapSongs(items, limit = HINDI_90S_MAX_ITEMS) {
  if (!Array.isArray(items)) return [];
  const seenIds = new Set();
  const result = [];
  for (const item of items) {
    if (!item || typeof item.videoId !== 'string' || seenIds.has(item.videoId)) continue;
    seenIds.add(item.videoId);
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}

export function filterItemsByCategory(items, categoryId) {
  if (!Array.isArray(items)) return [];
  if (categoryId === 'romantic') {
    return items.filter(isArijitSinghSong);
  }
  if (categoryId === 'hindi-90s') {
    return dedupeAndCapSongs(items.filter(is90sHindiSong), HINDI_90S_MAX_ITEMS);
  }
  return items;
}
