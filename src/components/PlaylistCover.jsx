import { Music2 } from 'lucide-react';
import Thumbnail from './Thumbnail.jsx';

export default function PlaylistCover({ playlist, className = '', iconSize = 28 }) {
  const songs = playlist?.songs || [];
  const coverSong = playlist?.coverVideoId
    ? songs.find((song) => song.videoId === playlist.coverVideoId)
    : null;
  const displaySongs = coverSong ? [coverSong] : songs.slice(0, 4);

  if (displaySongs.length === 0) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-fuchsia-600/30 via-violet-600/20 to-zinc-900 text-fuchsia-300 ${className}`}
        aria-hidden="true"
      >
        <Music2 size={iconSize} />
      </div>
    );
  }

  if (displaySongs.length === 1) {
    return (
      <div className={`overflow-hidden bg-zinc-900 ${className}`}>
        <Thumbnail
          src={displaySongs[0].thumbnail}
          alt={`${playlist.name} cover`}
          className="h-full w-full"
          iconSize={iconSize}
        />
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden bg-zinc-900 ${className}`} aria-hidden="true">
      {[0, 1, 2, 3].map((index) => {
        const song = displaySongs[index];
        return song ? (
          <Thumbnail
            key={song.videoId}
            src={song.thumbnail}
            alt=""
            className="h-full w-full"
            iconSize={14}
          />
        ) : (
          <div key={`empty-${index}`} className="h-full w-full bg-gradient-to-br from-fuchsia-600/20 to-violet-600/10" />
        );
      })}
    </div>
  );
}
