import {
  AlertCircle,
  ChevronDown,
  Disc,
  Heart,
  ListMusic,
  LoaderCircle,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { decodeHtmlEntities, formatPlaybackTime } from '../lib/format.js';
import Thumbnail from './Thumbnail.jsx';

function rangeBackground(percent) {
  const safePercent = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return `linear-gradient(to right, #d946ef 0%, #8b5cf6 ${safePercent}%, rgba(255,255,255,0.12) ${safePercent}%, rgba(255,255,255,0.12) 100%)`;
}

const controlButtonClass =
  'inline-flex items-center justify-center rounded-full transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90 disabled:cursor-not-allowed disabled:opacity-40';

export default function Player({
  player,
  isExpanded,
  onCloseExpanded,
  onOpenExpanded,
  onOpenQueue,
  isMiniVisible,
  onDismissMini,
  likedSongs = {},
  onToggleLike,
  onOpenArtist,
}) {
  const {
    hostRef,
    queue,
    currentSong,
    shuffle,
    repeat,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    volume,
    muted,
    playbackError,
    togglePlay,
    next,
    previous,
    toggleShuffle,
    cycleRepeat,
    seekTo,
    changeVolume,
    toggleMute,
    retry,
  } = player;

  const overlayOpen = Boolean(isExpanded && currentSong);
  const title = currentSong ? decodeHtmlEntities(currentSong.title || '') : '';
  const channel = currentSong ? decodeHtmlEntities(currentSong.channel || '') : '';
  const isLiked = Boolean(currentSong && likedSongs[currentSong.videoId]);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeTime = Math.max(0, Math.min(Number.isFinite(currentTime) ? currentTime : 0, safeDuration || Infinity));
  const progressPercent = safeDuration > 0 ? (safeTime / safeDuration) * 100 : 0;
  const repeatLabel = repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat all' : 'Repeat one';

  const handleRepeat = () => cycleRepeat();

  return (
    <>
      {/* Expanded player stays mounted so the YouTube iframe is never recreated while navigating. */}
      <div
        className={`player-expanded fixed inset-0 z-[100] glass-panel flex flex-col overflow-y-auto overflow-x-hidden bg-[#070707]/95 transition-all duration-700 ease-in-out ${
          overlayOpen ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
        aria-hidden={!overlayOpen}
        inert={!overlayOpen ? true : undefined}
      >
        <div className="player-top z-10 flex shrink-0 items-center justify-between p-4 md:p-6">
          <button
            type="button"
            onClick={onCloseExpanded}
            aria-label="Minimize player"
            title="Minimize player"
            className="player-top-button flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/5 text-white transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-95 md:h-14 md:w-14"
          >
            <ChevronDown size={24} aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1 px-4 text-center">
            <p className="player-top-eyebrow mb-1 truncate text-[10px] font-black uppercase tracking-[6px] text-fuchsia-500 md:mb-2">
              Now Playing
            </p>
            <h2 className="player-top-title truncate text-lg font-black text-glow md:text-2xl">{title}</h2>
          </div>

          <button
            type="button"
            onClick={onOpenQueue}
            aria-label={`Open playback queue, ${queue.length} ${queue.length === 1 ? 'track' : 'tracks'}`}
            aria-haspopup="dialog"
            title="Open queue"
            className="player-top-button relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-95 md:h-14 md:w-14"
          >
            <ListMusic size={22} aria-hidden="true" />
            {queue.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-fuchsia-600 px-1 text-[10px] font-black text-white">
                {queue.length}
              </span>
            )}
          </button>
        </div>

        <div className="player-stage-area relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-4 md:p-8">
          <div className="pointer-events-none absolute inset-0 z-0">
            <div className="absolute left-1/2 top-1/2 aspect-video w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full bg-fuchsia-600/10 blur-[120px]" />
          </div>

          <div className="player-stage relative z-10 aspect-video max-h-full w-full max-w-5xl overflow-hidden rounded-2xl border border-white/5 bg-black shadow-[0_0_100px_rgba(0,0,0,0.5)] sm:rounded-3xl">
            <div ref={hostRef} className="player-host absolute inset-0 h-full w-full" />

            {isLoading && currentSong && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55 text-sm font-semibold text-zinc-200 backdrop-blur-sm">
                <LoaderCircle size={30} className="animate-spin text-fuchsia-400" aria-hidden="true" />
                <span>Loading player...</span>
              </div>
            )}

            {playbackError && currentSong && (
              <div
                role="alert"
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center backdrop-blur-sm"
              >
                <AlertCircle size={32} className="text-fuchsia-400" aria-hidden="true" />
                <p className="max-w-md text-sm font-semibold text-zinc-200">{playbackError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={retry}
                    className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 to-violet-600 px-4 py-2 text-xs font-bold text-white transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={next}
                    className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
                  >
                    <SkipForward size={14} aria-hidden="true" />
                    Next track
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="player-footer relative z-20 w-full shrink-0 border-t border-white/5 glass-panel px-4 pb-5 pt-4 sm:px-6 md:px-12 md:pb-8">
          <div className="player-footer-inner mx-auto w-full max-w-5xl">
            <div className="player-title-row mb-5 flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h2 className="player-title mb-1 line-clamp-2 text-xl font-black leading-tight text-glow md:text-3xl">{title}</h2>
                <p className="player-channel truncate text-[11px] font-black uppercase tracking-[3px] text-fuchsia-500 md:text-sm">
                  {channel && onOpenArtist && currentSong ? (
                    <button
                      type="button"
                      onClick={() => onOpenArtist(currentSong)}
                      aria-label={`Open artist profile for ${channel}`}
                      className="max-w-full truncate rounded text-left transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                    >
                      {channel}
                    </button>
                  ) : (
                    channel
                  )}
                </p>
              </div>
              {onToggleLike && (
                <button
                  type="button"
                  onClick={() => currentSong && onToggleLike(currentSong)}
                  disabled={!currentSong}
                  aria-label={isLiked ? 'Remove from liked songs' : 'Add to liked songs'}
                  aria-pressed={isLiked}
                  className="player-like-button shrink-0 rounded-full p-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:opacity-40"
                >
                  <Heart
                    size={30}
                    aria-hidden="true"
                    className={`transition-all duration-300 ${
                      isLiked
                        ? 'fill-fuchsia-500 text-fuchsia-500 drop-shadow-[0_0_15px_rgba(217,70,239,0.6)]'
                        : 'text-zinc-500 hover:text-white'
                    }`}
                  />
                </button>
              )}
            </div>

            <div className="player-progress-row mb-5 flex items-center gap-3">
              <span className="player-time w-10 shrink-0 text-right text-[11px] font-semibold tabular-nums text-zinc-400">
                {formatPlaybackTime(safeTime)}
              </span>
              <input
                type="range"
                min="0"
                max={safeDuration || 1}
                step="0.5"
                value={safeDuration > 0 ? safeTime : 0}
                onChange={(event) => seekTo(Number(event.target.value))}
                disabled={!safeDuration}
                aria-label="Seek playback position"
                className="player-seek h-1.5 min-w-0 flex-1 rounded-full"
                style={{ background: rangeBackground(progressPercent) }}
              />
              <span className="player-time w-10 shrink-0 text-[11px] font-semibold tabular-nums text-zinc-400">
                {safeDuration > 0 ? formatPlaybackTime(safeDuration) : '--:--'}
              </span>
            </div>

            <div className="player-controls-row mb-5 flex items-center justify-center gap-6 md:gap-10">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label={shuffle ? 'Turn shuffle off' : 'Turn shuffle on'}
                aria-pressed={shuffle}
                title={shuffle ? 'Shuffle on' : 'Shuffle off'}
                className={`${controlButtonClass} player-transport-button relative h-10 w-10 ${
                  shuffle ? 'bg-fuchsia-500/15 text-fuchsia-400' : 'text-zinc-500 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Shuffle size={20} aria-hidden="true" />
                {shuffle && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-fuchsia-400" aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={previous}
                aria-label="Previous song"
                title="Previous"
                className={`${controlButtonClass} player-transport-button h-11 w-11 text-zinc-300 hover:bg-white/5 hover:text-white`}
              >
                <SkipBack size={28} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                disabled={!currentSong}
                className="player-play-button flex h-16 w-16 items-center justify-center rounded-full bg-white text-black shadow-2xl transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-95 md:h-20 md:w-20"
              >
                {isPlaying ? (
                  <Pause size={28} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Play size={28} fill="currentColor" className="ml-1" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={next}
                aria-label="Next song"
                title="Next"
                className={`${controlButtonClass} player-transport-button h-11 w-11 text-zinc-300 hover:bg-white/5 hover:text-white`}
              >
                <SkipForward size={28} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleRepeat}
                aria-label={`${repeatLabel}. Activate to change repeat mode`}
                aria-pressed={repeat !== 'off'}
                title={repeatLabel}
                className={`${controlButtonClass} player-transport-button relative h-10 w-10 ${
                  repeat !== 'off'
                    ? 'bg-fuchsia-500/15 text-fuchsia-400'
                    : 'text-zinc-500 hover:bg-white/5 hover:text-white'
                }`}
              >
                {repeat === 'one' ? <Repeat1 size={20} aria-hidden="true" /> : <Repeat size={20} aria-hidden="true" />}
                {repeat !== 'off' && (
                  <span className="absolute bottom-1 h-1 w-1 rounded-full bg-fuchsia-400" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="player-volume-row flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                title={muted ? 'Unmute' : 'Mute'}
                className={`${controlButtonClass} player-mute-button h-9 w-9 text-zinc-400 hover:bg-white/5 hover:text-white`}
              >
                {muted ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
              </button>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={volume}
                onChange={(event) => changeVolume(event.target.value)}
                aria-label="Volume"
                className="player-volume-range h-1.5 w-full max-w-xs rounded-full"
                style={{ background: rangeBackground(volume) }}
              />
              <span className="player-volume-label w-10 text-[10px] font-bold tabular-nums text-zinc-500">
                {muted ? 'Mute' : `${volume}%`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Mini player */}
      {!overlayOpen && currentSong && isMiniVisible && (
        <div className="mini-player-shell">
          <div
            role="region"
            aria-label="Mini player"
            className="mini-player-card relative flex w-full items-center justify-between gap-1.5 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0b0b0f]/95 px-2 py-2 shadow-[0_18px_50px_rgba(0,0,0,0.72)] backdrop-blur-xl sm:gap-3 sm:rounded-[1.35rem] sm:px-3 sm:py-2.5"
          >
            <div
              className="absolute left-0 top-0 h-0.5 rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-[width] duration-500"
              style={{ width: `${progressPercent}%` }}
              role="progressbar"
              aria-label="Playback progress"
              aria-valuemin={0}
              aria-valuemax={safeDuration > 0 ? Math.round(safeDuration) : 100}
              aria-valuenow={safeDuration > 0 ? Math.round(safeTime) : 0}
            />

            <button
              type="button"
              onClick={onOpenExpanded}
              aria-label={`Open full player for ${title}`}
              className="group flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 sm:gap-3.5 sm:rounded-2xl"
            >
              <div className="relative shrink-0">
                <Thumbnail
                  src={currentSong.thumbnail}
                  alt={title}
                  className="h-11 w-11 rounded-xl border border-white/10 sm:h-12 sm:w-12 sm:rounded-2xl"
                  iconSize={18}
                />
                <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 sm:rounded-2xl">
                  <Maximize2 size={16} className="text-white" aria-hidden="true" />
                </span>
              </div>
              <div className="min-w-0 flex-1 pr-0.5">
                <h4 className="mb-0.5 line-clamp-1 text-xs font-bold text-white sm:mb-1 sm:text-sm">{title}</h4>
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="truncate text-[9px] font-black uppercase leading-none tracking-[1.5px] text-fuchsia-500 sm:text-[10px] sm:tracking-[2px]">
                    {channel || 'Unknown artist'}
                  </span>
                  <Disc
                    size={12}
                    className={`shrink-0 text-zinc-500 ${isPlaying ? 'animate-[spin_4s_linear_infinite]' : ''}`}
                    aria-hidden="true"
                  />
                  <Maximize2
                    size={12}
                    className="ml-auto hidden shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-300 sm:block"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-0.5 pr-0.5 sm:gap-1.5 sm:pr-1">
              {onToggleLike && (
                <button
                  type="button"
                  onClick={() => onToggleLike(currentSong)}
                  aria-label={isLiked ? 'Remove from liked songs' : 'Add to liked songs'}
                  aria-pressed={isLiked}
                  className="hidden h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 sm:inline-flex md:hidden xl:inline-flex"
                >
                  <Heart
                    size={18}
                    aria-hidden="true"
                    className={isLiked ? 'fill-fuchsia-500 text-fuchsia-500' : 'text-zinc-500 hover:text-white'}
                  />
                </button>
              )}

              <div className="flex items-center gap-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-1 py-1 sm:gap-1 sm:px-1.5">
                <button
                  type="button"
                  onClick={previous}
                  aria-label="Previous song"
                  title="Previous"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90 sm:h-9 sm:w-9"
                >
                  <SkipBack size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black shadow-lg transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-95 sm:h-10 sm:w-10"
                >
                  {isPlaying ? (
                    <Pause size={18} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Play size={18} fill="currentColor" className="ml-0.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={next}
                  aria-label="Next song"
                  title="Next"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 active:scale-90 sm:h-9 sm:w-9"
                >
                  <SkipForward size={18} aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenQueue}
                aria-label={`Open playback queue, ${queue.length} ${queue.length === 1 ? 'track' : 'tracks'}`}
                aria-haspopup="dialog"
                title="Queue"
                className="hidden h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/5 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 sm:inline-flex"
              >
                <ListMusic size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onDismissMini}
                aria-label="Close mini player"
                title="Close mini player"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/5 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 sm:h-9 sm:w-9"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
