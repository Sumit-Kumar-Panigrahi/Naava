import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export default function TopBar({
  query,
  onQueryChange,
  onSubmit,
  searchHistory,
  onRemoveHistory,
  onOpenModal,
}) {
  const [showHistory, setShowHistory] = useState(false);
  const blurTimerRef = useRef(null);

  useEffect(() => () => {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
  }, []);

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

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between px-6 py-6 pointer-events-none lg:px-12">
      <form
        role="search"
        className="pointer-events-auto flex w-full max-w-xl items-center gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch(query);
        }}
      >
        <div className="w-12 shrink-0 lg:hidden" aria-hidden="true" />
        <div className="group relative w-full">
          <Search
            className="absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 transition-colors group-focus-within:text-fuchsia-400"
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
            className={`w-full rounded-full border border-white/5 bg-[#111111] py-3.5 pl-14 text-sm text-white shadow-2xl backdrop-blur-xl transition-all focus:border-fuchsia-500/50 focus:bg-black/60 focus:outline-none ${
              query ? 'pr-12' : 'pr-6'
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

          {showHistory && searchHistory.length > 0 && (
            <ul className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-white/10 bg-[#1a1a1a] shadow-2xl">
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
          )}
        </div>
      </form>

      <div className="pointer-events-auto hidden shrink-0 items-center gap-4 xl:gap-6 lg:flex">
        <button
          type="button"
          onClick={() => onOpenModal('login')}
          title="Accounts are coming soon"
          className="shrink-0 whitespace-nowrap text-sm font-bold text-zinc-400 transition-colors hover:text-white"
        >
          Log In
        </button>
        <button
          type="button"
          onClick={() => onOpenModal('signup')}
          title="Accounts are coming soon"
          className="shrink-0 whitespace-nowrap rounded-full bg-gradient-to-r from-fuchsia-600 to-violet-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/20 transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
        >
          Sign Up
        </button>
      </div>
    </header>
  );
}
