import { decodeHtmlEntities, isValidChannelId, isValidVideoId } from './format.js';

export const SIGNAL_WEIGHTS = Object.freeze({
  like: 3,
  playlist: 2,
  recent: 2,
  search: 1,
});

export const SCORE_WEIGHTS = Object.freeze({
  preferredArtist: 40,
  preferredLanguage: 20,
  notRecentlyPlayed: 10,
  recentRelease: 10,
  inRecentTop: -25,
});

const DEFAULT_RECENT_EXCLUDE_COUNT = 10;
const DEFAULT_FRESHNESS_WINDOW_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

const LANGUAGE_PATTERNS = Object.freeze({
  hindi: /\b(?:hindi|bollywood|hindustani)\b|[\u0900-\u097F]/i,
  odia: /\b(?:odia|oriya)\b|[\u0B00-\u0B7F]/i,
  punjabi: /\b(?:punjabi|bhangra)\b|[\u0A00-\u0A7F]/i,
  english: /\b(?:english|english\s+pop|hollywood)\b/i,
});

const CATEGORY_PATTERNS = Object.freeze({
  bollywood: /\b(?:bollywood|hindi\s+film)\b/i,
  romantic: /\b(?:romantic|love\s+song|pyaar|ishq)\b/i,
  sad: /\b(?:sad|heartbreak|bewafa|emotional)\b/i,
  chill: /\b(?:chill|lofi|lo-fi|relax|acoustic|unplugged)\b/i,
  workout: /\b(?:workout|gym|fitness|running)\b/i,
  party: /\b(?:party|dance|club|dj\s+mix)\b/i,
  devotional: /\b(?:devotional|bhajan|aarti|mantra|shiva|hanuman|krishna|ganesh|durga|jagannath)\b/i,
  'hindi-90s': /\b(?:90s|1990s|90['’]s)\b/i,
});

const EXPLICIT_LANGUAGE_LINE_PATTERN = /\blanguage\s*[:\-–—]\s*(hindi|odia|oriya|punjabi|english)\b/i;

function cleanString(value) {
  if (typeof value !== 'string') return '';
  return decodeHtmlEntities(value).replace(/\s+/g, ' ').trim();
}

function normalizeKey(value) {
  return cleanString(value).toLowerCase();
}

function buildTitleChannelKey(item) {
  const title = normalizeKey(item?.title);
  const channel = normalizeKey(item?.channel);
  return `${title}|${channel}`;
}

function buildArtistKey(item) {
  if (isValidChannelId(item?.channelId)) {
    return `id:${item.channelId}`;
  }
  const nameKey = normalizeKey(item?.channel);
  if (!nameKey) return '';
  return `name:${nameKey}`;
}

function isValidTrack(item) {
  if (!item || typeof item !== 'object') return false;
  if (!isValidVideoId(item.videoId)) return false;
  return Boolean(cleanString(item.title));
}

function detectLanguageEvidence(text, item = null) {
  const matches = new Set();
  const safeText = cleanString(text);

  if (item?.isHindi === true) {
    matches.add('hindi');
  }

  const explicit = EXPLICIT_LANGUAGE_LINE_PATTERN.exec(safeText);
  if (explicit) {
    const raw = explicit[1].toLowerCase();
    matches.add(raw === 'oriya' ? 'odia' : raw);
    return matches;
  }

  for (const [language, pattern] of Object.entries(LANGUAGE_PATTERNS)) {
    if (pattern.test(safeText)) {
      matches.add(language);
    }
  }

  return matches;
}

function detectCategoryEvidence(text) {
  const matches = new Set();
  const safeText = cleanString(text);
  if (!safeText) return matches;

  for (const [category, pattern] of Object.entries(CATEGORY_PATTERNS)) {
    if (pattern.test(safeText)) {
      matches.add(category);
    }
  }

  return matches;
}

function addWeight(map, key, amount) {
  if (!key || !Number.isFinite(amount) || amount <= 0) return;
  map.set(key, (map.get(key) || 0) + amount);
}

function addTrackToProfile({
  item,
  source,
  weight,
  artistMap,
  languageWeights,
  categoryWeights,
}) {
  const artistKey = buildArtistKey(item);
  if (artistKey) {
    const existing = artistMap.get(artistKey);
    if (existing) {
      existing.weight += weight;
      existing.sources[source] = (existing.sources[source] || 0) + 1;
      if (!existing.channelId && isValidChannelId(item.channelId)) {
        existing.channelId = item.channelId;
      }
      if (!existing.name && cleanString(item.channel)) {
        existing.name = cleanString(item.channel);
      }
    } else {
      artistMap.set(artistKey, {
        key: artistKey,
        channelId: isValidChannelId(item.channelId) ? item.channelId : null,
        name: cleanString(item.channel),
        weight,
        sources: { likes: 0, playlists: 0, recent: 0, [source]: 1 },
      });
    }
  }

  const combinedText = `${cleanString(item.title)} ${cleanString(item.channel)}`;
  const languages = detectLanguageEvidence(combinedText, item);
  for (const language of languages) {
    addWeight(languageWeights, language, weight);
  }

  const categories = detectCategoryEvidence(combinedText);
  for (const category of categories) {
    addWeight(categoryWeights, category, weight);
  }
}

export function createEmptyTasteProfile() {
  return {
    topArtists: [],
    topChannelIds: [],
    topArtistNames: [],
    languageWeights: {},
    categoryWeights: {},
    recentVideoIds: [],
    recentTopIds: [],
    likedVideoIds: [],
    playlistVideoIds: [],
    searchTopics: [],
    totalSignals: 0,
    hasEnoughData: false,
  };
}

export function extractTasteProfile(library, searchHistory = []) {
  const artistMap = new Map();
  const languageWeights = new Map();
  const categoryWeights = new Map();

  const likedVideoIds = [];
  const likedSeen = new Set();
  const rawLiked = library && typeof library === 'object' ? library.likedSongs : null;
  if (rawLiked && typeof rawLiked === 'object') {
    const entries = Array.isArray(rawLiked) ? rawLiked : Object.values(rawLiked);
    for (const item of entries) {
      if (!isValidTrack(item) || likedSeen.has(item.videoId)) continue;
      likedSeen.add(item.videoId);
      likedVideoIds.push(item.videoId);
      addTrackToProfile({
        item,
        source: 'likes',
        weight: SIGNAL_WEIGHTS.like,
        artistMap,
        languageWeights,
        categoryWeights,
      });
    }
  }

  const playlistVideoIds = [];
  const playlistSeen = new Set();
  const rawPlaylists = library && Array.isArray(library.playlists) ? library.playlists : [];
  for (const playlist of rawPlaylists) {
    if (!playlist || typeof playlist !== 'object') continue;
    const playlistName = cleanString(playlist.name);
    if (playlistName) {
      for (const language of detectLanguageEvidence(playlistName)) {
        addWeight(languageWeights, language, SIGNAL_WEIGHTS.search);
      }
      for (const category of detectCategoryEvidence(playlistName)) {
        addWeight(categoryWeights, category, SIGNAL_WEIGHTS.search);
      }
    }
    const songs = Array.isArray(playlist.songs) ? playlist.songs : [];
    for (const item of songs) {
      if (!isValidTrack(item) || playlistSeen.has(item.videoId)) continue;
      playlistSeen.add(item.videoId);
      playlistVideoIds.push(item.videoId);
      addTrackToProfile({
        item,
        source: 'playlists',
        weight: SIGNAL_WEIGHTS.playlist,
        artistMap,
        languageWeights,
        categoryWeights,
      });
    }
  }

  const recentVideoIds = [];
  const recentSeen = new Set();
  const rawRecent = library && Array.isArray(library.recentlyPlayed) ? library.recentlyPlayed : [];
  for (const item of rawRecent) {
    if (!isValidTrack(item) || recentSeen.has(item.videoId)) continue;
    recentSeen.add(item.videoId);
    recentVideoIds.push(item.videoId);
    addTrackToProfile({
      item,
      source: 'recent',
      weight: SIGNAL_WEIGHTS.recent,
      artistMap,
      languageWeights,
      categoryWeights,
    });
  }

  const searchTopics = [];
  const searchSeen = new Set();
  const rawHistory = Array.isArray(searchHistory) ? searchHistory : [];
  for (const entry of rawHistory) {
    const cleaned = cleanString(entry);
    const key = cleaned.toLowerCase();
    if (!cleaned || searchSeen.has(key)) continue;
    searchSeen.add(key);
    searchTopics.push(cleaned);
    for (const language of detectLanguageEvidence(cleaned)) {
      addWeight(languageWeights, language, SIGNAL_WEIGHTS.search);
    }
    for (const category of detectCategoryEvidence(cleaned)) {
      addWeight(categoryWeights, category, SIGNAL_WEIGHTS.search);
    }
    if (searchTopics.length >= 10) break;
  }

  const topArtists = [...artistMap.values()].sort((left, right) => {
    if (right.weight !== left.weight) return right.weight - left.weight;
    return left.key.localeCompare(right.key);
  });

  const topChannelIds = topArtists
    .filter((artist) => artist.channelId)
    .map((artist) => artist.channelId);
  const topArtistNames = topArtists
    .map((artist) => normalizeKey(artist.name))
    .filter(Boolean);

  const uniqueTrackSignals = new Set([
    ...likedVideoIds,
    ...playlistVideoIds,
    ...recentVideoIds,
  ]);
  const totalSignals = uniqueTrackSignals.size + searchTopics.length;

  return {
    topArtists,
    topChannelIds,
    topArtistNames,
    languageWeights: Object.fromEntries(languageWeights),
    categoryWeights: Object.fromEntries(categoryWeights),
    recentVideoIds,
    recentTopIds: recentVideoIds.slice(0, DEFAULT_RECENT_EXCLUDE_COUNT),
    likedVideoIds,
    playlistVideoIds,
    searchTopics,
    totalSignals,
    hasEnoughData: totalSignals > 0,
  };
}

export function inferPreferredLanguage(profile) {
  const weights = profile?.languageWeights;
  if (!weights || typeof weights !== 'object') return null;

  const ranked = Object.entries(weights)
    .filter(([lang, weight]) => Object.hasOwn(LANGUAGE_PATTERNS, lang) && Number.isFinite(weight) && weight > 0)
    .sort((left, right) => {
      if (right[1] !== left[1]) return right[1] - left[1];
      return left[0].localeCompare(right[0]);
    });

  if (ranked.length === 0) return null;
  const [topLanguage, topWeight] = ranked[0];
  const secondWeight = ranked[1]?.[1] || 0;

  // Require at least moderate signal (e.g. >= 2) and a clear margin over the runner-up
  // so ambiguous or single-search histories return null instead of guessing.
  if (topWeight < 2) return null;
  if (secondWeight > 0 && topWeight < secondWeight * 1.25) return null;

  return topLanguage;
}

function isPreferredArtist(item, topArtists) {
  if (!Array.isArray(topArtists) || topArtists.length === 0) return false;
  const topSlice = topArtists.slice(0, 5);
  const itemChannelId = isValidChannelId(item?.channelId) ? item.channelId : null;
  const itemChannelName = normalizeKey(item?.channel);

  return topSlice.some((artist) => {
    if (itemChannelId && artist.channelId) {
      return itemChannelId === artist.channelId;
    }
    return Boolean(itemChannelName && normalizeKey(artist.name) === itemChannelName);
  });
}

function isWithinFreshnessWindow(publishedAt, now, windowDays) {
  if (typeof publishedAt !== 'string') return false;
  const timestamp = Date.parse(publishedAt);
  if (!Number.isFinite(timestamp)) return false;
  const ageMs = now - timestamp;
  return ageMs >= 0 && ageMs <= windowDays * DAY_MS;
}

export function scoreAndRankCandidates(candidates, profile, options = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];

  const {
    allowFreshness = true,
    excludeCovers = true,
    excludeCompilations = true,
    excludeVideoIds = null,
    preferredLanguage = inferPreferredLanguage(profile),
    freshnessWindowDays = DEFAULT_FRESHNESS_WINDOW_DAYS,
    now = Date.now(),
  } = options;

  const excludedSet = excludeVideoIds instanceof Set
    ? excludeVideoIds
    : new Set(Array.isArray(excludeVideoIds) ? excludeVideoIds : []);
  const recentSet = new Set(Array.isArray(profile?.recentVideoIds) ? profile.recentVideoIds : []);
  const recentTopSet = new Set(Array.isArray(profile?.recentTopIds) ? profile.recentTopIds : []);
  const likedSet = new Set(Array.isArray(profile?.likedVideoIds) ? profile.likedVideoIds : []);
  const playlistSet = new Set(Array.isArray(profile?.playlistVideoIds) ? profile.playlistVideoIds : []);
  const topArtists = Array.isArray(profile?.topArtists) ? profile.topArtists : [];

  const seenVideoIds = new Set();
  const seenTitleChannels = new Set();
  const scored = [];

  candidates.forEach((item, originalIndex) => {
    if (!isValidTrack(item)) return;
    if (excludedSet.has(item.videoId)) return;
    if (excludeCovers && item.isCover === true) return;
    if (excludeCompilations && item.isCompilation === true) return;

    const titleChannelKey = buildTitleChannelKey(item);
    if (seenVideoIds.has(item.videoId) || seenTitleChannels.has(titleChannelKey)) return;
    seenVideoIds.add(item.videoId);
    seenTitleChannels.add(titleChannelKey);

    let score = 0;
    const matchesArtist = isPreferredArtist(item, topArtists);
    if (matchesArtist) {
      score += SCORE_WEIGHTS.preferredArtist;
    }

    let matchesLanguage = false;
    if (preferredLanguage && Object.hasOwn(LANGUAGE_PATTERNS, preferredLanguage)) {
      const combinedText = `${cleanString(item.title)} ${cleanString(item.channel)}`;
      const languages = detectLanguageEvidence(combinedText, item);
      if (languages.has(preferredLanguage)) {
        score += SCORE_WEIGHTS.preferredLanguage;
        matchesLanguage = true;
      }
    }

    if (!recentSet.has(item.videoId)) {
      score += SCORE_WEIGHTS.notRecentlyPlayed;
    }

    if (allowFreshness && isWithinFreshnessWindow(item.publishedAt, now, freshnessWindowDays)) {
      score += SCORE_WEIGHTS.recentRelease;
    }

    if (recentTopSet.has(item.videoId)) {
      score += SCORE_WEIGHTS.inRecentTop;
    }

    const isFamiliar =
      matchesArtist ||
      likedSet.has(item.videoId) ||
      playlistSet.has(item.videoId) ||
      matchesLanguage;

    scored.push({
      item,
      score,
      isFamiliar,
      originalIndex,
    });
  });

  scored.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    if (left.originalIndex !== right.originalIndex) return left.originalIndex - right.originalIndex;
    return left.item.videoId.localeCompare(right.item.videoId);
  });

  return scored.map(({ item, score, isFamiliar }) => ({
    ...item,
    recommendationScore: score,
    isFamiliar,
  }));
}

