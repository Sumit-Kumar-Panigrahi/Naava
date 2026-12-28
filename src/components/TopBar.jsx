import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { syncStatusLabel } from '../lib/cloud.js';
import { getSearchSuggestions } from '../lib/searchExperience.js';

function syncTone(syncState) {
  switch (syncState?.status) {
    case 'synced':
      return 'bg-emerald-400';
    case 'syncing':
    case 'pending':
      return 'bg-amber-400';
    case 'error':
      return 'bg-red-400';
    default:
      return 'bg-zinc-500';
  }
}

export default function TopBar({
  query,
  onQueryChange,
  onSubmit,
  searchHistory,
  onRemoveHistory,
  onClearHistory,
  onOpenModal,
  configured = false,
  user = null,
  syncState = null,
  onLogout,
  onRetrySync,
}) {
  const [showHistory, setShowHistory] = useState(false);
  const blurTimerRef = useRef(null);

  useEffect(() => () => {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
  }, []);

  const trimmedQuery = query.trim();
  const suggestionState = getSearchSuggestions({ query, history: searchHistory });
  const hasPanel =
    showHistory &&
    (trimmedQuery.length > 0 ||
      searchHistory.length > 0 ||
      suggestionState.suggestions.length > 0 ||
      suggestionState.relatedSearches.length > 0);

  const handleFocus = () => {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
    setShowHistory(true);
  };

  const handleBlur = () => {
    blurTimerRef.current = setTimeout(() => setShowHistory(false), 180);
  };

  const submitSearch = (value) => {
    setShowHistory(false);
    onSubmit(value);
  };

  const handleSelectHistory = (item) => {
    onQueryChange(item);
    submitSearch(item);
  };

  const keepFocus = (event) => {
    event.preventDefault();
  };

  return (
    <header className="top-bar sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/[0.06] bg-[#060608]/85 px-4 py-3.5 backdrop-blur-xl sm:px-6 lg:px-10">
      <form
        role="search"
        className="flex min-w-0 w-full max-w-xl items-center gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch(query);
        }}
      >
        <div className="w-11 shrink-0 lg:hidden" aria-hidden="true" />
        <div className="group relative min-w-0 flex-1">
          <Search
            className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 transition-colors group-focus-within:text-fuchsia-400 sm:left-5"
            aria-hidden="true"
          />
          <input
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={100}
            aria-label="Search songs, artists, and music keywords"
            placeholder="Search tracks, artists, albums..."
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onFocus={handleFocus}
            onBlur={handleBlur}
            className={`w-full rounded-full border border-white/[0.08] bg-[#111114] py-2.5 pl-11 text-sm text-white placeholder:text-zinc-500 transition-colors focus:border-fuchsia-500/50 focus:bg-[#141418] focus:outline-none sm:pl-12 ${
              query ? 'pr-11' : 'pr-5'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Clear search"
              className="absolute right-4 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}

          {hasPanel && (
            <div
              className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#111115] shadow-2xl"
              aria-label="Search suggestions"
            >
              {trimmedQuery.length > 0 && (
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => submitSearch(trimmedQuery)}
                  className="flex w-full items-center gap-3 border-b border-white/5 px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:bg-white/5 focus:outline-none focus-visible:bg-white/10"
                >
                  <Search size={14} className="shrink-0 text-fuchsia-400" aria-hidden="true" />
                  <span className="truncate">Search for “{trimmedQuery}”</span>
                </button>
              )}

              {searchHistory.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                      Recent searches
                    </p>
                    <button
                      type="button"
                      onMouseDown={keepFocus}
                      onClick={() => onClearHistory?.()}
                      aria-label="Clear search history"
                      className="rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                    >
                      Clear all
                    </button>
                  </div>
                  <ul>
                    {searchHistory.map((item) => (
                      <li
                        key={item}
                        className="flex items-center justify-between text-sm text-zinc-300 transition-colors hover:bg-white/5"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectHistory(item)}
                          className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left focus:outline-none focus-visible:bg-white/10"
                        >
                          <Search size={14} className="shrink-0 text-zinc-500" aria-hidden="true" />
                          <span className="truncate">{item}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveHistory(item)}
                          aria-label={`Remove ${item} from search history`}
                          className="mr-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {suggestionState.suggestions.length > 0 && (
                <div className="border-t border-white/5 px-4 py-3">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                    Suggestions
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {suggestionState.suggestions.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onMouseDown={keepFocus}
                        onClick={() => handleSelectHistory(item)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-fuchsia-500/40 hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                      >
                        <Search size={11} className="shrink-0 text-zinc-500" aria-hidden="true" />
                        <span className="truncate">{item}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {suggestionState.relatedSearches.length > 0 && (
                <div className="border-t border-white/5 px-4 py-3">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                    Related searches
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {suggestionState.relatedSearches.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onMouseDown={keepFocus}
                        onClick={() => handleSelectHistory(item)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-fuchsia-500/40 hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                      >
                        <span className="truncate">{item}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </form>

      <div className="hidden shrink-0 items-center gap-4 lg:flex xl:gap-5">
        {configured && user ? (
          <>
            <div className="min-w-0 text-right">
              <p
                className="max-w-[12rem] truncate text-sm font-bold text-white"
                title={user.email || user.displayName || 'Listener'}
              >
                {user.displayName || 'Listener'}
              </p>
              <p
                role="status"
                aria-live="polite"
                title={syncState?.error || syncStatusLabel(syncState)}
                className="flex items-center justify-end gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400"
              >
                <span
                  className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${syncTone(syncState)}`}
                  aria-hidden="true"
                />
                {syncStatusLabel(syncState)}
              </p>
            </div>
            {syncState?.status === 'error' && (
              <button
                type="button"
                onClick={() => onRetrySync?.()}
                className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                Retry sync
              </button>
            )}
            <button
              type="button"
              onClick={() => onLogout?.()}
              title="Log out of this account"
              className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Log out
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onOpenModal('login')}
              title={configured ? 'Log in to sync your library' : 'Accounts are coming soon'}
              className="shrink-0 whitespace-nowrap text-sm font-bold text-zinc-400 transition-colors hover:text-white"
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('signup')}
              title={configured ? 'Create a Naava account' : 'Accounts are coming soon'}
              className="shrink-0 whitespace-nowrap rounded-full bg-white px-5 py-2 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
            >
              Sign Up
            </button>
          </>
        )}
      </div>
    </header>
  );
}
