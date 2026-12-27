import { useEffect } from 'react';
import { Heart, ListMusic, Play, Trash2, X } from 'lucide-react';
import { decodeHtmlEntities, formatDuration } from '../lib/format.js';
import Thumbnail from './Thumbnail.jsx';

export default function QueuePanel({
  open,
  onClose,
  queue,
  currentIndex,
  currentSong,
  upcoming,
  isPlaying,
  likedSongs = {},
  onPlayIndex,
  onRemove,
  onClear,
  onToggleLike,
  onOpenArtist,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const currentTitle = currentSong ? decodeHtmlEntities(currentSong.title || '') : '';
  const currentChannel = currentSong ? decodeHtmlEntities(currentSong.channel || '') : '';

  return (
    <div className="fixed inset-0 z-[130]">
      <div
        className="absolute inset-0 bg-black/65 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Playback queue"
        className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col border-l border-white/[0.1] bg-[#0b0b0f]/98 shadow-[-24px_0_72px_rgba(0,0,0,0.7)] backdrop-blur-xl animate-fade-in"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/5 px-5 py-5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-tr from-fuchsia-600/25 to-violet-600/25 text-fuchsia-300">
              <ListMusic size={20} aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight text-white">Playback Queue</h2>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {queue.length} {queue.length === 1 ? 'track' : 'tracks'} in queue
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {currentSong ? (
            <section aria-label="Now playing" className="mb-7">
              <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-fuchsia-400">Now Playing</p>
              <div className="flex items-center gap-3 rounded-2xl border border-fuchsia-500/25 bg-fuchsia-500/[0.07] p-3">
                <Thumbnail
                  src={currentSong.thumbnail}
                  alt={currentTitle}
                  className="h-14 w-20 shrink-0 rounded-xl border border-white/10"
                  iconSize={20}
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-bold leading-snug text-white">{currentTitle}</p>
                  <p className="mt-1 truncate text-[10px] font-bold uppercase tracking-wider text-fuchsia-400/80">
                    {currentSong && onOpenArtist && currentChannel ? (
                      <button
                        type="button"
                        onClick={() => onOpenArtist(currentSong)}
                        aria-label={`Open artist profile for ${currentChannel}`}
                        className="max-w-full truncate rounded text-left transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                      >
                        {currentChannel}
                      </button>
                    ) : (
                      currentChannel || 'Unknown channel'
                    )}
                  </p>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fuchsia-500/15 text-fuchsia-300" aria-label={isPlaying ? 'Playing' : 'Paused'}>
                  {isPlaying ? (
                    <span className="flex items-end gap-0.5" aria-hidden="true">
                      <span className="h-2 w-0.5 animate-pulse rounded-full bg-current" />
                      <span className="h-3.5 w-0.5 animate-pulse rounded-full bg-current" />
                      <span className="h-2.5 w-0.5 animate-pulse rounded-full bg-current" />
                    </span>
                  ) : (
                    <Play size={14} className="ml-0.5 fill-current" aria-hidden="true" />
                  )}
                </span>
                {onToggleLike && (
                  <button
                    type="button"
                    onClick={() => onToggleLike(currentSong)}
                    aria-label={likedSongs[currentSong.videoId] ? 'Remove from liked songs' : 'Add to liked songs'}
                    aria-pressed={Boolean(likedSongs[currentSong.videoId])}
                    title={likedSongs[currentSong.videoId] ? 'Remove from liked songs' : 'Add to liked songs'}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                  >
                    <Heart
                      size={16}
                      aria-hidden="true"
                      className={likedSongs[currentSong.videoId] ? 'fill-fuchsia-500 text-fuchsia-500' : ''}
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemove(currentIndex)}
                  aria-label={`Remove ${currentTitle} from queue`}
                  title="Remove current track from queue"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </section>
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center text-zinc-500">
              <ListMusic size={48} className="mb-4 text-zinc-700" aria-hidden="true" />
              <p className="text-base font-bold text-zinc-300">Your queue is empty</p>
              <p className="mt-1 text-sm text-zinc-500">Play a song or add tracks to start building your queue.</p>
            </div>
          )}

          {currentSong && (
            <section aria-label="Up next">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                  Up Next {upcoming.length > 0 ? `· ${upcoming.length}` : ''}
                </p>
              </div>

              {upcoming.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
                  <p className="text-sm font-semibold text-zinc-400">Nothing queued next</p>
                  <p className="mt-1 text-xs text-zinc-600">Use the add or play-next actions on any song card.</p>
                </div>
              ) : (
                <ol className="space-y-2">
                  {upcoming.map(({ song, queueIndex }) => {
                    const title = decodeHtmlEntities(song.title || '');
                    const channel = decodeHtmlEntities(song.channel || '');
                    const durationLabel = formatDuration(song.durationSeconds);
                    return (
                      <li
                        key={`${song.videoId}-${queueIndex}`}
                        className="group flex items-center gap-2 rounded-2xl border border-white/5 bg-white/[0.02] p-2 transition-colors hover:border-white/10 hover:bg-white/[0.05]"
                      >
                        <button
                          type="button"
                          onClick={() => onPlayIndex(queueIndex)}
                          aria-label={`Play ${title} now`}
                          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                        >
                          <div className="relative shrink-0">
                            <Thumbnail
                              src={song.thumbnail}
                              alt={title}
                              className="h-11 w-16 rounded-lg border border-white/10"
                              iconSize={16}
                            />
                            <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <Play size={15} className="ml-0.5 fill-white text-white" aria-hidden="true" />
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-1 text-sm font-bold text-zinc-100">{title}</p>
                            <p className="mt-0.5 flex items-center gap-2 truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              <span className="truncate">{channel || 'Unknown channel'}</span>
                              {durationLabel && <span className="shrink-0 text-zinc-600">{durationLabel}</span>}
                            </p>
                          </div>
                        </button>
                        {onToggleLike && (
                          <button
                            type="button"
                            onClick={() => onToggleLike(song)}
                            aria-label={likedSongs[song.videoId] ? `Remove ${title} from liked songs` : `Add ${title} to liked songs`}
                            aria-pressed={Boolean(likedSongs[song.videoId])}
                            title={likedSongs[song.videoId] ? 'Remove from liked songs' : 'Add to liked songs'}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                          >
                            <Heart
                              size={15}
                              aria-hidden="true"
                              className={likedSongs[song.videoId] ? 'fill-fuchsia-500 text-fuchsia-500' : ''}
                            />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemove(queueIndex)}
                          aria-label={`Remove ${title} from queue`}
                          title="Remove from queue"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                        >
                          <X size={15} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          )}
        </div>

        <div className="shrink-0 border-t border-white/5 p-4 sm:px-6">
          <button
            type="button"
            onClick={onClear}
            disabled={queue.length === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm font-bold text-zinc-300 transition-colors hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:bg-white/[0.03] disabled:hover:text-zinc-300"
          >
            <Trash2 size={16} aria-hidden="true" />
            Clear queue
          </button>
        </div>
      </aside>
    </div>
  );
}