export function dedupeAndDiversify(items, options = {}) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const maxPerChannel =
    Number.isInteger(options.maxPerChannel) && options.maxPerChannel > 0
      ? options.maxPerChannel
      : 2;
  const limit =
    Number.isInteger(options.limit) && options.limit > 0
      ? options.limit
      : items.length;

  const seenVideoIds = new Set();
  const seenTitleChannels = new Set();
  const channelCounts = new Map();
  const primary = [];
  const overflow = [];

  for (const item of items) {
    if (!isValidTrack(item)) continue;
    const titleChannelKey = buildTitleChannelKey(item);
    if (seenVideoIds.has(item.videoId) || seenTitleChannels.has(titleChannelKey)) continue;
    seenVideoIds.add(item.videoId);
    seenTitleChannels.add(titleChannelKey);

    const channelKey = buildArtistKey(item) || `track:${item.videoId}`;
    const count = channelCounts.get(channelKey) || 0;
    if (count < maxPerChannel) {
      channelCounts.set(channelKey, count + 1);
      primary.push(item);
    } else {
      overflow.push(item);
    }
  }

  const combined = primary.length >= limit ? primary : [...primary, ...overflow];
  return combined.slice(0, limit);
}

export function buildRediscoverList(library, options = {}) {
  const rawLiked = library && typeof library === 'object' ? library.likedSongs : null;
  if (!rawLiked || typeof rawLiked !== 'object') return [];

  const excludeRecentCount =
    Number.isInteger(options.excludeRecentCount) && options.excludeRecentCount >= 0
      ? options.excludeRecentCount
      : DEFAULT_RECENT_EXCLUDE_COUNT;
  const limit =
    Number.isInteger(options.limit) && options.limit > 0
      ? options.limit
      : 12;

  const recentEntries = Array.isArray(library.recentlyPlayed) ? library.recentlyPlayed : [];
  const recentTopIds = new Set(
    recentEntries
      .slice(0, excludeRecentCount)
      .filter((item) => isValidVideoId(item?.videoId))
      .map((item) => item.videoId),
  );

  const entries = Array.isArray(rawLiked) ? rawLiked : Object.values(rawLiked);
  const candidates = [];
  const seenVideoIds = new Set();
  const seenTitleChannels = new Set();

  for (const item of entries) {
    if (!isValidTrack(item)) continue;
    if (recentTopIds.has(item.videoId)) continue;

    const titleChannelKey = buildTitleChannelKey(item);
    if (seenVideoIds.has(item.videoId) || seenTitleChannels.has(titleChannelKey)) continue;
    seenVideoIds.add(item.videoId);
    seenTitleChannels.add(titleChannelKey);

    const likedAtMs = Date.parse(item.likedAt || '');
    candidates.push({
      item,
      likedAtMs: Number.isFinite(likedAtMs) ? likedAtMs : 0,
    });
  }

  // Prioritize older liked songs the user has not played recently.
  candidates.sort((left, right) => {
    if (left.likedAtMs !== right.likedAtMs) return left.likedAtMs - right.likedAtMs;
    return left.item.videoId.localeCompare(right.item.videoId);
  });

  return candidates.slice(0, limit).map(({ item }) => ({ ...item }));
}

