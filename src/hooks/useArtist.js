import { useEffect, useRef, useState } from 'react';
import { fetchArtist } from '../lib/artist.js';
import { isValidChannelId } from '../lib/format.js';

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const CLIENT_CACHE_MAX_ENTRIES = 30;
const artistCache = new Map();

export function useArtist({ channelId = '', name = '', enabled = true }) {
  const forceRefreshRef = useRef(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const safeChannelId = isValidChannelId(channelId) ? channelId : '';
  const safeName = typeof name === 'string' ? name.trim().slice(0, 100) : '';
  const requestKey = enabled && (safeChannelId || safeName)
    ? safeChannelId
      ? `id:${safeChannelId}`
      : `name:${safeName.toLowerCase()}`
    : '';
  const [state, setState] = useState({
    key: '',
    data: null,
    loading: false,
    error: '',
  });

  useEffect(() => {
    if (!requestKey) return undefined;

    const controller = new AbortController();
    let cancelled = false;
    const forceRefresh = forceRefreshRef.current;
    forceRefreshRef.current = false;

    async function load() {
      await Promise.resolve();
      if (cancelled) return;

      const now = Date.now();
      const cached = artistCache.get(requestKey);
      if (!forceRefresh && cached && cached.expiresAt > now) {
        artistCache.delete(requestKey);
        artistCache.set(requestKey, cached);
        setState({
          key: requestKey,
          data: cached.data,
          loading: false,
          error: '',
        });
        return;
      }

      setState({
        key: requestKey,
        data: null,
        loading: true,
        error: '',
      });

      try {
        const result = await fetchArtist(
          { channelId: safeChannelId, name: safeChannelId ? '' : safeName },
          { signal: controller.signal },
        );
        if (cancelled) return;

        artistCache.set(requestKey, {
          data: result,
          expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
        });
        if (artistCache.size > CLIENT_CACHE_MAX_ENTRIES) {
          const oldestKey = artistCache.keys().next().value;
          artistCache.delete(oldestKey);
        }

        setState({
          key: requestKey,
          data: result,
          loading: false,
          error: '',
        });
      } catch (error) {
        if (cancelled || error?.name === 'AbortError') return;
        setState({
          key: requestKey,
          data: null,
          loading: false,
          error: error?.message || 'Unable to load this artist right now. Please try again.',
        });
      }
    }

    load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [requestKey, safeChannelId, safeName, refreshToken]);

  const isCurrent = Boolean(requestKey) && state.key === requestKey;

  return {
    data: isCurrent ? state.data : null,
    isLoading: Boolean(requestKey) && (!isCurrent || state.loading),
    error: isCurrent ? state.error : '',
    retry: () => {
      forceRefreshRef.current = true;
      setRefreshToken((token) => token + 1);
    },
  };
}
