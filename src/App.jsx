import { useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Play, Shuffle, Trash2, X } from 'lucide-react';
import AccountModals from './components/AccountModals.jsx';
import AddToPlaylistModal from './components/AddToPlaylistModal.jsx';
import ArtistPage from './components/ArtistPage.jsx';
import CinematicIntro from './components/CinematicIntro.jsx';
import CollectionPage from './components/CollectionPage.jsx';
import { DiscoverCategories, FilterTabs } from './components/CategoryBrowser.jsx';
import DiscoverHero from './components/DiscoverHero.jsx';
import Footer from './components/Footer.jsx';
import GuestLimitModal from './components/GuestLimitModal.jsx';
import Player from './components/Player.jsx';
import PlaylistDetail from './components/PlaylistDetail.jsx';
import PlaylistFormModal from './components/PlaylistFormModal.jsx';
import PlaylistsView from './components/PlaylistsView.jsx';
import QueuePanel from './components/QueuePanel.jsx';
import RecommendationShelf from './components/RecommendationShelf.jsx';
import ResultsGrid from './components/ResultsGrid.jsx';
import { SearchChannelsPanel, SearchCollectionsPanel } from './components/SearchInsights.jsx';
import Sidebar from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import { useCatalog } from './hooks/useCatalog.js';
import { useArtistRecommendations } from './hooks/useArtistRecommendations.js';
import { useCloudAccount } from './hooks/useCloudAccount.js';
import { useLibrary } from './hooks/useLibrary.js';
import { useMusicPlayer } from './hooks/useMusicPlayer.js';
import { decodeHtmlEntities, isValidChannelId } from './lib/format.js';
import {
  canGuestPlaySong,
  fetchServerGuestPlays,
  mergeGuestVideoIds,
  readStoredGuestPlays,
  recordGuestPlayLocal,
  reportServerGuestPlay,
  writeStoredGuestPlays,
} from './lib/guestAccess.js';
import {
  CHART_CATEGORIES,
  DISCOVER_CATEGORIES,
  NEW_RELEASE_FILTERS,
  TRENDING_FILTERS,
  findById,
} from './lib/discovery.js';
import { buildRelatedSearches, deriveSearchChannels } from './lib/searchExperience.js';
import {
  buildMadeForYouList,
  buildRediscoverList,
  buildTrendingForYou,
  createEmptyTasteProfile,
  extractTasteProfile,
} from './lib/recommendations.js';

const PRIVATE_VIEWS = new Set(['Liked Songs', 'Recently Played', 'Playlists']);
const nowMs = () => Date.now();