export function buildMadeForYouList(candidates, profile, options = {}) {
  if (!profile?.hasEnoughData || !Array.isArray(candidates) || candidates.length === 0) {
    return { items: [], isPersonalized: false };
  }

  const limit =
    Number.isInteger(options.limit) && options.limit > 0
      ? options.limit
      : 12;
  const maxPerChannel =
    Number.isInteger(options.maxPerChannel) && options.maxPerChannel > 0
      ? options.maxPerChannel
      : 2;
  const familiarRatio =
    typeof options.familiarRatio === 'number' && options.familiarRatio >= 0 && options.familiarRatio <= 1
      ? options.familiarRatio
      : 0.6;

  const ranked = scoreAndRankCandidates(candidates, profile, options);
  if (ranked.length === 0) {
    return { items: [], isPersonalized: false };
  }

  const familiarPool = ranked.filter((item) => item.isFamiliar);
  const discoveryPool = ranked.filter((item) => !item.isFamiliar);

  const targetFamiliar = Math.round(limit * familiarRatio);
  const targetDiscovery = Math.max(0, limit - targetFamiliar);

  const selectedFamiliar = dedupeAndDiversify(familiarPool, {
    maxPerChannel,
    limit: targetFamiliar,
  });
  const selectedFamiliarIds = new Set(selectedFamiliar.map((item) => item.videoId));

  const remainingDiscovery = discoveryPool.filter((item) => !selectedFamiliarIds.has(item.videoId));
  const selectedDiscovery = dedupeAndDiversify(remainingDiscovery, {
    maxPerChannel,
    limit: targetDiscovery,
  });

  const blended = dedupeAndDiversify(
    [...selectedFamiliar, ...selectedDiscovery, ...ranked],
    { maxPerChannel, limit },
  );

  return {
    items: blended,
    isPersonalized: blended.length > 0,
  };
}

