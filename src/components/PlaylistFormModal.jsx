import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Thumbnail from './Thumbnail.jsx';
import { decodeHtmlEntities } from '../lib/format.js';

const inputClass =
  'w-full rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:border-fuchsia-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400/60';

export default function PlaylistFormModal({ mode, playlist, onClose, onSubmit }) {
  const [name, setName] = useState(playlist?.name || '');
  const [description, setDescription] = useState(playlist?.description || '');
  const [coverVideoId, setCoverVideoId] = useState(playlist?.coverVideoId || '');
  const [error, setError] = useState('');

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isEdit = mode === 'edit';
  const songs = playlist?.songs || [];

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Playlist name is required.');
      return;
    }
    if (isEdit) {
      onSubmit({
        name: trimmedName,
        description: description.trim(),
        coverVideoId: coverVideoId || null,
      });
    } else {
      onSubmit({ name: trimmedName, description: description.trim() });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit playlist' : 'Create playlist'}
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-white/[0.1] bg-[#0e0e12]/95 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close playlist dialog"
          className="absolute right-5 top-5 inline-flex h-9 w-9 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          <X size={18} aria-hidden="true" />
        </button>

        <h2 className="mb-1 pr-10 text-2xl font-black tracking-tight text-white">
          {isEdit ? 'Edit playlist' : 'New playlist'}
        </h2>
        <p className="mb-6 text-sm text-zinc-500">
          {isEdit
            ? 'Update the name, description, or choose which song artwork represents this playlist.'
            : 'Give your playlist a name and an optional description. You can add songs after creating it.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="playlist-name" className="mb-2 block text-xs font-bold uppercase tracking-widest text-zinc-400">
              Playlist name
            </label>
            <input
              id="playlist-name"
              type="text"
              maxLength={80}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError('');
              }}
              placeholder="Late night favourites"
              className={inputClass}
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="playlist-description" className="mb-2 block text-xs font-bold uppercase tracking-widest text-zinc-400">
              Description <span className="font-medium normal-case tracking-normal text-zinc-600">(optional)</span>
            </label>
            <textarea
              id="playlist-description"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What is this playlist about?"
              className={`${inputClass} resize-y`}
            />
          </div>

          {isEdit && songs.length > 0 && (
            <fieldset>
              <legend className="mb-2 text-xs font-bold uppercase tracking-widest text-zinc-400">
                Cover based on songs
              </legend>
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-black/20 p-2">
                <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-white/5">
                  <input
                    type="radio"
                    name="playlist-cover"
                    checked={!coverVideoId}
                    onChange={() => setCoverVideoId('')}
                    className="accent-fuchsia-500"
                  />
                  <span className="flex h-10 w-14 items-center justify-center rounded-lg bg-gradient-to-br from-fuchsia-600/30 to-violet-600/20 text-[10px] font-bold uppercase tracking-wider text-fuchsia-300">
                    Auto
                  </span>
                  <span>Automatic collage from the first songs</span>
                </label>
                {songs.map((song) => {
                  const title = decodeHtmlEntities(song.title || '');
                  return (
                    <label
                      key={song.videoId}
                      className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-sm text-zinc-300 transition-colors hover:bg-white/5"
                    >
                      <input
                        type="radio"
                        name="playlist-cover"
                        checked={coverVideoId === song.videoId}
                        onChange={() => setCoverVideoId(song.videoId)}
                        className="accent-fuchsia-500"
                      />
                      <Thumbnail
                        src={song.thumbnail}
                        alt=""
                        className="h-10 w-14 shrink-0 rounded-lg border border-white/10"
                        iconSize={14}
                      />
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          {error && (
            <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-bold text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-white px-6 py-3 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
            >
              {isEdit ? 'Save changes' : 'Create playlist'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
