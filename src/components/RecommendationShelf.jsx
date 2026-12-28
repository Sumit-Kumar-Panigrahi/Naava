import SongCard from './SongCard.jsx';

export default function RecommendationShelf({
  id,
  title,
  description,
  badge = '',
  songs = [],
  currentSongId,
  isPlaying = false,
  likedSongs = {},
  onPlaySong,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onOpenArtist,
}) {
  if (!Array.isArray(songs) || songs.length === 0) return null;

  return (
    <section
      aria-labelledby={id}
      className="mb-10 animate-fade-in"
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          {badge && (
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-fuchsia-400">
              {badge}
            </p>
          )}
          <h2 id={id} className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl">
            {title}
          </h2>
          {description && (
            <p className="mt-1 text-xs font-medium text-zinc-500 sm:text-sm">
              {description}
            </p>
          )}
        </div>
        <span className="text-xs font-semibold tabular-nums text-zinc-500">
          {songs.length} {songs.length === 1 ? 'track' : 'tracks'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {songs.map((song, index) => (
          <SongCard
            key={song.videoId}
            song={song}
            isSelected={currentSongId === song.videoId}
            isPlaying={currentSongId === song.videoId && isPlaying}
            isLiked={Boolean(likedSongs?.[song.videoId])}
            onPlay={() => onPlaySong?.(song, songs)}
            onToggleLike={onToggleLike}
            onAddToQueue={onAddToQueue}
            onPlayNext={onPlayNext}
            onAddToPlaylist={onAddToPlaylist}
            onOpenArtist={onOpenArtist}
            animationDelay={Math.min(index, 8) * 40}
          />
        ))}
      </div>
    </section>
  );
}
