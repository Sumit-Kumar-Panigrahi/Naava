import {
  ArrowLeft,
  Clapperboard,
  ListMusic,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  User,
} from 'lucide-react';
import ResultsGrid from './ResultsGrid.jsx';
import { useArtist } from '../hooks/useArtist.js';
import { findCollection } from '../lib/artist.js';
import { buildRelatedSearches } from '../lib/searchExperience.js';

export default function CollectionPage({
  channelId = '',
  name = '',
  collectionId = 'uploads',
  currentSongId,
  isPlaying,
  likedSongs,
  onBack,
  onOpenArtist,
  onOpenSearch,
  onPlaySong,
  onPlayAll,
  onShuffle,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
}) {
  const { data, isLoading, error, retry } = useArtist({ channelId, name });

  if (isLoading) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="animate-fade-in">
        <span className="sr-only">Loading collection...</span>
        <div className="glass-card mb-8 rounded-[32px] p-6 sm:p-8">
          <div className="space-y-3">
            <div className="h-3 w-28 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="h-8 w-1/2 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="h-3 w-2/3 animate-pulse rounded-full bg-white/[0.04]" />
            <div className="h-10 w-56 animate-pulse rounded-full bg-white/[0.04]" />
          </div>
        </div>
      </div>
    );
  }

  const collection = !error && data ? findCollection(data, collectionId) : null;

  if (error || !data || !collection) {
    return (
      <div className="animate-fade-in">
        <button
          type="button"
          onClick={onBack}
          className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-bold text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back
        </button>
        <div
          role="alert"
          className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-20 text-center"
        >
          <User size={52} className="mb-4 text-zinc-700" aria-hidden="true" />
          <p className="text-xl font-bold tracking-tight text-zinc-200">Collection unavailable</p>
          <p className="mt-2 max-w-md text-sm font-medium text-zinc-400">
            {error || 'This collection could not be found for the selected YouTube channel.'}
          </p>
          {error && (
            <button
              type="button"
              onClick={retry}
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/20 transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 active:scale-95"
            >
              <RefreshCw size={15} aria-hidden="true" />
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const { channel } = data;
  const songs = collection.songs;
  const relatedSearches = buildRelatedSearches(channel.title, 4);

  return (
    <div className="animate-fade-in">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-bold text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        Back
      </button>

      <section className="glass-card relative mb-8 overflow-hidden rounded-3xl p-5 sm:p-8">
        {songs[0]?.thumbnail && (
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
            <img src={songs[0].thumbnail} alt="" className="h-full w-full scale-110 object-cover opacity-[0.16] blur-[54px] saturate-150" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#09090d]/95 via-[#09090d]/85 to-[#09090d]/60" />
          </div>
        )}
        <div className="relative z-10 flex flex-col gap-6 md:flex-row md:items-start">
          <div className="mx-auto flex h-32 w-32 shrink-0 items-center justify-center rounded-3xl border border-white/10 bg-gradient-to-br from-fuchsia-600/30 via-zinc-900 to-violet-600/25 text-fuchsia-300 shadow-2xl md:mx-0 md:h-40 md:w-40">
            <ListMusic size={52} aria-hidden="true" />
          </div>

          <div className="min-w-0 flex-1">
            <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[4px] text-fuchsia-400">
              <Clapperboard size={14} aria-hidden="true" />
              Derived collection · YouTube uploads
            </p>
            <h1 className="break-words text-3xl font-black leading-tight tracking-tighter text-white sm:text-4xl">
              {collection.title}
            </h1>
            <button
              type="button"
              onClick={() => onOpenArtist({ channelId: channel.channelId, name: channel.title })}
              className="mt-2 inline-flex items-center gap-1.5 rounded text-sm font-bold text-zinc-300 transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              {channel.title}
            </button>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400">{collection.description}</p>
            <p className="mt-2 max-w-2xl text-[11px] leading-relaxed text-zinc-600">
              Transparency note: This collection is not an official album, verified discography, or curated release
              from the artist. It is assembled from public YouTube channel uploads returned by the YouTube Data API.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-semibold text-zinc-500">
              <span>
                {songs.length} {songs.length === 1 ? 'video' : 'videos'} shown
              </span>
              {collection.trackCount > songs.length && (
                <span>{collection.trackCount} public uploads reported by YouTube</span>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPlayAll(songs)}
                disabled={songs.length === 0}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play size={16} fill="currentColor" aria-hidden="true" />
                Play collection
              </button>
              <button
                type="button"
                onClick={() => onShuffle(songs)}
                disabled={songs.length === 0}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Shuffle size={15} aria-hidden="true" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => onOpenArtist({ channelId: channel.channelId, name: channel.title })}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                <User size={15} aria-hidden="true" />
                View artist profile
              </button>
            </div>

            {relatedSearches.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                  Related searches
                </span>
                {relatedSearches.map((relatedQuery) => (
                  <button
                    key={relatedQuery}
                    type="button"
                    onClick={() => onOpenSearch(relatedQuery)}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-semibold text-zinc-300 transition-colors hover:border-fuchsia-500/40 hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                  >
                    <Search size={11} className="shrink-0 text-zinc-500" aria-hidden="true" />
                    <span className="truncate">{relatedQuery}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <ResultsGrid
        songs={songs}
        currentSongId={currentSongId}
        isPlaying={isPlaying}
        likedSongs={likedSongs}
        onPlaySong={onPlaySong}
        onToggleLike={onToggleLike}
        onAddToQueue={onAddToQueue}
        onPlayNext={onPlayNext}
        onAddToPlaylist={onAddToPlaylist}
        onOpenArtist={(song) => onOpenArtist({ channelId: song.channelId || channel.channelId, name: song.channel || channel.title })}
        showDates
        emptyTitle="No uploads in this collection"
        emptyMessage="YouTube did not return any public uploads for this channel collection."
        skeletonCount={4}
      />
    </div>
  );
}
