import { useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  ListMusic,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  User,
  Users,
  Video,
  Clapperboard,
} from 'lucide-react';
import ResultsGrid from './ResultsGrid.jsx';
import Thumbnail from './Thumbnail.jsx';
import { useArtist } from '../hooks/useArtist.js';
import { formatPublishedDate } from '../lib/format.js';
import { buildRelatedSearches } from '../lib/searchExperience.js';

function formatCount(value) {
  if (!Number.isFinite(value)) return '';
  try {
    return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  } catch {
    return String(value);
  }
}

export default function ArtistPage({
  channelId = '',
  name = '',
  currentSongId,
  isPlaying,
  likedSongs,
  onBack,
  onPlaySong,
  onPlayAll,
  onShuffle,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenArtist,
  onOpenCollection,
  onOpenSearch,
}) {
  const { data, isLoading, error, retry } = useArtist({ channelId, name });
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  if (isLoading) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="animate-fade-in">
        <span className="sr-only">Loading artist profile...</span>
        <div className="glass-card mb-8 rounded-[32px] p-6 sm:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <div className="h-32 w-32 shrink-0 animate-pulse self-center rounded-full bg-white/[0.06] sm:self-start" />
            <div className="w-full space-y-3">
              <div className="h-3 w-32 animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-8 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
              <div className="h-3 w-1/2 animate-pulse rounded-full bg-white/[0.04]" />
              <div className="h-10 w-64 animate-pulse rounded-full bg-white/[0.04]" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="glass-card rounded-3xl p-3" aria-hidden="true">
              <div className="aspect-video animate-pulse rounded-2xl bg-white/[0.06]" />
              <div className="space-y-2 px-1 pb-2 pt-4">
                <div className="h-4 w-10/12 animate-pulse rounded-full bg-white/[0.06]" />
                <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-white/[0.04]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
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
          <p className="text-xl font-bold tracking-tight text-zinc-200">Artist unavailable</p>
          <p className="mt-2 max-w-md text-sm font-medium text-zinc-400">
            {error || 'This artist profile could not be loaded from YouTube.'}
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/20 transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 active:scale-95"
          >
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </button>
        </div>
      </div>
    );
  }

  const { channel, tracks, collections } = data;
  const recentTracks = tracks.slice(0, 6);
  const relatedTracks = tracks.slice(6);
  const relatedSearches = buildRelatedSearches(channel.title, 4);
  const channelDescription = channel.description || '';
  const joinedLabel = formatPublishedDate(channel.publishedAt);
  const songGridShared = {
    currentSongId,
    isPlaying,
    likedSongs,
    onToggleLike,
    onAddToQueue,
    onPlayNext,
    onAddToPlaylist,
    onOpenArtist,
  };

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
        {channel.thumbnail && (
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
            <img src={channel.thumbnail} alt="" className="h-full w-full scale-110 object-cover opacity-[0.16] blur-[54px] saturate-150" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#09090d]/95 via-[#09090d]/85 to-[#09090d]/60" />
          </div>
        )}
        <div className="relative z-10 flex flex-col gap-6 md:flex-row md:items-start">
          <Thumbnail
            src={channel.thumbnail}
            alt={`${channel.title} channel artwork`}
            className="mx-auto h-32 w-32 shrink-0 rounded-full border border-white/10 shadow-2xl md:mx-0 md:h-40 md:w-40"
            iconSize={44}
          />

          <div className="min-w-0 flex-1">
            <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[4px] text-fuchsia-400">
              <Clapperboard size={14} aria-hidden="true" />
              Artist profile · YouTube channel
            </p>
            <h1 className="break-words text-3xl font-black leading-tight tracking-tighter text-white sm:text-4xl">
              {channel.title}
            </h1>
            {channel.customUrl && (
              <p className="mt-1 text-xs font-semibold text-zinc-500">YouTube handle: {channel.customUrl}</p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-semibold text-zinc-400">
              {channel.subscriberCount !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <Users size={13} aria-hidden="true" />
                  {formatCount(channel.subscriberCount)} subscribers
                </span>
              )}
              {channel.videoCount !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <Video size={13} aria-hidden="true" />
                  {formatCount(channel.videoCount)} videos
                </span>
              )}
              {joinedLabel && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays size={13} aria-hidden="true" />
                  Joined {joinedLabel}
                </span>
              )}
            </div>

            {channelDescription ? (
              <div className="mt-4">
                <p
                  className={`max-w-2xl whitespace-pre-line break-words text-sm leading-relaxed text-zinc-400 ${
                    descriptionExpanded ? '' : 'line-clamp-4'
                  }`}
                >
                  {channelDescription}
                </p>
                {channelDescription.length > 220 && (
                  <button
                    type="button"
                    onClick={() => setDescriptionExpanded((value) => !value)}
                    className="mt-1.5 text-xs font-bold text-fuchsia-400 transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                  >
                    {descriptionExpanded ? 'Show less' : 'Show more'}
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-4 max-w-2xl text-sm italic text-zinc-500">
                This channel does not provide a public description on YouTube.
              </p>
            )}

            <p className="mt-3 max-w-2xl text-[11px] leading-relaxed text-zinc-600">
              Profile details and statistics are read from the public YouTube channel. Naava does not generate
              biographies or invent statistics.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPlayAll(tracks)}
                disabled={tracks.length === 0}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play size={16} fill="currentColor" aria-hidden="true" />
                Play uploads
              </button>
              <button
                type="button"
                onClick={() => onShuffle(tracks)}
                disabled={tracks.length === 0}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Shuffle size={15} aria-hidden="true" />
                Shuffle
              </button>
              <a
                href={channel.channelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                <ExternalLink size={15} aria-hidden="true" />
                Open on YouTube
              </a>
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

      <section className="mb-10" aria-label="Collections">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-2xl font-black tracking-tight text-white">Collections</h2>
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            Not official albums
          </span>
        </div>
        <p className="mb-4 max-w-3xl text-xs leading-relaxed text-zinc-500">
          Collections on Naava are built directly from this channel&apos;s public YouTube uploads. YouTube&apos;s public
          discovery data does not provide verified album releases here, so Naava does not label these as albums.
        </p>
        {collections.length === 0 ? (
          <div className="glass-card rounded-3xl px-6 py-10 text-center text-sm text-zinc-500">
            No public collections are available for this channel.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {collections.map((collection) => (
              <div key={collection.id} className="glass-card flex min-w-0 items-start gap-4 rounded-2xl p-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-fuchsia-600/25 via-zinc-900 to-violet-600/20 text-fuchsia-300">
                  <ListMusic size={30} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-black leading-tight text-white">{collection.title}</h3>
                  <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {collection.trackCount} {collection.trackCount === 1 ? 'video' : 'videos'} · Derived from
                    YouTube uploads
                  </p>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-zinc-500">
                    {collection.description}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenCollection({ channelId: channel.channelId, name: channel.title, collectionId: collection.id })}
                      className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                    >
                      Open collection
                    </button>
                    {collection.songs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onPlayAll(collection.songs)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-bold text-zinc-300 transition-colors hover:bg-white/5 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                      >
                        <Play size={12} aria-hidden="true" />
                        Play collection
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mb-10" aria-label="Recent uploads">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-black tracking-tight text-white">Recent uploads</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Latest public videos from this YouTube channel, newest first.
            </p>
          </div>
          {data.availableUploads !== null && data.availableUploads > tracks.length && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
              Showing {tracks.length} of {data.availableUploads} uploads
            </span>
          )}
        </div>
        <ResultsGrid
          {...songGridShared}
          songs={recentTracks}
          onPlaySong={onPlaySong}
          showDates
          emptyTitle="No public uploads found"
          emptyMessage="YouTube did not return any public uploads for this channel."
          emptyHint="Try opening the channel on YouTube to see whether uploads are public."
          skeletonCount={4}
        />
      </section>

      {relatedTracks.length > 0 && (
        <section aria-label="Related tracks">
          <div className="mb-4">
            <h2 className="text-2xl font-black tracking-tight text-white">Related tracks</h2>
            <p className="mt-1 max-w-3xl text-xs text-zinc-500">
              More uploads from this same YouTube channel. These are surfaced from the channel&apos;s public uploads,
              not from invented collaborations or unofficial discography data.
            </p>
          </div>
          <ResultsGrid
            {...songGridShared}
            songs={relatedTracks}
            onPlaySong={onPlaySong}
            showDates
            skeletonCount={4}
          />
        </section>
      )}
    </div>
  );
}
