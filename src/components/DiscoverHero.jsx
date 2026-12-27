import { Pause, Play, Shuffle } from 'lucide-react';
import Thumbnail from './Thumbnail.jsx';
import { decodeHtmlEntities, formatDuration } from '../lib/format.js';

export default function DiscoverHero({
  categoryLabel,
  categoryDescription,
  songs = [],
  isLoading = false,
  currentSongId,
  isPlaying = false,
  onPlaySong,
  onPlayAll,
  onShuffle,
  onOpenArtist,
}) {
  const leadSong = songs[0] || null;
  const collageSongs = songs.slice(0, 4);
  const leadTitle = leadSong ? decodeHtmlEntities(leadSong.title || '') : '';
  const leadChannel = leadSong ? decodeHtmlEntities(leadSong.channel || '') : '';
  const leadDuration = leadSong ? formatDuration(leadSong.durationSeconds) : '';
  const isLeadSelected = Boolean(leadSong && currentSongId === leadSong.videoId);
  const isLeadPlaying = isLeadSelected && isPlaying;

  if (isLoading && !leadSong) {
    return (
      <section
        aria-label="Loading featured music"
        className="relative mb-10 overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0b0b0f] p-6 sm:p-8 lg:p-10"
      >
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-10">
          <div className="space-y-4">
            <div className="h-3 w-28 animate-pulse rounded-full bg-white/[0.07]" />
            <div className="h-10 w-4/5 animate-pulse rounded-xl bg-white/[0.07]" />
            <div className="h-10 w-3/5 animate-pulse rounded-xl bg-white/[0.06]" />
            <div className="h-4 w-2/3 animate-pulse rounded-full bg-white/[0.05]" />
            <div className="flex gap-2.5 pt-2">
              <div className="h-10 w-28 animate-pulse rounded-full bg-white/[0.1]" />
              <div className="h-10 w-28 animate-pulse rounded-full bg-white/[0.06]" />
            </div>
          </div>
          <div className="hidden grid-cols-4 gap-3 lg:grid" aria-hidden="true">
            <div className="aspect-[3/4] -translate-y-2 animate-pulse rounded-2xl bg-white/[0.06]" />
            <div className="aspect-[3/4] translate-y-3 animate-pulse rounded-2xl bg-white/[0.05]" />
            <div className="aspect-[3/4] -translate-y-4 animate-pulse rounded-2xl bg-white/[0.06]" />
            <div className="aspect-[3/4] translate-y-2 animate-pulse rounded-2xl bg-white/[0.05]" />
          </div>
        </div>
      </section>
    );
  }

  if (!leadSong) return null;

  return (
    <section
      aria-label={`Featured in ${categoryLabel}`}
      className="relative mb-10 overflow-hidden rounded-3xl border border-white/[0.09] bg-[#0b0b0f] p-5 sm:p-8 lg:p-10 animate-fade-in"
    >
      {/* Subtle blurred ambient backdrop derived from the real lead artwork */}
      {leadSong.thumbnail && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
          <img
            src={leadSong.thumbnail}
            alt=""
            className="h-full w-full scale-110 object-cover opacity-[0.22] blur-[56px] saturate-150"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08080b]/95 via-[#08080b]/80 to-[#08080b]/55" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#08080b]/90 via-transparent to-[#08080b]/40" />
        </div>
      )}

      <div className="relative z-10 grid grid-cols-1 items-center gap-7 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-10">
        {/* Left editorial typography & real playback actions */}
        <div className="min-w-0">
          <p className="mb-3 inline-flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.22em] text-zinc-300">
            <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-500" aria-hidden="true" />
            <span>{categoryLabel}</span>
            {leadDuration && (
              <span className="font-semibold tabular-nums text-zinc-500">· {leadDuration}</span>
            )}
          </p>

          <h2 className="line-clamp-2 text-2xl font-black leading-[1.06] tracking-[-0.035em] text-white sm:text-4xl lg:text-[2.85rem]">
            {leadTitle}
          </h2>

          {leadChannel && (
            <p className="mt-2.5 text-xs font-bold uppercase tracking-[0.18em] text-zinc-300">
              {onOpenArtist ? (
                <button
                  type="button"
                  onClick={() => onOpenArtist(leadSong)}
                  className="max-w-full truncate rounded text-left transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  {leadChannel}
                </button>
              ) : (
                leadChannel
              )}
            </p>
          )}

          {categoryDescription && (
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-zinc-400">
              {categoryDescription}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onPlaySong?.(leadSong, songs)}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-zinc-950 transition-transform duration-150 hover:scale-[1.03] hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 active:scale-95"
            >
              {isLeadPlaying ? (
                <Pause size={15} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={15} fill="currentColor" aria-hidden="true" />
              )}
              {isLeadPlaying ? 'Pause' : 'Play now'}
            </button>
            <button
              type="button"
              onClick={() => onPlayAll?.(songs)}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-sm transition-colors hover:border-white/25 hover:bg-white/[0.12] focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Play all
            </button>
            <button
              type="button"
              onClick={() => onShuffle?.(songs)}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.1] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              <Shuffle size={15} aria-hidden="true" />
              Shuffle
            </button>
          </div>
        </div>

        {/* Right staggered editorial collage of real discovery artwork */}
        <div
          className="grid grid-cols-4 gap-2 sm:gap-3 lg:py-4"
          aria-label="Featured track artwork"
        >
          {collageSongs.map((song, idx) => {
            const title = decodeHtmlEntities(song.title || '');
            const active = currentSongId === song.videoId;
            const offsetClasses = [
              'lg:-translate-y-3',
              'lg:translate-y-4',
              'lg:-translate-y-5',
              'lg:translate-y-2',
            ][idx] || '';

            return (
              <button
                key={song.videoId}
                type="button"
                onClick={() => onPlaySong?.(song, songs)}
                aria-label={active && isPlaying ? `Pause ${title}` : `Play ${title}`}
                className={`group relative aspect-[3/4] overflow-hidden rounded-xl border bg-black shadow-[0_20px_50px_rgba(0,0,0,0.55)] transition-all duration-300 hover:-translate-y-1.5 hover:border-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 sm:rounded-2xl ${
                  active ? 'border-fuchsia-500/70' : 'border-white/[0.14]'
                } ${offsetClasses}`}
              >
                <Thumbnail
                  src={song.thumbnail}
                  alt={title}
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  className="h-full w-full transition-transform duration-500 group-hover:scale-105"
                  iconSize={20}
                />
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 flex items-center justify-center bg-black/45 transition-opacity duration-200 ${
                    active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                  }`}
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg sm:h-10 sm:w-10">
                    {active && isPlaying ? (
                      <Pause size={15} fill="currentColor" />
                    ) : (
                      <Play size={15} fill="currentColor" className="ml-0.5" />
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
