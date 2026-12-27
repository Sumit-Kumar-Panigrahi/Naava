import { Radio, RefreshCw, WifiOff } from 'lucide-react';
import SongCard from './SongCard.jsx';

function SkeletonCard() {
  return (
    <div className="glass-card rounded-2xl p-2.5" aria-hidden="true">
      <div className="aspect-video animate-pulse rounded-xl bg-white/[0.06]" />
      <div className="space-y-2 px-1 pb-2 pt-3">
        <div className="h-3.5 w-11/12 animate-pulse rounded-full bg-white/[0.06]" />
        <div className="h-3.5 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
        <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-white/[0.04]" />
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 px-1">
        <div className="h-7 w-7 animate-pulse rounded-full bg-white/[0.04]" />
        <div className="h-7 w-7 animate-pulse rounded-full bg-white/[0.04]" />
        <div className="h-7 w-7 animate-pulse rounded-full bg-white/[0.04]" />
      </div>
    </div>
  );
}

export default function ResultsGrid({
  songs,
  isLoading,
  error,
  onRetry,
  currentSongId,
  isPlaying,
  likedSongs,
  onPlaySong,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenArtist,
  showDates = false,
  emptyTitle,
  emptyMessage,
  emptyHint,
  skeletonCount = 10,
}) {
  const gridClasses = 'grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5';

  if (isLoading) {
    return (
      <div role="status" aria-live="polite" className={gridClasses} aria-busy="true">
        <span className="sr-only">Loading music...</span>
        {Array.from({ length: skeletonCount }, (_, index) => (
          <SkeletonCard key={index} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="glass-card col-span-full flex flex-col items-center justify-center rounded-3xl px-6 py-24 text-center animate-fade-in"
      >
        <WifiOff size={56} className="mb-5 text-zinc-600" aria-hidden="true" />
        <p className="text-xl font-bold tracking-tight text-zinc-200">Music unavailable</p>
        <p className="mt-2 max-w-md text-sm font-medium text-zinc-400">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
          >
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </button>
        )}
      </div>
    );
  }

  if (!songs.length) {
    return (
      <div className="col-span-full flex flex-col items-center justify-center px-6 py-24 text-center animate-fade-in">
        <Radio size={64} className="mb-4 text-zinc-700" aria-hidden="true" />
        <p className="text-xl font-bold tracking-tight text-zinc-300">{emptyTitle}</p>
        <p className="mt-1 max-w-md text-sm font-medium text-zinc-500">{emptyMessage}</p>
        {emptyHint && <p className="mt-2 max-w-md text-xs font-medium text-zinc-600">{emptyHint}</p>}
      </div>
    );
  }

  return (
    <div className={gridClasses}>
      {songs.map((song, index) => (
        <SongCard
          key={song.videoId}
          song={song}
          isSelected={currentSongId === song.videoId}
          isPlaying={currentSongId === song.videoId && isPlaying}
          isLiked={Boolean(likedSongs?.[song.videoId])}
          onPlay={() => onPlaySong(song, songs)}
          onToggleLike={onToggleLike}
          onAddToQueue={onAddToQueue}
          onPlayNext={onPlayNext}
          onAddToPlaylist={onAddToPlaylist}
          onOpenArtist={onOpenArtist}
          showDate={showDates}
          animationDelay={Math.min(index, 10) * 45}
        />
      ))}
    </div>
  );
}