export function buildTrendingForYou(trendingItems, profile, options = {}) {
  if (!profile?.hasEnoughData || !Array.isArray(trendingItems) || trendingItems.length === 0) {
    return {
      items: [],
      preferredLanguage: null,
      isPersonalized: false,
    };
  }

  const preferredLanguage = inferPreferredLanguage(profile);
  const limit =
    Number.isInteger(options.limit) && options.limit > 0
      ? options.limit
      : 10;
  const maxPerChannel =
    Number.isInteger(options.maxPerChannel) && options.maxPerChannel > 0
      ? options.maxPerChannel
      : 2;

  const ranked = scoreAndRankCandidates(trendingItems, profile, {
    ...options,
    preferredLanguage,
  });
  const items = dedupeAndDiversify(ranked, { maxPerChannel, limit });

  return {
    items,
    preferredLanguage,
    isPersonalized: items.length > 0,
  };
}

export function pickArtistRecommendationSeeds(library) {
  const safeLibrary = library && typeof library === 'object' ? library : {};
  const rawLiked = safeLibrary.likedSongs && typeof safeLibrary.likedSongs === 'object'
    ? (Array.isArray(safeLibrary.likedSongs) ? safeLibrary.likedSongs : Object.values(safeLibrary.likedSongs))
    : [];

  const validLiked = rawLiked
    .filter((item) => isValidTrack(item) && isValidChannelId(item.channelId))
    .map((item) => ({
      item,
      likedAtMs: Number.isFinite(Date.parse(item.likedAt || '')) ? Date.parse(item.likedAt) : 0,
    }))
    .sort((left, right) => {
      if (right.likedAtMs !== left.likedAtMs) return right.likedAtMs - left.likedAtMs;
      return left.item.videoId.localeCompare(right.item.videoId);
    });

  const likedSeed = validLiked.length > 0
    ? {
        channelId: validLiked[0].item.channelId,
        channelName: cleanString(validLiked[0].item.channel) || 'Artist',
        songTitle: cleanString(validLiked[0].item.title),
        videoId: validLiked[0].item.videoId,
      }
    : null;

  const recentCounts = new Map();
  const rawRecent = Array.isArray(safeLibrary.recentlyPlayed) ? safeLibrary.recentlyPlayed : [];
  for (const item of rawRecent) {
    if (!isValidTrack(item) || !isValidChannelId(item.channelId)) continue;
    if (likedSeed && item.channelId === likedSeed.channelId) continue;
    const existing = recentCounts.get(item.channelId);
    if (existing) {
      existing.count += 1;
    } else {
      recentCounts.set(item.channelId, {
        channelId: item.channelId,
        channelName: cleanString(item.channel) || 'Artist',
        count: 1,
      });
    }
  }

  const rankedRecent = [...recentCounts.values()].sort((left, right) => {
    if (right.count !== left.count) return right.count - left.count;
    return left.channelId.localeCompare(right.channelId);
  });

  return {
    likedSeed,
    recentSeed: rankedRecent[0] || null,
  };
}

