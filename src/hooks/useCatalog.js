import { useEffect, useRef, useState } from 'react';
import { fetchCatalog } from '../lib/catalog.js';
import { filterItemsByCategory } from '../lib/categoryFilters.js';
import { NEW_RELEASE_MAX_AGE_DAYS } from '../lib/discovery.js';
import { isDateWithinDays } from '../lib/format.js';

const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;
const CLIENT_CACHE_MAX_ENTRIES = 60;
const sharedCatalogCache = new Map();

function prepareItems(items, viewType, categoryId) {
  if (viewType === 'discover' && categoryId) {
    return filterItemsByCategory(items, categoryId);
  }
  if (viewType !== 'new-releases') return items;

  const referenceTime = Date.now();
  return items
    .filter((item) => isDateWithinDays(item.publishedAt, NEW_RELEASE_MAX_AGE_DAYS, referenceTime))
    .sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt));
}

function collectCachedPools(cacheMap, now) {
  const allItems = [];
  const trendingItems = [];
  for (const [key, entry] of cacheMap.entries()) {
    if (!entry || entry.expiresAt <= now || !Array.isArray(entry.items)) continue;
    allItems.push(...entry.items);
    if (key.startsWith('trending:') || key === 'discover:trending') {
      trendingItems.push(...entry.items);
    }
  }
  return { allItems, trendingItems };
}

export function useCatalog({ cacheKey, query, queries = null, order, recency, viewType, categoryId = '' }) {
  const cacheRef = useRef(sharedCatalogCache);
  const forceRefreshRef = useRef(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [cachedPools, setCachedPools] = useState({ allItems: [], trendingItems: [] });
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
        let rawItems;
        let resolvedQuery = query;
        let totalResults = null;

        if (viewType === 'discover' && Array.isArray(queries) && queries.length > 1) {
          const settled = await Promise.allSettled(
            queries.map((targetQuery) =>
              fetchCatalog({ query: targetQuery, order, recency }, { signal: controller.signal }),
            ),
          );
          if (cancelled) return;

          const fulfilled = settled.filter((entry) => entry.status === 'fulfilled');
          if (fulfilled.length === 0) {
            const firstError = settled[0]?.status === 'rejected' ? settled[0].reason : null;
            throw firstError || new Error('Unable to load music right now. Please try again.');
          }
          rawItems = fulfilled.flatMap((entry) => entry.value.items);
          totalResults = rawItems.length;
        } else {
          const result = await fetchCatalog({ query, order, recency }, { signal: controller.signal });
          if (cancelled) return;
          rawItems = result.items;
          resolvedQuery = result.query;
          totalResults = result.totalResults;
        }

        const items = prepareItems(rawItems, viewType, categoryId);
        const cacheEntry = {
          items,
          query: resolvedQuery,
          totalResults,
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
          query: resolvedQuery,
          totalResults,
          loading: false,
          error: '',
        });
        setCachedPools(collectCachedPools(cacheRef.current, Date.now()));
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
  }, [cacheKey, query, queries, order, recency, viewType, categoryId, refreshToken]);

  const isCurrent = Boolean(cacheKey) && state.key === cacheKey;

  return {
    items: isCurrent ? state.items : [],
    cachedPool: cachedPools.allItems,
    cachedTrendingPool: cachedPools.trendingItems,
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
