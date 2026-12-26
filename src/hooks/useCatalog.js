import { useEffect, useRef, useState } from 'react';
import { fetchCatalog } from '../lib/catalog.js';
import { NEW_RELEASE_MAX_AGE_DAYS } from '../lib/discovery.js';
import { isDateWithinDays } from '../lib/format.js';

const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;
const CLIENT_CACHE_MAX_ENTRIES = 40;

function prepareItems(items, viewType) {
  if (viewType !== 'new-releases') return items;

  const referenceTime = Date.now();
  return items
    .filter((item) => isDateWithinDays(item.publishedAt, NEW_RELEASE_MAX_AGE_DAYS, referenceTime))
    .sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt));
}

export function useCatalog({ cacheKey, query, order, recency, viewType }) {
  const cacheRef = useRef(new Map());
  const forceRefreshRef = useRef(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [state, setState] = useState({
    key: '',
    items: [],
    query: '',
    totalResults: null,
    loading: false,
    error: '',
  });

  useEffect(() => {
    if (!cacheKey) return undefined;

    const controller = new AbortController();
    let cancelled = false;
    const forceRefresh = forceRefreshRef.current;
    forceRefreshRef.current = false;

    async function load() {
      // Defer state updates to a microtask so cached results and loading states
      // are applied outside the synchronous effect body.
      await Promise.resolve();
      if (cancelled) return;

      const now = Date.now();
      const cached = cacheRef.current.get(cacheKey);
      if (!forceRefresh && cached && cached.expiresAt > now) {
        setState({
          key: cacheKey,
          items: cached.items,
          query: cached.query,
          totalResults: cached.totalResults,
          loading: false,
          error: '',
        });
        return;
      }

      setState({
        key: cacheKey,
        items: [],
        query,
        totalResults: null,
        loading: true,
        error: '',
      });

      try {
        const result = await fetchCatalog({ query, order, recency }, { signal: controller.signal });
        if (cancelled) return;

        const items = prepareItems(result.items, viewType);
        const cacheEntry = {
          items,
          query: result.query,
          totalResults: result.totalResults,
          expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
        };
        cacheRef.current.set(cacheKey, cacheEntry);
        if (cacheRef.current.size > CLIENT_CACHE_MAX_ENTRIES) {
          const oldestKey = cacheRef.current.keys().next().value;
          cacheRef.current.delete(oldestKey);
        }

        setState({
          key: cacheKey,
          items,
          query: result.query,
          totalResults: result.totalResults,
          loading: false,
          error: '',
        });
      } catch (error) {
        if (cancelled || error?.name === 'AbortError') return;
        setState({
          key: cacheKey,
          items: [],
          query,
          totalResults: null,
          loading: false,
          error: error?.message || 'Unable to load music right now. Please try again.',
        });
      }
    }

    load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [cacheKey, query, order, recency, viewType, refreshToken]);

  const isCurrent = Boolean(cacheKey) && state.key === cacheKey;

  return {
    items: isCurrent ? state.items : [],
    query: isCurrent ? state.query : query,
    totalResults: isCurrent ? state.totalResults : null,
    isLoading: Boolean(cacheKey) && (!isCurrent || state.loading),
    error: isCurrent ? state.error : '',
    retry: () => {
      forceRefreshRef.current = true;
      setRefreshToken((token) => token + 1);
    },
  };
}
