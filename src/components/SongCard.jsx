import { CalendarDays, CornerDownRight, Heart, ListPlus, Pause, Play } from 'lucide-react';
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
      className={`group glass-card relative flex flex-col rounded-3xl p-3 animate-scale-up ${
        isSelected
          ? 'border-fuchsia-500/60 bg-white/10 ring-1 ring-fuchsia-500/30'
          : ''
      }`}
      style={{ animationDelay: `${animationDelay}ms` }}
    >
      <button
        type="button"
        onClick={onPlay}
        aria-label={playLabel}
        className="block w-full rounded-2xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
      >
        <div className="relative aspect-video overflow-hidden rounded-2xl shadow-2xl">
          <Thumbnail
            src={song.thumbnail}
            alt={title}
            className="h-full w-full transition-transform duration-700 group-hover:scale-110"
            iconSize={32}
          />

          <div
            className={`absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px] transition-opacity duration-300 ${
              isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            <span className="flex h-14 w-14 translate-y-2 items-center justify-center rounded-full bg-fuchsia-600 shadow-xl shadow-fuchsia-600/40 transition-transform duration-300 group-hover:translate-y-0 group-focus-within:translate-y-0">
              {isSelected && isPlaying ? (
                <Pause className="h-6 w-6 fill-current text-white" aria-hidden="true" />
              ) : (
                <Play className="ml-1 h-6 w-6 fill-current text-white" aria-hidden="true" />
              )}
            </span>
          </div>

          {isSelected && (
            <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/75 px-2 py-1 text-[10px] font-black uppercase tracking-wider text-fuchsia-300 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" aria-hidden="true" />
              {isPlaying ? 'Playing' : 'Selected'}
            </span>
          )}

          {durationLabel && (
            <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
              {durationLabel}
            </span>
          )}
        </div>

        <div className="px-1 pb-1 pt-4">
          <h3
            className={`line-clamp-2 text-[15px] font-bold leading-snug transition-colors ${
              isSelected ? 'text-fuchsia-300' : 'text-white group-hover:text-fuchsia-400'
            }`}
          >
            {title}
          </h3>
          <p className="mt-1.5 truncate text-[10px] font-bold uppercase tracking-widest text-zinc-500">
            {channel || 'Unknown channel'}
          </p>
        </div>
      </button>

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
        </div>
      </div>
    </article>
  );
}