export function filterArtistRecommendationTracks(tracks, library, options = {}) {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 10;
  const maxPerChannel = Number.isInteger(options.maxPerChannel) && options.maxPerChannel > 0
    ? options.maxPerChannel
    : 2;

  const safeLibrary = library && typeof library === 'object' ? library : {};
  const excludedIds = new Set();

  const rawLiked = safeLibrary.likedSongs && typeof safeLibrary.likedSongs === 'object'
    ? (Array.isArray(safeLibrary.likedSongs) ? safeLibrary.likedSongs : Object.values(safeLibrary.likedSongs))
    : [];
  for (const item of rawLiked) {
    if (isValidVideoId(item?.videoId)) excludedIds.add(item.videoId);
  }

  const rawRecent = Array.isArray(safeLibrary.recentlyPlayed) ? safeLibrary.recentlyPlayed : [];
  for (const item of rawRecent) {
    if (isValidVideoId(item?.videoId)) excludedIds.add(item.videoId);
  }

  if (options.excludeVideoIds) {
    for (const id of options.excludeVideoIds) {
      if (isValidVideoId(id)) excludedIds.add(id);
    }
  }

  const candidates = tracks.filter(
    (track) => isValidTrack(track) && !excludedIds.has(track.videoId),
  );

  return dedupeAndDiversify(candidates, { maxPerChannel, limit });
}
