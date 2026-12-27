import { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  Heart,
  ListMusic,
  Pause,
  Pencil,
  Play,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import PlaylistCover from './PlaylistCover.jsx';
import Thumbnail from './Thumbnail.jsx';
import { decodeHtmlEntities, formatDuration, formatPublishedDate } from '../lib/format.js';

const iconButtonClass =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-500';

export default function PlaylistDetail({
  playlist,
  currentSongId,
  isPlaying,
  likedSongs,
  onBack,
  onPlaySong,
  onPlayAll,
  onShuffle,
  onToggleLike,
  onAddToPlaylist,
  onOpenArtist,
  onRemoveSong,
  onMoveSong,
  onEdit,
  onDelete,
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const songs = playlist.songs;
  const createdLabel = formatPublishedDate(playlist.createdAt);
  const updatedLabel = formatPublishedDate(playlist.updatedAt);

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
          <PlaylistCover
            playlist={playlist}
            className="h-40 w-40 shrink-0 self-center rounded-3xl border border-white/10 shadow-2xl md:self-start"
            iconSize={48}
          />

          <div className="min-w-0 flex-1">
            <p className="mb-2 text-[10px] font-black uppercase tracking-[4px] text-fuchsia-400">Playlist</p>
            <h1 className="break-words text-3xl font-black leading-tight tracking-tighter text-white sm:text-4xl">
              {playlist.name}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400">
              {playlist.description || 'No description added yet. Use Edit to add one.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-semibold text-zinc-500">
              <span>
                {songs.length} {songs.length === 1 ? 'song' : 'songs'}
              </span>
              {createdLabel && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays size={12} aria-hidden="true" />
                  Created {createdLabel}
                </span>
              )}
              {updatedLabel && updatedLabel !== createdLabel && <span>Updated {updatedLabel}</span>}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPlayAll(songs)}
                disabled={songs.length === 0}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Play size={16} fill="currentColor" aria-hidden="true" />
                Play all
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
                onClick={onEdit}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                <Pencil size={15} aria-hidden="true" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-2 rounded-full border border-red-400/20 bg-red-500/[0.06] px-4 py-2.5 text-sm font-bold text-red-200 transition-colors hover:bg-red-500/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
              >
                <Trash2 size={15} aria-hidden="true" />
                Delete
              </button>
            </div>
          </div>
        </div>
      </section>

      {confirmDelete && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Delete playlist confirmation"
          className="mb-6 flex flex-col gap-4 rounded-3xl border border-red-400/25 bg-red-500/[0.07] p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="text-sm font-bold text-white">Delete “{playlist.name}”?</p>
            <p className="mt-1 text-xs text-zinc-400">
              This removes the playlist from your library on this device. Songs in your Liked Songs are not affected.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-bold text-zinc-300 transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="rounded-full bg-red-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-red-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
            >
              Delete playlist
            </button>
          </div>
        </div>
      )}

      {songs.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-16 text-center">
          <ListMusic size={48} className="mb-4 text-zinc-700" aria-hidden="true" />
          <p className="text-lg font-bold text-zinc-300">This playlist is empty</p>
          <p className="mt-1 max-w-md text-sm text-zinc-500">
            Add songs with the “Add to playlist” button on any song card, queue item, or the Liked Songs page.
          </p>
        </div>
      ) : (
        <ol className="space-y-2" aria-label={`${playlist.name} songs`}>
          {songs.map((song, index) => {
            const title = decodeHtmlEntities(song.title || '');
            const channel = decodeHtmlEntities(song.channel || '');
            const duration = formatDuration(song.durationSeconds);
            const isSelected = currentSongId === song.videoId;
            const isLiked = Boolean(likedSongs?.[song.videoId]);
            return (
              <li
                key={song.videoId}
                className={`group flex min-w-0 items-center gap-2 rounded-2xl border p-2 transition-colors sm:gap-3 sm:p-3 ${
                  isSelected
                    ? 'border-fuchsia-500/40 bg-fuchsia-500/[0.07]'
                    : 'border-white/5 bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.05]'
                }`}
              >
                <span className="hidden w-6 shrink-0 text-center text-[11px] font-bold tabular-nums text-zinc-600 sm:block">
                  {index + 1}
                </span>
                <button
                  type="button"
                  onClick={() => onPlaySong(song, songs)}
                  aria-label={isSelected && isPlaying ? `Pause ${title}` : `Play ${title}${channel ? ` by ${channel}` : ''}`}
                  className="group/play relative shrink-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  <Thumbnail
                    src={song.thumbnail}
                    alt={title}
                    className="h-12 w-16 rounded-xl border border-white/10 sm:h-14 sm:w-20"
                    iconSize={18}
                  />
                  <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/45 opacity-0 transition-opacity group-hover/play:opacity-100 group-focus-visible/play:opacity-100">
                    {isSelected && isPlaying ? (
                      <Pause size={16} fill="white" className="text-white" aria-hidden="true" />
                    ) : (
                      <Play size={16} fill="white" className="ml-0.5 text-white" aria-hidden="true" />
                    )}
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <p className={`line-clamp-2 text-sm font-bold leading-snug ${isSelected ? 'text-fuchsia-300' : 'text-white'}`}>
                    {title}
                  </p>
                  <p className="mt-1 flex min-w-0 items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {channel && onOpenArtist ? (
                      <button
                        type="button"
                        onClick={() => onOpenArtist(song)}
                        aria-label={`Open artist profile for ${channel}`}
                        className="min-w-0 truncate rounded text-left transition-colors hover:text-fuchsia-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                      >
                        {channel}
                      </button>
                    ) : (
                      <span className="truncate">{channel || 'Unknown channel'}</span>
                    )}
                    {duration && <span className="shrink-0 text-zinc-600">{duration}</span>}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onMoveSong(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Move ${title} up`}
                    title="Move up"
                    className={iconButtonClass}
                  >
                    <ArrowUp size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveSong(index, index + 1)}
                    disabled={index === songs.length - 1}
                    aria-label={`Move ${title} down`}
                    title="Move down"
                    className={iconButtonClass}
                  >
                    <ArrowDown size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLike(song)}
                    aria-label={isLiked ? `Remove ${title} from liked songs` : `Add ${title} to liked songs`}
                    aria-pressed={isLiked}
                    title={isLiked ? 'Remove from liked songs' : 'Add to liked songs'}
                    className={iconButtonClass}
                  >
                    <Heart
                      size={16}
                      aria-hidden="true"
                      className={isLiked ? 'fill-fuchsia-500 text-fuchsia-500' : ''}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddToPlaylist(song)}
                    aria-label={`Add ${title} to playlist`}
                    title="Add to playlist"
                    className={iconButtonClass}
                  >
                    <ListMusic size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveSong(song.videoId)}
                    aria-label={`Remove ${title} from playlist`}
                    title="Remove from playlist"
                    className={`${iconButtonClass} hover:bg-red-500/10 hover:text-red-200`}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