function searchHistoryStorageKey(userId) {
  return userId ? `naava_search_history_user_${userId}` : '';
}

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
  const [detailStack, setDetailStack] = useState([]);
  const [playlistForm, setPlaylistForm] = useState(null);
  const [addToPlaylistSong, setAddToPlaylistSong] = useState(null);
  const [searchTab, setSearchTab] = useState('tracks');
  const [guestPlays, setGuestPlays] = useState(readStoredGuestPlays);
  const [showGuestLimitModal, setShowGuestLimitModal] = useState(false);
  const [activeUserId, setActiveUserId] = useState('');

  const library = useLibrary({ activeUserId });
  const {
    likedSongs,
    likedSongList,
    recentlyPlayed,
    playlists,
    recordRecent,
    resetLibrary,
    loadAccountLibrary,
  } = library;
  const [searchHistory, setSearchHistory] = useState([]);

  const handleAccountActivated = (user) => {
    const nextUserId = user?.id ? String(user.id) : '';
    if (!nextUserId) return;
    setActiveUserId(nextUserId);
    loadAccountLibrary(nextUserId);
    const key = searchHistoryStorageKey(nextUserId);
    setSearchHistory(
      readStoredJson(
        key,
        [],
        (value) => Array.isArray(value) && value.every((item) => typeof item === 'string'),
      ),
    );
    setShowGuestLimitModal(false);
  };

  const handleAccountCleared = () => {
    setActiveUserId('');
    resetLibrary();
    setSearchHistory([]);
    setDetailStack([]);
    setPlaylistForm(null);
    setAddToPlaylistSong(null);
    setActiveCategory((previous) => (PRIVATE_VIEWS.has(previous) ? 'Discover' : previous));
  };

  const cloud = useCloudAccount({
    library: library.library,
    replaceLibrary: library.replaceLibrary,
    onAccountActivated: handleAccountActivated,
    onAccountCleared: handleAccountCleared,
    onRecovery: () => setActiveModal('forgot'),
    onOAuthError: () => setActiveModal('login'),
  });
  const isAuthenticated = Boolean(cloud.configured && cloud.user);

  const mainRef = useRef(null);
  const toastTimerRef = useRef(null);
  const lastSearchRef = useRef({ query: '', timestamp: 0 });
  const guestPlaysRef = useRef(guestPlays);
  const isAuthenticatedRef = useRef(Boolean(cloud.user));

  useEffect(() => {
    guestPlaysRef.current = guestPlays;
  }, [guestPlays]);

  useEffect(() => {
    isAuthenticatedRef.current = Boolean(cloud.user);
  }, [cloud.user]);

  useEffect(() => {
    if (cloud.user) return undefined;
    const controller = new AbortController();
    fetchServerGuestPlays({ signal: controller.signal }).then((result) => {
      if (!result || result.authenticated) return;
      const merged = mergeGuestVideoIds(guestPlaysRef.current, result.videoIds);
      if (merged.length !== guestPlaysRef.current.length || merged.some((id, i) => id !== guestPlaysRef.current[i])) {
        guestPlaysRef.current = merged;
        writeStoredGuestPlays(merged);
        setGuestPlays(merged);
      }
    });
    return () => controller.abort();
  }, [cloud.user]);

  const checkGuestCanPlay = (song) => {
    if (isAuthenticatedRef.current) return true;
    if (!song?.videoId) return true;
    if (canGuestPlaySong(guestPlaysRef.current, song.videoId)) return true;
    setShowGuestLimitModal(true);
    return false;
  };

  const handlePlaybackStarted = (song) => {
    if (isAuthenticatedRef.current || !song?.videoId) return;
    const result = recordGuestPlayLocal(guestPlaysRef.current, song.videoId);
    if (result.added) {
      guestPlaysRef.current = result.videoIds;
      setGuestPlays(result.videoIds);
      reportServerGuestPlay(song.videoId).then((serverResult) => {
        if (!serverResult || serverResult.authenticated) return;
        const merged = mergeGuestVideoIds(guestPlaysRef.current, serverResult.videoIds);
        if (merged.length !== guestPlaysRef.current.length || merged.some((id, i) => id !== guestPlaysRef.current[i])) {
          guestPlaysRef.current = merged;
          writeStoredGuestPlays(merged);
          setGuestPlays(merged);
        }
      });
      if (result.limitReached) {
        setShowGuestLimitModal(true);
      }
    }
  };

  const player = useMusicPlayer({
    onPlaybackStarted: handlePlaybackStarted,
    canStartTrack: checkGuestCanPlay,
  });
  const currentPlaybackSong = player.currentSong;
  const detailView = detailStack.length > 0 ? detailStack[detailStack.length - 1] : null;
  const activePlaylist = detailView?.type === 'playlist'
    ? library.getPlaylist(detailView.id)
    : null;
  const editingPlaylist = playlistForm?.playlistId
    ? library.getPlaylist(playlistForm.playlistId)
    : null;

  const discoverCategory = findById(DISCOVER_CATEGORIES, discoverCategoryId);
  const trendingFilter = findById(TRENDING_FILTERS, trendingFilterId);
  const chartCategory = findById(CHART_CATEGORIES, chartFilterId);
  const newReleaseFilter = findById(NEW_RELEASE_FILTERS, newReleaseFilterId);

  let activeRequest = null;
  if (activeCategory === 'Discover') {
    activeRequest = {
      cacheKey: `discover:${discoverCategory.id}`,
      query: discoverCategory.query,
      queries: discoverCategory.queries ?? null,
      order: discoverCategory.order,
      recency: discoverCategory.recency,
      viewType: 'discover',
      categoryId: discoverCategory.id,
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
    queries: activeRequest?.queries ?? null,
    order: activeRequest?.order ?? 'relevance',
    recency: activeRequest?.recency ?? 'any',
    viewType: activeRequest?.viewType ?? '',
    categoryId: activeRequest?.categoryId ?? '',
  });

  useEffect(() => {
    if (!isAuthenticated || !currentPlaybackSong?.videoId) return;
    recordRecent(currentPlaybackSong);
  }, [isAuthenticated, currentPlaybackSong, recordRecent]);

  useEffect(() => {
    if (!isAuthenticated || !activeUserId) return;
    try {
      window.localStorage.setItem(searchHistoryStorageKey(activeUserId), JSON.stringify(searchHistory));
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }
  }, [isAuthenticated, activeUserId, searchHistory]);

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

  const handleLogout = async () => {
    const result = await cloud.logout();
    if (result?.ok) {
      setActiveModal(null);
      showToast('Logged out');
    } else {
      showToast(result?.error || 'Could not log out');
    }
    return result;
  };

  const scrollMainToTop = () => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (category) => {
    if (!isAuthenticated && PRIVATE_VIEWS.has(category)) {
      setActiveCategory('Discover');
      setDetailStack([]);
      setIsSidebarOpen(false);
      setActiveModal('login');
      scrollMainToTop();
      return;
    }
    setActiveCategory(category);
    setDetailStack([]);
    setIsSidebarOpen(false);
    scrollMainToTop();
  };

  const pushDetail = (view) => {
    setDetailStack((previous) => {
      const last = previous[previous.length - 1];
      if (last) {
        if (
          view.type === 'artist' &&
          last.type === 'artist' &&
          ((view.channelId && last.channelId && view.channelId === last.channelId) ||
            (!view.channelId && !last.channelId && view.name.toLowerCase() === last.name.toLowerCase()))
        ) {
          return previous;
        }
        if (
          view.type === 'collection' &&
          last.type === 'collection' &&
          view.channelId === last.channelId &&
          view.name === last.name &&
          view.collectionId === last.collectionId
        ) {
          return previous;
        }
      }
      return [...previous, view];
    });
    setIsSidebarOpen(false);
    scrollMainToTop();
  };

  const popDetail = () => {
    setDetailStack((previous) => previous.slice(0, -1));
    scrollMainToTop();
  };

  const handleOpenPlaylist = (playlistId) => {
    if (!isAuthenticated) {
      setActiveModal('login');
      return;
    }
    if (!library.getPlaylist(playlistId)) return;
    setActiveCategory('Playlists');
    pushDetail({ type: 'playlist', id: playlistId });
  };

  const handleOpenArtist = (target) => {
    const channelId = isValidChannelId(target?.channelId) ? target.channelId : '';
    const rawName = typeof target?.name === 'string'
      ? target.name
      : typeof target?.channel === 'string'
        ? target.channel
        : '';
    const name = decodeHtmlEntities(rawName).trim().slice(0, 100);
    if (!channelId && !name) {
      showToast('Artist channel unavailable');
      return;
    }
    pushDetail({ type: 'artist', channelId, name });
  };

  const handleOpenCollection = (target) => {
    const channelId = isValidChannelId(target?.channelId) ? target.channelId : '';
    const name = decodeHtmlEntities(typeof target?.name === 'string' ? target.name : '')
      .trim()
      .slice(0, 100);
    const collectionId =
      typeof target?.collectionId === 'string' && /^[A-Za-z0-9:_-]{1,80}$/.test(target.collectionId)
        ? target.collectionId
        : 'uploads';
    if (!channelId && !name) {
      showToast('Collection source unavailable');
      return;
    }
    pushDetail({ type: 'collection', channelId, name, collectionId });
  };

  const handleClearSearchHistory = () => {
    if (!isAuthenticated) return;
    setSearchHistory([]);
    showToast('Search history cleared');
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

    const now = nowMs();
    const normalized = trimmed.toLowerCase();
    const lastSearch = lastSearchRef.current;
    if (lastSearch.query === normalized && now - lastSearch.timestamp < 600) {
      return;
    }
    lastSearchRef.current = { query: normalized, timestamp: now };

    setQuery(trimmed);
    if (isAuthenticated) {
      setSearchHistory((previous) => [
        trimmed,
        ...previous.filter((item) => item.toLowerCase() !== normalized),
      ].slice(0, 10));
    }
    setIsSidebarOpen(false);
    setDetailStack([]);
    if (activeCategory !== 'Search Results' || submittedSearch.toLowerCase() !== normalized) {
      setSearchTab('tracks');
    }

    if (activeCategory === 'Search Results' && submittedSearch.toLowerCase() === normalized) {
      catalog.retry();
    } else {
      setSubmittedSearch(trimmed);
      setActiveCategory('Search Results');
    }
    scrollMainToTop();
  };

  const handleRemoveHistory = (itemToRemove) => {
    if (!isAuthenticated) return;
    setSearchHistory((previous) => previous.filter((item) => item !== itemToRemove));
  };

  const handlePlaySong = (song, playlist) => {
    if (!song?.videoId) return;
    if (player.currentSong?.videoId === song.videoId) {
      setIsMiniVisible(true);
      player.togglePlay();
      return;
    }
    if (!checkGuestCanPlay(song)) return;
    setIsMiniVisible(true);
    player.playFromPlaylist(song, playlist);
  };

  const handlePlayCollection = (songs) => {
    if (!Array.isArray(songs) || songs.length === 0) return;
    if (!checkGuestCanPlay(songs[0])) return;
    setIsMiniVisible(true);
    player.playCollection(songs);
  };

  const handleShuffleCollection = (songs) => {
    if (!Array.isArray(songs) || songs.length === 0) return;
    if (!isAuthenticatedRef.current && guestPlaysRef.current.length >= 3) {
      const allowedSongs = songs.filter((song) => canGuestPlaySong(guestPlaysRef.current, song?.videoId));
      if (!allowedSongs.length) {
        setShowGuestLimitModal(true);
        return;
      }
      setIsMiniVisible(true);
      player.playShuffled(allowedSongs);
      return;
    }
    setIsMiniVisible(true);
    player.playShuffled(songs);
  };

  const handlePlayQueueIndex = (queueIndex) => {
    const song = player.queue[queueIndex];
    if (!song) return;
    if (!checkGuestCanPlay(song)) return;
    player.playAtIndex(queueIndex);
    setIsMiniVisible(true);
  };

  const handleAddToQueue = (song) => {
    if ((!player.queue.length || player.currentIndex < 0) && !checkGuestCanPlay(song)) {
      return;
    }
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
    if ((!player.queue.length || player.currentIndex < 0) && !checkGuestCanPlay(song)) {
      return;
    }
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
    if (!isAuthenticated || !song?.videoId) return;
    library.toggleLike(song);
  };

  const handleRequestAddToPlaylist = (song) => {
    if (!isAuthenticated || !song?.videoId) return;
    setAddToPlaylistSong(song);
  };

  const handleAddSongToPlaylist = (playlistId, song) => {
    if (!isAuthenticated) return 'unauthenticated';
    return library.addSongToPlaylist(playlistId, song);
  };

  const handleCreatePlaylist = (draft) => {
    if (!isAuthenticated) return null;
    const playlist = library.createPlaylist(draft);
    if (playlist) showToast(`Created “${playlist.name}”`);
    return playlist;
  };

  const handleSavePlaylist = (changes) => {
    if (!isAuthenticated || !playlistForm?.playlistId) return;
    library.updatePlaylist(playlistForm.playlistId, changes);
    showToast('Playlist updated');
  };

  const handleDeletePlaylist = (playlistId) => {
    if (!isAuthenticated) return;
    const name = library.getPlaylist(playlistId)?.name;
    library.deletePlaylist(playlistId);
    setPlaylistForm(null);
    setDetailStack((previous) => previous.filter((view) => !(view.type === 'playlist' && view.id === playlistId)));
    showToast(name ? `Deleted “${name}”` : 'Playlist deleted');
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
    if (!isAuthenticated || recentlyPlayed.length === 0) return;
    library.clearRecent();
    showToast('Recently played cleared');
  };

  const isLikedView = isAuthenticated && activeCategory === 'Liked Songs';
  const isRecentlyPlayedView = isAuthenticated && activeCategory === 'Recently Played';
  const isPlaylistsView = isAuthenticated && activeCategory === 'Playlists';
  const isSearchView = activeCategory === 'Search Results';
  const visibleDetailView = !isAuthenticated && detailView?.type === 'playlist' ? null : detailView;
  const isLocalView = isLikedView || isRecentlyPlayedView || isPlaylistsView || Boolean(visibleDetailView);
  const displayedSongs = isLikedView
    ? likedSongList
    : isRecentlyPlayedView
      ? recentlyPlayed
      : catalog.items;
  const searchChannels = isSearchView && !catalog.isLoading && !catalog.error
    ? deriveSearchChannels(catalog.items)
    : [];
  const relatedSearchesForPage = isSearchView && submittedSearch
    ? buildRelatedSearches(submittedSearch, 5)
    : [];
  const activeSearchTab =
    isSearchView && (searchTab === 'channels' || searchTab === 'collections') ? searchTab : 'tracks';
  const searchTabItems = [
    { id: 'tracks', label: 'Tracks', count: catalog.items.length },
    { id: 'channels', label: 'Channels', count: searchChannels.length },
    { id: 'collections', label: 'Collections', count: searchChannels.length },
  ];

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

  const showPersonalizedShelves =
    isAuthenticated &&
    Boolean(activeUserId) &&
    activeCategory === 'Discover' &&
    discoverCategory.id === 'popular';

  const tasteProfile = useMemo(() => {
    if (!isAuthenticated || !activeUserId) return createEmptyTasteProfile();
    return extractTasteProfile(library.library, searchHistory);
  }, [isAuthenticated, activeUserId, library.library, searchHistory]);

  const rediscoverSongs = useMemo(() => {
    if (!showPersonalizedShelves || !tasteProfile.hasEnoughData) return [];
    return buildRediscoverList(library.library, { limit: 10 });
  }, [showPersonalizedShelves, tasteProfile.hasEnoughData, library.library]);

  const madeForYou = useMemo(() => {
    if (!showPersonalizedShelves || !tasteProfile.hasEnoughData) {
      return { items: [], isPersonalized: false };
    }
    const candidatePool = catalog.cachedPool.length > 0 ? catalog.cachedPool : catalog.items;
    return buildMadeForYouList(candidatePool, tasteProfile, {
      limit: 10,
      maxPerChannel: 2,
      familiarRatio: 0.6,
    });
  }, [showPersonalizedShelves, tasteProfile, catalog.cachedPool, catalog.items]);

  const trendingForYou = useMemo(() => {
    if (!showPersonalizedShelves || !tasteProfile.hasEnoughData) {
      return { items: [], preferredLanguage: null, isPersonalized: false };
    }
    const trendingSource = catalog.cachedTrendingPool.length > 0
      ? catalog.cachedTrendingPool
      : catalog.items;
    return buildTrendingForYou(trendingSource, tasteProfile, {
      limit: 10,
      maxPerChannel: 2,
    });
  }, [showPersonalizedShelves, tasteProfile, catalog.cachedTrendingPool, catalog.items]);

  const artistRecs = useArtistRecommendations({
    enabled: showPersonalizedShelves,
    activeUserId,
    library: isAuthenticated && activeUserId ? library.library : null,
  });

  let controls = null;
  if (activeCategory === 'Discover') {
    controls = (
      <>
        <DiscoverCategories activeId={discoverCategory.id} onSelect={handleDiscoverSelect} />
        <DiscoverHero
          categoryLabel={discoverCategory.label}
          categoryDescription={discoverCategory.description}
          songs={catalog.items}
          isLoading={catalog.isLoading}
          currentSongId={player.currentSong?.videoId}
          isPlaying={player.isPlaying}
          onPlaySong={handlePlaySong}
          onPlayAll={handlePlayCollection}
          onShuffle={handleShuffleCollection}
          onOpenArtist={handleOpenArtist}
        />
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500">
              Now surfacing
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl">
              {discoverCategory.label}
            </h2>
          </div>
          {!catalog.isLoading && !catalog.error && catalog.items.length > 0 && (
            <span className="text-xs font-semibold tabular-nums text-zinc-500">
              {catalog.items.length} {catalog.items.length === 1 ? 'track' : 'tracks'}
            </span>
          )}
        </div>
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
  } else if (activeCategory === 'Liked Songs') {
    if (likedSongList.length > 0) {
      controls = (
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-bold text-zinc-400">
            Stored on this device
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handlePlayCollection(likedSongList)}
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
            >
              <Play size={14} fill="currentColor" aria-hidden="true" />
              Play all
            </button>
            <button
              type="button"
              onClick={() => handleShuffleCollection(likedSongList)}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-xs font-bold text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              <Shuffle size={14} aria-hidden="true" />
              Shuffle
            </button>
          </div>
        </div>
      );
    }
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
      <div className="mb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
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

        <div
          role="tablist"
          aria-label="Search result categories"
          className="flex flex-wrap items-center gap-2"
        >
          {searchTabItems.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeSearchTab === tab.id}
              onClick={() => setSearchTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 ${
                activeSearchTab === tab.id
                  ? 'border-fuchsia-500/50 bg-fuchsia-500/15 text-white'
                  : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {tab.label}
              <span className="text-[10px] tabular-nums text-zinc-500">
                {catalog.isLoading ? '…' : tab.count}
              </span>
            </button>
          ))}
        </div>

        {relatedSearchesForPage.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              Related searches
            </span>
            {relatedSearchesForPage.map((relatedQuery) => (
              <button
                key={relatedQuery}
                type="button"
                onClick={() => handleSubmitSearch(relatedQuery)}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-fuchsia-500/40 hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                <span className="truncate">{relatedQuery}</span>
              </button>
            ))}
          </div>
        )}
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

  const hasVisibleMiniPlayer = Boolean(currentPlaybackSong && isMiniVisible && !isFullscreen);

  return (
    <div className="relative flex min-h-screen overflow-x-hidden bg-[#060608] text-zinc-100">
      <CinematicIntro isAppReady={!catalog.isLoading || Boolean(catalog.error)} />

      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute left-[-10%] top-[-15%] h-[45%] w-[45%] rounded-full bg-fuchsia-600/[0.04] blur-[160px]" />
        <div className="absolute bottom-[-15%] right-[-10%] h-[50%] w-[50%] rounded-full bg-violet-600/[0.04] blur-[180px]" />
      </div>

      <button
        type="button"
        onClick={() => setIsSidebarOpen((open) => !open)}
        aria-label={isSidebarOpen ? 'Close navigation' : 'Open navigation'}
        aria-expanded={isSidebarOpen}
        className="mobile-menu-button fixed left-3.5 top-3.5 z-[70] inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#111115]/90 text-zinc-200 backdrop-blur-xl transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 lg:hidden"
      >
        {isSidebarOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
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
        playlists={playlists}
        activePlaylistId={detailView?.type === 'playlist' ? detailView.id : ''}
        onOpenPlaylist={handleOpenPlaylist}
        onOpenModal={(modal) => {
          setIsSidebarOpen(false);
          setActiveModal(modal);
        }}
        configured={cloud.configured}
        user={cloud.user}
        syncState={cloud.syncState}
        onLogout={handleLogout}
        onRetrySync={cloud.retrySync}
      />

      <main
        ref={mainRef}
        className="relative z-10 flex h-screen min-w-0 flex-1 flex-col overflow-y-auto scroll-smooth"
      >
        <TopBar
          query={query}
          onQueryChange={setQuery}
          onSubmit={handleSubmitSearch}
          searchHistory={isAuthenticated ? searchHistory : []}
          onRemoveHistory={handleRemoveHistory}
          onClearHistory={handleClearSearchHistory}
          onOpenModal={setActiveModal}
          configured={cloud.configured}
          user={cloud.user}
          syncState={cloud.syncState}
          onLogout={handleLogout}
          onRetrySync={cloud.retrySync}
        />

        <div className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-7 sm:px-6 lg:px-10">
          {detailView?.type === 'artist' ? (
            <ArtistPage
              key={`artist:${detailView.channelId || detailView.name}`}
              channelId={detailView.channelId}
              name={detailView.name}
              currentSongId={player.currentSong?.videoId}
              isPlaying={player.isPlaying}
              likedSongs={isAuthenticated ? likedSongs : {}}
              onBack={popDetail}
              onPlaySong={handlePlaySong}
              onPlayAll={handlePlayCollection}
              onShuffle={handleShuffleCollection}
              onToggleLike={isAuthenticated ? handleToggleLike : undefined}
              onAddToQueue={handleAddToQueue}
              onPlayNext={handlePlayNext}
              onAddToPlaylist={isAuthenticated ? handleRequestAddToPlaylist : undefined}
              onOpenArtist={handleOpenArtist}
              onOpenCollection={handleOpenCollection}
              onOpenSearch={handleSubmitSearch}
            />
          ) : detailView?.type === 'collection' ? (
            <CollectionPage
              key={`collection:${detailView.channelId || detailView.name}:${detailView.collectionId}`}
              channelId={detailView.channelId}
              name={detailView.name}
              collectionId={detailView.collectionId}
              currentSongId={player.currentSong?.videoId}
              isPlaying={player.isPlaying}
              likedSongs={isAuthenticated ? likedSongs : {}}
              onBack={popDetail}
              onOpenArtist={handleOpenArtist}
              onOpenSearch={handleSubmitSearch}
              onPlaySong={handlePlaySong}
              onPlayAll={handlePlayCollection}
              onShuffle={handleShuffleCollection}
              onToggleLike={isAuthenticated ? handleToggleLike : undefined}
              onAddToQueue={handleAddToQueue}
              onPlayNext={handlePlayNext}
              onAddToPlaylist={isAuthenticated ? handleRequestAddToPlaylist : undefined}
            />
          ) : detailView?.type === 'playlist' && isAuthenticated ? (
            activePlaylist ? (
              <PlaylistDetail
                key={activePlaylist.id}
                playlist={activePlaylist}
                currentSongId={player.currentSong?.videoId}
                isPlaying={player.isPlaying}
                likedSongs={likedSongs}
                onBack={popDetail}
                onPlaySong={handlePlaySong}
                onPlayAll={handlePlayCollection}
                onShuffle={handleShuffleCollection}
                onToggleLike={handleToggleLike}
                onAddToPlaylist={handleRequestAddToPlaylist}
                onOpenArtist={handleOpenArtist}
                onRemoveSong={(videoId) => library.removeSongFromPlaylist(activePlaylist.id, videoId)}
                onMoveSong={(fromIndex, toIndex) => library.moveSongInPlaylist(activePlaylist.id, fromIndex, toIndex)}
                onEdit={() => setPlaylistForm({ mode: 'edit', playlistId: activePlaylist.id })}
                onDelete={() => handleDeletePlaylist(activePlaylist.id)}
              />
            ) : (
              <div className="glass-card rounded-3xl px-6 py-16 text-center">
                <p className="text-lg font-bold text-zinc-200">Playlist not found</p>
                <p className="mt-1 text-sm text-zinc-500">It may have been deleted from your library.</p>
                <button
                  type="button"
                  onClick={popDetail}
                  className="mt-5 rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  Back
                </button>
              </div>
            )
          ) : isPlaylistsView ? (
            <>
              <div className="mb-7 animate-fade-in pr-4">
                <h1 className="mb-2 text-3xl font-black tracking-tight text-white sm:text-4xl lg:text-5xl">
                  Your Playlists
                </h1>
                <p className="max-w-2xl text-sm font-medium text-zinc-400 sm:text-base">
                  Build your own collections of songs. Playlists are saved on this device.
                </p>
              </div>
              <PlaylistsView
                playlists={playlists}
                onOpenPlaylist={handleOpenPlaylist}
                onCreatePlaylist={() => setPlaylistForm({ mode: 'create' })}
                onEditPlaylist={(playlistId) => setPlaylistForm({ mode: 'edit', playlistId })}
              />
            </>
          ) : (
            <>
              <div className="mb-6 animate-fade-in pr-2">
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-500">
                  {activeCategory === 'Discover'
                    ? 'Beyond the Sound'
                    : activeCategory === 'Liked Songs' || activeCategory === 'Recently Played'
                      ? 'Your Library'
                      : activeCategory === 'Search Results'
                        ? 'Search'
                        : 'Curated Discovery'}
                </p>
                <h1 className="text-3xl font-black tracking-[-0.035em] text-white sm:text-4xl lg:text-[2.75rem]">
                  {pageTitle}
                </h1>
                {activeCategory !== 'Discover' && (
                  <p className="mt-2 max-w-2xl text-sm font-medium text-zinc-400 sm:text-base">{pageSubtitle}</p>
                )}
              </div>

              {controls}

              {isSearchView && activeSearchTab === 'channels' ? (
                catalog.isLoading ? (
                  <div role="status" aria-live="polite" aria-busy="true" className="glass-card rounded-3xl px-6 py-16 text-center text-sm text-zinc-500">
                    Loading channels from these search results...
                  </div>
                ) : catalog.error ? (
                  <div role="alert" className="glass-card rounded-3xl px-6 py-16 text-center text-sm text-zinc-400">
                    Channel insights are unavailable because the search request failed. Try again above.
                  </div>
                ) : (
                  <SearchChannelsPanel channels={searchChannels} onOpenArtist={handleOpenArtist} />
                )
              ) : isSearchView && activeSearchTab === 'collections' ? (
                catalog.isLoading ? (
                  <div role="status" aria-live="polite" aria-busy="true" className="glass-card rounded-3xl px-6 py-16 text-center text-sm text-zinc-500">
                    Loading collection sources from these search results...
                  </div>
                ) : catalog.error ? (
                  <div role="alert" className="glass-card rounded-3xl px-6 py-16 text-center text-sm text-zinc-400">
                    Collection insights are unavailable because the search request failed. Try again above.
                  </div>
                ) : (
                  <SearchCollectionsPanel
                    channels={searchChannels}
                    onOpenArtist={handleOpenArtist}
                    onOpenCollection={handleOpenCollection}
                  />
                )
              ) : (
                <ResultsGrid
                  songs={displayedSongs}
                  isLoading={!isLocalView && catalog.isLoading}
                  error={isLocalView ? '' : catalog.error}
                  onRetry={isLocalView ? undefined : catalog.retry}
                  currentSongId={player.currentSong?.videoId}
                  isPlaying={player.isPlaying}
                  likedSongs={isAuthenticated ? likedSongs : {}}
                  onPlaySong={handlePlaySong}
                  onToggleLike={isAuthenticated ? handleToggleLike : undefined}
                  onAddToQueue={handleAddToQueue}
                  onPlayNext={handlePlayNext}
                  onAddToPlaylist={isAuthenticated ? handleRequestAddToPlaylist : undefined}
                  onOpenArtist={handleOpenArtist}
                  showDates={activeCategory === 'New Releases'}
                  emptyTitle={emptyTitle}
                  emptyMessage={emptyMessage}
                  emptyHint={emptyHint}
                />
              )}

              {showPersonalizedShelves && (
                <div className="mt-10 space-y-2">
                  <RecommendationShelf
                    id="rec-rediscover-heading"
                    badge="From your library"
                    title="Rediscover Your Music"
                    description="Songs you liked, ready to hear again."
                    songs={rediscoverSongs}
                    currentSongId={player.currentSong?.videoId}
                    isPlaying={player.isPlaying}
                    likedSongs={likedSongs}
                    onPlaySong={handlePlaySong}
                    onToggleLike={handleToggleLike}
                    onAddToQueue={handleAddToQueue}
                    onPlayNext={handlePlayNext}
                    onAddToPlaylist={handleRequestAddToPlaylist}
                    onOpenArtist={handleOpenArtist}
                  />

                  <RecommendationShelf
                    id="rec-because-liked-heading"
                    badge={artistRecs.likedSeed?.channelName ? `More from ${artistRecs.likedSeed.channelName}` : 'From your likes'}
                    title="Because You Liked This"
                    description={
                      artistRecs.likedSeed?.songTitle
                        ? `Recent uploads from the channel behind “${artistRecs.likedSeed.songTitle}”.`
                        : 'Recent uploads from a channel you liked.'
                    }
                    songs={artistRecs.becauseYouLikedSongs}
                    currentSongId={player.currentSong?.videoId}
                    isPlaying={player.isPlaying}
                    likedSongs={likedSongs}
                    onPlaySong={handlePlaySong}
                    onToggleLike={handleToggleLike}
                    onAddToQueue={handleAddToQueue}
                    onPlayNext={handlePlayNext}
                    onAddToPlaylist={handleRequestAddToPlaylist}
                    onOpenArtist={handleOpenArtist}
                  />

                  <RecommendationShelf
                    id="rec-made-for-you-heading"
                    badge="Personalized mix"
                    title="Made For You"
                    description="A mix shaped by your listening."
                    songs={madeForYou.items}
                    currentSongId={player.currentSong?.videoId}
                    isPlaying={player.isPlaying}
                    likedSongs={likedSongs}
                    onPlaySong={handlePlaySong}
                    onToggleLike={handleToggleLike}
                    onAddToQueue={handleAddToQueue}
                    onPlayNext={handlePlayNext}
                    onAddToPlaylist={handleRequestAddToPlaylist}
                    onOpenArtist={handleOpenArtist}
                  />

                  <RecommendationShelf
                    id="rec-trending-for-you-heading"
                    badge="Matched to you"
                    title="Trending For You"
                    description={
                      trendingForYou.preferredLanguage
                        ? `Popular music matched to your ${trendingForYou.preferredLanguage.charAt(0).toUpperCase()}${trendingForYou.preferredLanguage.slice(1)} interests.`
                        : 'Popular music matched to your interests.'
                    }
                    songs={trendingForYou.items}
                    currentSongId={player.currentSong?.videoId}
                    isPlaying={player.isPlaying}
                    likedSongs={likedSongs}
                    onPlaySong={handlePlaySong}
                    onToggleLike={handleToggleLike}
                    onAddToQueue={handleAddToQueue}
                    onPlayNext={handlePlayNext}
                    onAddToPlaylist={handleRequestAddToPlaylist}
                    onOpenArtist={handleOpenArtist}
                  />

                  <RecommendationShelf
                    id="rec-based-recent-heading"
                    badge={artistRecs.recentSeed?.channelName ? `More from ${artistRecs.recentSeed.channelName}` : 'From your listening'}
                    title="Based On Your Recent Listening"
                    description={
                      artistRecs.recentSeed?.channelName
                        ? `More uploads from ${artistRecs.recentSeed.channelName}, excluding songs you already played.`
                        : 'More uploads from artists in your recent listening.'
                    }
                    songs={artistRecs.basedOnRecentSongs}
                    currentSongId={player.currentSong?.videoId}
                    isPlaying={player.isPlaying}
                    likedSongs={likedSongs}
                    onPlaySong={handlePlaySong}
                    onToggleLike={handleToggleLike}
                    onAddToQueue={handleAddToQueue}
                    onPlayNext={handlePlayNext}
                    onAddToPlaylist={handleRequestAddToPlaylist}
                    onOpenArtist={handleOpenArtist}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <Footer
          onNavigate={handleNavigate}
          hasMiniPlayer={hasVisibleMiniPlayer}
          showLibrary={isAuthenticated}
        />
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
        likedSongs={isAuthenticated ? likedSongs : {}}
        onToggleLike={isAuthenticated ? handleToggleLike : undefined}
        onOpenArtist={handleOpenArtist}
      />

      <QueuePanel
        open={isQueueOpen}
        onClose={() => setIsQueueOpen(false)}
        queue={player.queue}
        currentIndex={player.currentIndex}
        currentSong={player.currentSong}
        upcoming={player.upcoming}
        isPlaying={player.isPlaying}
        likedSongs={isAuthenticated ? likedSongs : {}}
        onPlayIndex={handlePlayQueueIndex}
        onRemove={handleRemoveQueueItem}
        onClear={handleClearQueue}
        onToggleLike={isAuthenticated ? handleToggleLike : undefined}
        onOpenArtist={handleOpenArtist}
      />

      <GuestLimitModal
        open={showGuestLimitModal && !cloud.user}
        onSignup={() => {
          setShowGuestLimitModal(false);
          setActiveModal('signup');
        }}
        onLogin={() => {
          setShowGuestLimitModal(false);
          setActiveModal('login');
        }}
        onClose={() => setShowGuestLimitModal(false)}
      />

      <AccountModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        onSwitchModal={setActiveModal}
        configured={cloud.configured}
        unavailable={cloud.unavailable}
        user={cloud.user}
        notice={cloud.notice}
        recoveryMode={cloud.recoveryMode}
        syncState={cloud.syncState}
        onLogin={cloud.login}
        onGoogle={cloud.startGoogle}
        onSignup={cloud.signup}
        onVerifyOtp={cloud.verifyOtp}
        onResendOtp={cloud.resendOtp}
        onRecover={cloud.recover}
        onUpdatePassword={cloud.updatePassword}
        onLogout={handleLogout}
        onClearNotice={cloud.clearNotice}
      />

      {isAuthenticated && playlistForm && (
        <PlaylistFormModal
          key={`${playlistForm.mode}:${playlistForm.playlistId || 'new'}`}
          mode={playlistForm.mode}
          playlist={editingPlaylist}
          onClose={() => setPlaylistForm(null)}
          onSubmit={playlistForm.mode === 'edit' ? handleSavePlaylist : handleCreatePlaylist}
        />
      )}

      {isAuthenticated && addToPlaylistSong && (
        <AddToPlaylistModal
          song={addToPlaylistSong}
          playlists={playlists}
          onClose={() => setAddToPlaylistSong(null)}
          onAdd={handleAddSongToPlaylist}
          onCreate={handleCreatePlaylist}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 z-[150] -translate-x-1/2 rounded-full border border-white/10 bg-[#141414]/95 px-4 py-2 text-xs font-bold text-white shadow-2xl backdrop-blur-md animate-fade-in ${
            hasVisibleMiniPlayer ? 'toast-above-mini' : 'bottom-6'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
