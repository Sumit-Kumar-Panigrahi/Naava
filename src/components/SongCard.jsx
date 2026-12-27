import { CalendarDays, CornerDownRight, Heart, ListMusic, ListPlus, Pause, Play } from 'lucide-react';
import { decodeHtmlEntities, formatDuration, formatPublishedDate } from '../lib/format.js';
import Thumbnail from './Thumbnail.jsx';

export default function SongCard({
  song,
  isSelected,
  isPlaying,
  isLiked,
  onPlay,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenArtist,
  showDate = false,
  animationDelay = 0,
}) {
  const title = decodeHtmlEntities(song.title || '');
  const channel = decodeHtmlEntities(song.channel || '');
  const durationLabel = formatDuration(song.durationSeconds);
  const publishedLabel = showDate ? formatPublishedDate(song.publishedAt) : '';
  const playLabel = isSelected && isPlaying ? `Pause ${title}` : `Play ${title}${channel ? ` by ${channel}` : ''}`;

  return (
    <article
      className={`group glass-card relative flex flex-col rounded-2xl p-2.5 animate-scale-up ${
        isSelected
          ? 'border-fuchsia-500/50 bg-white/[0.06]'
          : ''
      }`}
      style={{ animationDelay: `${animationDelay}ms` }}
    >
      <button
        type="button"
        onClick={onPlay}
        aria-label={playLabel}
        className="block w-full rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
      >
        <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
          <Thumbnail
            src={song.thumbnail}
            alt={title}
            className="h-full w-full transition-transform duration-500 group-hover:scale-105"
            iconSize={30}
          />

          <div
            className={`absolute inset-0 flex items-center justify-center bg-black/40 transition-opacity duration-200 ${
              isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            <span className="flex h-12 w-12 translate-y-1.5 items-center justify-center rounded-full bg-white text-zinc-950 shadow-xl transition-transform duration-200 group-hover:translate-y-0 group-focus-within:translate-y-0">
              {isSelected && isPlaying ? (
                <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
              )}
            </span>
          </div>

          {isSelected && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-fuchsia-300 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" aria-hidden="true" />
              {isPlaying ? 'Playing' : 'Selected'}
            </span>
          )}

          {durationLabel && (
            <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white backdrop-blur-sm">
              {durationLabel}
            </span>
          )}
        </div>

        <div className="px-1 pb-0.5 pt-3">
          {channel ? (
            <p className="mb-1 truncate text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">
              {channel}
            </p>
          ) : null}
          <h3
            className={`line-clamp-2 text-[14.5px] font-bold leading-snug tracking-[-0.01em] transition-colors ${
              isSelected ? 'text-fuchsia-300' : 'text-zinc-100 group-hover:text-white'
            }`}
          >
            {title}
          </h3>
        </div>
      </button>

      {channel ? (
        <button
          type="button"
          onClick={() => onOpenArtist?.(song)}
          disabled={!onOpenArtist}
          aria-label={`Open artist profile for ${channel}`}
          title="Open artist profile"
          className="mx-1 mt-1 block w-fit max-w-[calc(100%-0.5rem)] truncate rounded-md text-left text-[11px] font-medium text-zinc-500 transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-default disabled:hover:text-zinc-500"
        >
          View artist
        </button>
      ) : (
        <p className="mx-1 mt-1 truncate text-[11px] font-medium text-zinc-600">
          Unknown channel
        </p>
      )}

      <div className="mt-2 flex min-h-8 items-center justify-between gap-2 px-1">
        <div className="min-w-0 truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          {publishedLabel ? (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays size={12} aria-hidden="true" />
              {publishedLabel}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onPlayNext(song)}
            title="Play next"
            aria-label={`Play ${title} next`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90"
          >
            <CornerDownRight size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onAddToQueue(song)}
            title="Add to queue"
            aria-label={`Add ${title} to queue`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90"
          >
            <ListPlus size={16} aria-hidden="true" />
          </button>
          {onAddToPlaylist && (
            <button
              type="button"
              onClick={() => onAddToPlaylist(song)}
              title="Add to playlist"
              aria-label={`Add ${title} to playlist`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition-all hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90"
            >
              <ListMusic size={16} aria-hidden="true" />
            </button>
          )}
          {onToggleLike && (
            <button
              type="button"
              onClick={() => onToggleLike(song)}
              title={isLiked ? 'Remove from liked songs' : 'Add to liked songs'}
              aria-label={isLiked ? `Remove ${title} from liked songs` : `Add ${title} to liked songs`}
              aria-pressed={Boolean(isLiked)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90"
            >
              <Heart
                size={17}
                aria-hidden="true"
                className={
                  isLiked
                    ? 'fill-fuchsia-500 text-fuchsia-500 drop-shadow-[0_0_10px_rgba(217,70,239,0.5)]'
                    : 'text-zinc-500 hover:text-white'
                }
              />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
