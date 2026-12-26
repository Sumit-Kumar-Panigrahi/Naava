import { useEffect, useRef, useState } from 'react';
import { Menu, Trash2, X } from 'lucide-react';
import AccountModals from './components/AccountModals.jsx';
import { DiscoverCategories, FilterTabs } from './components/CategoryBrowser.jsx';
import Player from './components/Player.jsx';
import QueuePanel from './components/QueuePanel.jsx';
import ResultsGrid from './components/ResultsGrid.jsx';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import { useCatalog } from './hooks/useCatalog.js';
import { useMusicPlayer } from './hooks/useMusicPlayer.js';
import {
  CHART_CATEGORIES,
  DISCOVER_CATEGORIES,
  NEW_RELEASE_FILTERS,
  TRENDING_FILTERS,
  findById,
} from './lib/discovery.js';

function readStoredJson(key, fallback, validator) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return validator(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function sanitizeRecentSongs(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const songs = [];
  for (const song of value) {
    if (
      !song ||
      typeof song.videoId !== 'string' ||
      typeof song.title !== 'string' ||
      seen.has(song.videoId)
    ) {
      continue;
    }
    seen.add(song.videoId);
    songs.push(song);
    if (songs.length >= 50) break;
  }
  return songs;
}

function App() {
  const [activeCategory, setActiveCategory] = useState('Discover');
  const [discoverCategoryId, setDiscoverCategoryId] = useState('popular');
  const [trendingFilterId, setTrendingFilterId] = useState('all');
  const [chartFilterId, setChartFilterId] = useState('hindi');
  const [newReleaseFilterId, setNewReleaseFilterId] = useState('all');

  const [query, setQuery] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isMiniVisible, setIsMiniVisible] = useState(true);
  const [activeModal, setActiveModal] = useState(null);
  const [toast, setToast] = useState('');

  const [likedSongs, setLikedSongs] = useState(() =>
    readStoredJson(
      'rhythmflow_liked',
      {},
      (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value),
    ),
  );
  const [recentlyPlayed, setRecentlyPlayed] = useState(() =>
    sanitizeRecentSongs(readStoredJson('rhythmflow_recent', [], Array.isArray)),
  );
  const [searchHistory, setSearchHistory] = useState(() =>
    readStoredJson(
      'rhythmflow_search_history',
      [],
      (value) => Array.isArray(value) && value.every((item) => typeof item === 'string'),
    ),
  );

  const mainRef = useRef(null);
  const toastTimerRef = useRef(null);
  const lastSearchRef = useRef({ query: '', timestamp: 0 });

  const player = useMusicPlayer();
  const currentPlaybackSong = player.currentSong;

  const discoverCategory = findById(DISCOVER_CATEGORIES, discoverCategoryId);
  const trendingFilter = findById(TRENDING_FILTERS, trendingFilterId);
  const chartCategory = findById(CHART_CATEGORIES, chartFilterId);
  const newReleaseFilter = findById(NEW_RELEASE_FILTERS, newReleaseFilterId);

  let activeRequest = null;
  if (activeCategory === 'Discover') {
    activeRequest = {
      cacheKey: `discover:${discoverCategory.id}`,
      query: discoverCategory.query,
      order: discoverCategory.order,
      recency: discoverCategory.recency,
      viewType: 'discover',
    };
  } else if (activeCategory === 'Trending') {
    activeRequest = {
      cacheKey: `trending:${trendingFilter.id}`,
      query: trendingFilter.query,
      order: trendingFilter.order,
      recency: trendingFilter.recency,
      viewType: 'trending',
    };
  } else if (activeCategory === 'Charts') {
    activeRequest = {
      cacheKey: `charts:${chartCategory.id}`,
      query: chartCategory.query,
      order: chartCategory.order,
      recency: chartCategory.recency,
      viewType: 'charts',
    };
  } else if (activeCategory === 'New Releases') {
    activeRequest = {
      cacheKey: `new-releases:${newReleaseFilter.id}`,
      query: newReleaseFilter.query,
      order: newReleaseFilter.order,
      recency: newReleaseFilter.recency,
      viewType: 'new-releases',
    };
  } else if (activeCategory === 'Search Results' && submittedSearch) {
    activeRequest = {
      cacheKey: `search:${submittedSearch.toLowerCase()}`,
      query: submittedSearch,
      order: 'relevance',
      recency: 'any',
      viewType: 'search',
    };
  }

  const catalog = useCatalog({
    cacheKey: activeRequest?.cacheKey ?? '',
    query: activeRequest?.query ?? '',
    order: activeRequest?.order ?? 'relevance',
    recency: activeRequest?.recency ?? 'any',
    viewType: activeRequest?.viewType ?? '',
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('rhythmflow_liked', JSON.stringify(likedSongs));
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [likedSongs]);

  useEffect(() => {
    try {
      window.localStorage.setItem('rhythmflow_recent', JSON.stringify(recentlyPlayed));
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [recentlyPlayed]);

  useEffect(() => {
    if (!currentPlaybackSong?.videoId) return undefined;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setRecentlyPlayed((previous) => {
        if (previous[0]?.videoId === currentPlaybackSong.videoId) return previous;
        return [
          currentPlaybackSong,
          ...previous.filter((song) => song.videoId !== currentPlaybackSong.videoId),
        ].slice(0, 50);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [currentPlaybackSong]);

  useEffect(() => {
    try {
      window.localStorage.setItem('rhythmflow_search_history', JSON.stringify(searchHistory));
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [searchHistory]);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const showToast = (message) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast('');
      toastTimerRef.current = null;
    }, 2400);
  };

  const scrollMainToTop = () => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (category) => {
    setActiveCategory(category);
    setIsSidebarOpen(false);
    scrollMainToTop();
  };

  const handleDiscoverSelect = (categoryId) => {
    setDiscoverCategoryId(categoryId);
    scrollMainToTop();
  };

  const handleTrendingSelect = (filterId) => {
    setTrendingFilterId(filterId);
    scrollMainToTop();
  };

  const handleChartSelect = (filterId) => {
    setChartFilterId(filterId);
    scrollMainToTop();
  };

  const handleNewReleaseSelect = (filterId) => {
    setNewReleaseFilterId(filterId);
    scrollMainToTop();
  };

  const handleSubmitSearch = (rawSearch) => {
    const trimmed = typeof rawSearch === 'string' ? rawSearch.trim() : '';
    if (!trimmed) return;

    const now = Date.now();
    const normalized = trimmed.toLowerCase();
    const lastSearch = lastSearchRef.current;
    if (lastSearch.query === normalized && now - lastSearch.timestamp < 600) {
      return;
    }
    lastSearchRef.current = { query: normalized, timestamp: now };

    setQuery(trimmed);
    setSearchHistory((previous) => [
      trimmed,
      ...previous.filter((item) => item.toLowerCase() !== normalized),
    ].slice(0, 10));
    setIsSidebarOpen(false);

    if (activeCategory === 'Search Results' && submittedSearch.toLowerCase() === normalized) {
      catalog.retry();
    } else {
      setSubmittedSearch(trimmed);
      setActiveCategory('Search Results');
    }
    scrollMainToTop();
  };

  const handleRemoveHistory = (itemToRemove) => {
    setSearchHistory((previous) => previous.filter((item) => item !== itemToRemove));
  };

  const handlePlaySong = (song, playlist) => {
    if (!song?.videoId) return;
    setIsMiniVisible(true);
    if (player.currentSong?.videoId === song.videoId) {
      player.togglePlay();
      return;
    }
    player.playFromPlaylist(song, playlist);
  };

  const handlePlayQueueIndex = (queueIndex) => {
    const song = player.queue[queueIndex];
    if (!song) return;
    player.playAtIndex(queueIndex);
    setIsMiniVisible(true);
  };

  const handleAddToQueue = (song) => {
    const result = player.addToQueue(song);
    if (result === 'added') {
      showToast('Added to queue');
    } else if (result === 'started') {
      setIsMiniVisible(true);
      showToast('Playing now');
    } else if (result === 'duplicate') {
      showToast('Already in queue');
    }
  };

  const handlePlayNext = (song) => {
    const result = player.playNextInQueue(song);
    if (result === 'queued-next') {
      showToast('Will play next');
    } else if (result === 'started') {
      setIsMiniVisible(true);
      showToast('Playing now');
    } else if (result === 'duplicate') {
      showToast('Already in queue');
    }
  };

  const handleToggleLike = (song) => {
    if (!song?.videoId) return;
    setLikedSongs((previous) => {
      const next = { ...previous };
      if (next[song.videoId]) {
        delete next[song.videoId];
      } else {
        next[song.videoId] = song;
      }
      return next;
    });
  };

  const handleRemoveQueueItem = (queueIndex) => {
    const removingLastTrack = player.queue.length === 1;
    player.removeFromQueue(queueIndex);
    if (removingLastTrack) {
      setIsFullscreen(false);
      setIsQueueOpen(false);
      setIsMiniVisible(false);
    }
  };

  const handleClearQueue = () => {
    player.clearQueue();
    setIsFullscreen(false);
    setIsQueueOpen(false);
    setIsMiniVisible(false);
  };

  const handleDismissMini = () => {
    player.pause();
    setIsMiniVisible(false);
  };

  const handleClearRecentlyPlayed = () => {
    if (recentlyPlayed.length === 0) return;
    setRecentlyPlayed([]);
    showToast('Recently played cleared');
  };

  const likedSongList = Object.values(likedSongs).filter(
    (song) => song && typeof song.videoId === 'string',
  );
  const isLikedView = activeCategory === 'Liked Songs';
  const isRecentlyPlayedView = activeCategory === 'Recently Played';
  const isLocalView = isLikedView || isRecentlyPlayedView;
  const displayedSongs = isLikedView
    ? likedSongList
    : isRecentlyPlayedView
      ? recentlyPlayed
      : catalog.items;

  let pageTitle = 'Explore Music';
  let pageSubtitle = 'Find your rhythm with curated global hits and deep cuts.';
  if (activeCategory === 'Trending') {
    pageTitle = 'Trending Music';
    pageSubtitle = 'Popular picks surfaced by YouTube view-count search signals for recent releases.';
  } else if (activeCategory === 'New Releases') {
    pageTitle = 'New Releases';
    pageSubtitle = 'Recently published music videos, ordered by publication date.';
  } else if (activeCategory === 'Charts') {
    pageTitle = 'Curated Charts';
    pageSubtitle = 'Curated discovery lists based on YouTube search signals — not official chart rankings.';
  } else if (activeCategory === 'Liked Songs') {
    pageTitle = 'Liked Library';
    pageSubtitle = `You have ${likedSongList.length} ${likedSongList.length === 1 ? 'track' : 'tracks'} in your library.`;
  } else if (activeCategory === 'Recently Played') {
    pageTitle = 'Recently Played';
    pageSubtitle = `Your listening history on this device, newest first. ${recentlyPlayed.length} ${recentlyPlayed.length === 1 ? 'track' : 'tracks'} saved.`;
  } else if (activeCategory === 'Search Results') {
    pageTitle = 'Search Results';
    pageSubtitle = submittedSearch
      ? `Results for “${submittedSearch}” from YouTube music search.`
      : 'Search for songs, artists, or music keywords.';
  }

  let controls = null;
  if (activeCategory === 'Discover') {
    controls = (
      <>
        <DiscoverCategories activeId={discoverCategory.id} onSelect={handleDiscoverSelect} />
        <p className="mb-8 flex items-center gap-2 text-xs font-medium text-zinc-500">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-fuchsia-500" aria-hidden="true" />
          <span>
            <span className="font-bold text-zinc-300">{discoverCategory.label}:</span>{' '}
            {discoverCategory.description}
          </span>
        </p>
      </>
    );
  } else if (activeCategory === 'Trending') {
    controls = (
      <>
        <FilterTabs
          items={TRENDING_FILTERS}
          activeId={trendingFilter.id}
          onChange={handleTrendingSelect}
          label="Trending language filters"
        />
        <p className="mb-8 -mt-4 text-xs font-medium text-zinc-500">
          Discovery list based on YouTube search ordering, not a live national chart or real-time ranking.
        </p>
      </>
    );
  } else if (activeCategory === 'Charts') {
    controls = (
      <>
        <FilterTabs
          items={CHART_CATEGORIES}
          activeId={chartCategory.id}
          onChange={handleChartSelect}
          label="Chart discovery categories"
        />
        <p className="mb-8 -mt-4 text-xs font-medium text-zinc-500">
          Curated discovery lists, not verified or official chart rankings.
        </p>
      </>
    );
  } else if (activeCategory === 'New Releases') {
    controls = (
      <>
        <FilterTabs
          items={NEW_RELEASE_FILTERS}
          activeId={newReleaseFilter.id}
          onChange={handleNewReleaseSelect}
          label="New release language filters"
        />
        <p className="mb-8 -mt-4 text-xs font-medium text-zinc-500">
          Ordered by publication date through YouTube search. Items without a valid date or older than 45 days are hidden.
        </p>
      </>
    );
  } else if (activeCategory === 'Recently Played') {
    if (recentlyPlayed.length > 0) {
      controls = (
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-bold text-zinc-400">
            Newest first · Stored on this device
          </span>
          <button
            type="button"
            onClick={handleClearRecentlyPlayed}
            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-bold text-zinc-400 transition-colors hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
          >
            <Trash2 size={14} aria-hidden="true" />
            Clear history
          </button>
        </div>
      );
    }
  } else if (activeCategory === 'Search Results') {
    controls = (
      <div className="mb-8 flex flex-wrap items-center gap-3">
        {submittedSearch && (
          <span className="rounded-full border border-fuchsia-500/20 bg-fuchsia-500/10 px-3 py-1.5 text-xs font-bold text-fuchsia-300">
            Search: “{submittedSearch}”
          </span>
        )}
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setActiveCategory('Discover');
            scrollMainToTop();
          }}
          className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-bold text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          Back to Discover
        </button>
      </div>
    );
  }

  let emptyTitle = 'No music found';
  let emptyMessage = 'Try another category or check back shortly.';
  let emptyHint = '';
  if (activeCategory === 'Liked Songs') {
    emptyTitle = 'Your library is waiting.';
    emptyMessage = 'Like songs to see them here.';
  } else if (activeCategory === 'Recently Played') {
    emptyTitle = 'Nothing played yet';
    emptyMessage = 'Songs you play will appear here, newest first.';
    emptyHint = 'Start with Discover or search for a track, then it will show up in your local history.';
  } else if (activeCategory === 'Search Results') {
    emptyTitle = 'No results found';
    emptyMessage = `We couldn't find music for “${submittedSearch}”.`;
    emptyHint = 'Try a song title, artist name, or a broader music keyword.';
  } else if (activeCategory === 'New Releases') {
    emptyTitle = 'No recent releases found';
    emptyMessage = 'Nothing published in the recent window matched this filter.';
    emptyHint = 'Try another language filter or check again later.';
  }

  return (
    <div className="relative flex min-h-screen overflow-x-hidden bg-[#050505] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute left-[-10%] top-[-10%] h-[50%] w-[50%] rounded-full bg-fuchsia-600/5 blur-[150px]" />
        <div className="absolute bottom-[-10%] right-[-10%] h-[60%] w-[60%] rounded-full bg-violet-600/5 blur-[180px]" />
      </div>

      <button
        type="button"
        onClick={() => setIsSidebarOpen((open) => !open)}
        aria-label={isSidebarOpen ? 'Close navigation' : 'Open navigation'}
        aria-expanded={isSidebarOpen}
        className="fixed left-4 top-4 z-[70] rounded-full border border-white/10 bg-white/10 p-3 backdrop-blur-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 lg:hidden"
      >
        {isSidebarOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
      </button>

      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-[55] bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar
        activeCategory={activeCategory}
        onNavigate={handleNavigate}
        isOpen={isSidebarOpen}
        likedCount={likedSongList.length}
        recentCount={recentlyPlayed.length}
        onOpenModal={(modal) => {
          setIsSidebarOpen(false);
          setActiveModal(modal);
        }}
      />

      <main
        ref={mainRef}
        className="relative z-10 flex h-screen min-w-0 flex-1 flex-col overflow-y-auto scroll-smooth"
      >
        <TopBar
          query={query}
          onQueryChange={setQuery}
          onSubmit={handleSubmitSearch}
          searchHistory={searchHistory}
          onRemoveHistory={handleRemoveHistory}
          onOpenModal={setActiveModal}
        />

        <div className="px-6 pb-40 pt-8 lg:px-12">
          <div className="mb-8 animate-fade-in pr-4">
            <h1 className="mb-4 text-4xl font-black tracking-tighter text-white md:text-6xl">
              {pageTitle}
            </h1>
            <p className="max-w-2xl font-medium text-zinc-500">{pageSubtitle}</p>
          </div>

          {controls}

          <ResultsGrid
            songs={displayedSongs}
            isLoading={!isLocalView && catalog.isLoading}
            error={isLocalView ? '' : catalog.error}
            onRetry={isLocalView ? undefined : catalog.retry}
            currentSongId={player.currentSong?.videoId}
            isPlaying={player.isPlaying}
            likedSongs={likedSongs}
            onPlaySong={handlePlaySong}
            onToggleLike={handleToggleLike}
            onAddToQueue={handleAddToQueue}
            onPlayNext={handlePlayNext}
            showDates={activeCategory === 'New Releases'}
            emptyTitle={emptyTitle}
            emptyMessage={emptyMessage}
            emptyHint={emptyHint}
          />
        </div>
      </main>

      <Player
        player={player}
        isExpanded={isFullscreen}
        onCloseExpanded={() => setIsFullscreen(false)}
        onOpenExpanded={() => {
          setIsFullscreen(true);
          setIsQueueOpen(false);
        }}
        onOpenQueue={() => setIsQueueOpen(true)}
        isMiniVisible={isMiniVisible}
        onDismissMini={handleDismissMini}
        likedSongs={likedSongs}
        onToggleLike={handleToggleLike}
      />

      <QueuePanel
        open={isQueueOpen}
        onClose={() => setIsQueueOpen(false)}
        queue={player.queue}
        currentIndex={player.currentIndex}
        currentSong={player.currentSong}
        upcoming={player.upcoming}
        isPlaying={player.isPlaying}
        onPlayIndex={handlePlayQueueIndex}
        onRemove={handleRemoveQueueItem}
        onClear={handleClearQueue}
      />

      <AccountModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        onSwitchModal={setActiveModal}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-28 left-1/2 z-[150] -translate-x-1/2 rounded-full border border-white/10 bg-[#141414]/95 px-4 py-2 text-xs font-bold text-white shadow-2xl backdrop-blur-md animate-fade-in sm:bottom-32"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
