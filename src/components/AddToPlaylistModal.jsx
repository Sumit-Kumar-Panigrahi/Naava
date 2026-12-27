import { useEffect, useState } from 'react';
import { Check, ListMusic, Plus, X } from 'lucide-react';
import Thumbnail from './Thumbnail.jsx';
import PlaylistCover from './PlaylistCover.jsx';
import { decodeHtmlEntities } from '../lib/format.js';

export default function AddToPlaylistModal({ song, playlists, onClose, onAdd, onCreate }) {
  const [newName, setNewName] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const title = decodeHtmlEntities(song?.title || '');

  const handleAdd = (playlist) => {
    const status = onAdd(playlist.id, song);
    setError('');
    if (status === 'added') {
      setMessage(`Added to “${playlist.name}”`);
    } else if (status === 'duplicate') {
      setMessage(`“${playlist.name}” already contains this song`);
    } else {
      setError('This song could not be added to the playlist.');
    }
  };

  const handleCreate = (event) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) {
      setError('Enter a name for the new playlist.');
      return;
    }
    const playlist = onCreate({ name });
    if (!playlist) {
      setError('The playlist could not be created.');
      return;
    }
    const status = onAdd(playlist.id, song);
    setNewName('');
    setError('');
    setMessage(status === 'added' ? `Created “${playlist.name}” and added this song` : `Created “${playlist.name}”`);
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add to playlist"
        className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0e0e12]/95 shadow-2xl backdrop-blur-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/5 p-5 sm:p-6">
          <div className="min-w-0">
            <h2 className="text-xl font-black tracking-tight text-white">Add to playlist</h2>
            <p className="mt-1 truncate text-xs font-semibold uppercase tracking-wider text-zinc-500">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add to playlist dialog"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="border-b border-white/5 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Thumbnail
              src={song?.thumbnail}
              alt={title}
              className="h-12 w-16 shrink-0 rounded-xl border border-white/10"
              iconSize={16}
            />
            <div className="min-w-0">
              <p className="line-clamp-2 text-sm font-bold text-white">{title}</p>
              <p className="mt-0.5 truncate text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                {decodeHtmlEntities(song?.channel || '') || 'Unknown channel'}
              </p>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          {playlists.length === 0 ? (
            <div className="mb-5 rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
              <ListMusic size={32} className="mx-auto mb-2 text-zinc-700" aria-hidden="true" />
              <p className="text-sm font-bold text-zinc-300">No playlists yet</p>
              <p className="mt-1 text-xs text-zinc-500">Create your first playlist below.</p>
            </div>
          ) : (
            <ul className="mb-5 space-y-2">
              {playlists.map((playlist) => {
                const alreadyIncluded = playlist.songs.some((item) => item.videoId === song?.videoId);
                return (
                  <li key={playlist.id}>
                    <button
                      type="button"
                      onClick={() => handleAdd(playlist)}
                      disabled={alreadyIncluded}
                      aria-label={
                        alreadyIncluded
                          ? `${playlist.name} already includes ${title}`
                          : `Add ${title} to ${playlist.name}`
                      }
                      className="flex w-full items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.02] p-2.5 text-left transition-colors hover:border-fuchsia-500/30 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-default disabled:opacity-60 disabled:hover:border-white/5 disabled:hover:bg-white/[0.02]"
                    >
                      <PlaylistCover playlist={playlist} className="h-12 w-12 shrink-0 rounded-xl border border-white/10" iconSize={18} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-white">{playlist.name}</span>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                          {playlist.songs.length} {playlist.songs.length === 1 ? 'song' : 'songs'}
                        </span>
                      </span>
                      <span
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          alreadyIncluded
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-fuchsia-500/15 text-fuchsia-300'
                        }`}
                        aria-hidden="true"
                      >
                        {alreadyIncluded ? <Check size={15} /> : <Plus size={15} />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {message && (
            <p role="status" className="mb-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200">
              {error}
            </p>
          )}

          <form onSubmit={handleCreate} className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3">
            <label htmlFor="new-playlist-name" className="block text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              Create new playlist
            </label>
            <div className="flex gap-2">
              <input
                id="new-playlist-name"
                type="text"
                maxLength={80}
                value={newName}
                onChange={(event) => {
                  setNewName(event.target.value);
                  if (error) setError('');
                }}
                placeholder="Playlist name"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-fuchsia-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400/60"
              />
              <button
                type="submit"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
              >
                <Plus size={14} aria-hidden="true" />
                Create
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
