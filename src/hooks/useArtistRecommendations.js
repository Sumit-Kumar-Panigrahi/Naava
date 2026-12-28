import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchArtist } from '../lib/artist.js';
import {
  filterArtistRecommendationTracks,
  pickArtistRecommendationSeeds,
} from '../lib/recommendations.js';

const ARTIST_REC_CACHE_TTL_MS = 10 * 60 * 1000;
const ARTIST_REC_CACHE_MAX_ENTRIES = 30;
const artistUploadsCache = new Map();

function readCachedTracks(channelId, now) {
  const entry = artistUploadsCache.get(channelId);
  if (!entry || entry.expiresAt <= now) {
    if (entry) artistUploadsCache.delete(channelId);
    return null;
  }
  artistUploadsCache.delete(channelId);
  artistUploadsCache.set(channelId, entry);
  return entry.tracks;
}

function writeCachedTracks(channelId, tracks) {
  artistUploadsCache.set(channelId, {
    tracks,
    expiresAt: Date.now() + ARTIST_REC_CACHE_TTL_MS,
  });
  if (artistUploadsCache.size > ARTIST_REC_CACHE_MAX_ENTRIES) {
    const oldestKey = artistUploadsCache.keys().next().value;
    artistUploadsCache.delete(oldestKey);
  }
}

export function useArtistRecommendations({
  enabled = false,
  activeUserId = '',
  library = null,
}) {
  const seeds = useMemo(() => {
    if (!enabled || !activeUserId) {
      return { likedSeed: null, recentSeed: null };
    }
    return pickArtistRecommendationSeeds(library);
  }, [enabled, activeUserId, library]);

  const likedChannelId = seeds.likedSeed?.channelId || '';
  const recentChannelId = seeds.recentSeed?.channelId || '';
  const requestKey = enabled && activeUserId && (likedChannelId || recentChannelId)
    ? `${activeUserId}|${likedChannelId}|${recentChannelId}`
    : '';

  const epochRef = useRef(0);
  const [state, setState] = useState({
    key: '',
    likedTracks: [],
    recentTracks: [],
  });

  useEffect(() => {
    if (!requestKey) return undefined;

    epochRef.current += 1;
    const currentEpoch = epochRef.current;
    const controller = new AbortController();
    let cancelled = false;

    async function loadChannelTracks(channelId) {
      if (!channelId) return [];
      const cached = readCachedTracks(channelId, Date.now());
      if (cached) return cached;
      try {
        const result = await fetchArtist({ channelId }, { signal: controller.signal });
        const tracks = Array.isArray(result?.tracks) ? result.tracks : [];
        writeCachedTracks(channelId, tracks);
        return tracks;
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        // Quota, rate limit, or transient errors degrade gracefully without retry loops.
        return [];
      }
    }

    async function load() {
      await Promise.resolve();
      if (cancelled || currentEpoch !== epochRef.current) return;

      try {
        const [likedResult, recentResult] = await Promise.all([
          loadChannelTracks(likedChannelId),
          loadChannelTracks(recentChannelId),
        ]);
        if (cancelled || currentEpoch !== epochRef.current) return;

        setState({
          key: requestKey,
          likedTracks: likedResult,
          recentTracks: recentResult,
        });
      } catch (error) {
        if (cancelled || error?.name === 'AbortError' || currentEpoch !== epochRef.current) return;
        setState({
          key: requestKey,
          likedTracks: [],
          recentTracks: [],
        });
      }
    }

    load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [requestKey, likedChannelId, recentChannelId]);

  const isCurrent = Boolean(requestKey) && state.key === requestKey;

  const becauseYouLikedSongs = useMemo(() => {
    if (!isCurrent || !seeds.likedSeed) return [];
    return filterArtistRecommendationTracks(state.likedTracks, library, {
      limit: 10,
      maxPerChannel: 2,
    });
  }, [isCurrent, seeds.likedSeed, state.likedTracks, library]);

  const basedOnRecentSongs = useMemo(() => {
    if (!isCurrent || !seeds.recentSeed) return [];
    const likedRecIds = becauseYouLikedSongs.map((item) => item.videoId);
    return filterArtistRecommendationTracks(state.recentTracks, library, {
      limit: 10,
      maxPerChannel: 2,
      excludeVideoIds: likedRecIds,
    });
  }, [isCurrent, seeds.recentSeed, state.recentTracks, library, becauseYouLikedSongs]);

  return {
    likedSeed: enabled && activeUserId ? seeds.likedSeed : null,
    recentSeed: enabled && activeUserId ? seeds.recentSeed : null,
    becauseYouLikedSongs,
    basedOnRecentSongs,
  };
}
