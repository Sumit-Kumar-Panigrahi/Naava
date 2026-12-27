import { CalendarDays, ListMusic, Pencil, Plus } from 'lucide-react';
import PlaylistCover from './PlaylistCover.jsx';
import { formatPublishedDate } from '../lib/format.js';

export default function PlaylistsView({ playlists, onOpenPlaylist, onCreatePlaylist, onEditPlaylist }) {
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-bold text-zinc-400">
          {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'} saved on this device
        </p>
        <button
          type="button"
          onClick={onCreatePlaylist}
          className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
        >
          <Plus size={15} aria-hidden="true" />
          New playlist
        </button>
      </div>

      {playlists.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-20 text-center animate-fade-in">
          <ListMusic size={56} className="mb-4 text-zinc-700" aria-hidden="true" />
          <p className="text-xl font-bold tracking-tight text-zinc-300">No playlists yet</p>
          <p className="mt-1 max-w-md text-sm text-zinc-500">
            Create a playlist, then add songs from Discover, Search, Liked Songs, or any playlist page.
          </p>
          <button
            type="button"
            onClick={onCreatePlaylist}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
          >
            <Plus size={16} aria-hidden="true" />
            Create your first playlist
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {playlists.map((playlist) => {
            const createdLabel = formatPublishedDate(playlist.createdAt);
            return (
              <article
                key={playlist.id}
                className="glass-card flex min-w-0 items-start gap-4 rounded-3xl p-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenPlaylist(playlist.id)}
                  aria-label={`Open playlist ${playlist.name}`}
                  className="shrink-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  <PlaylistCover
                    playlist={playlist}
                    className="h-24 w-24 rounded-2xl border border-white/10 sm:h-28 sm:w-28"
                    iconSize={28}
                  />
                </button>
                <div className="min-w-0 flex-1 py-1">
                  <button
                    type="button"
                    onClick={() => onOpenPlaylist(playlist.id)}
                    className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                  >
                    <h3 className="line-clamp-2 text-base font-black leading-tight text-white">{playlist.name}</h3>
                  </button>
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-500">
                    {playlist.description || 'No description added.'}
                  </p>
                  <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {playlist.songs.length} {playlist.songs.length === 1 ? 'song' : 'songs'}
                  </p>
                  {createdLabel && (
                    <p className="mt-1 inline-flex items-center gap-1.5 text-[10px] font-medium text-zinc-600">
                      <CalendarDays size={11} aria-hidden="true" />
                      Created {createdLabel}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPlaylist(playlist.id)}
                      className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditPlaylist(playlist.id)}
                      aria-label={`Edit playlist ${playlist.name}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-bold text-zinc-400 transition-colors hover:bg-white/5 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                    >
                      <Pencil size={12} aria-hidden="true" />
                      Edit
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
