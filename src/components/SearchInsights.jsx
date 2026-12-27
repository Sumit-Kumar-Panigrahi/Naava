import { ArrowRight, Clapperboard, ListMusic, UserRound } from 'lucide-react';
import Thumbnail from './Thumbnail.jsx';

export function SearchChannelsPanel({ channels, onOpenArtist }) {
  if (channels.length === 0) {
    return (
      <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-16 text-center">
        <UserRound size={44} className="mb-3 text-zinc-700" aria-hidden="true" />
        <p className="text-lg font-bold text-zinc-300">No channels in these results</p>
        <p className="mt-1 max-w-md text-sm text-zinc-500">
          YouTube did not return channel metadata for these search results. Try a different search.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-4 max-w-3xl text-xs leading-relaxed text-zinc-500">
        Channels below are derived from the YouTube search results on this page. Open a channel to view public
        metadata and uploads from YouTube — Naava does not invent bios or statistics.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {channels.map((channel) => (
          <div key={channel.key} className="glass-card flex min-w-0 items-center gap-4 rounded-2xl p-4">
            <Thumbnail
              src={channel.thumbnail}
              alt=""
              className="h-16 w-16 shrink-0 rounded-full border border-white/10"
              iconSize={24}
            />
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-base font-black text-white">{channel.name}</h3>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                <Clapperboard size={12} aria-hidden="true" />
                YouTube channel · {channel.count} {channel.count === 1 ? 'track' : 'tracks'} in these results
              </p>
              <button
                type="button"
                onClick={() => onOpenArtist({ channelId: channel.channelId || '', name: channel.name })}
                aria-label={`Open artist profile for ${channel.name}`}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                Open artist profile
                <ArrowRight size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SearchCollectionsPanel({ channels, onOpenArtist, onOpenCollection }) {
  if (channels.length === 0) {
    return (
      <div className="glass-card flex flex-col items-center justify-center rounded-3xl px-6 py-16 text-center">
        <ListMusic size={44} className="mb-3 text-zinc-700" aria-hidden="true" />
        <p className="text-lg font-bold text-zinc-300">No collection sources in these results</p>
        <p className="mt-1 max-w-md text-sm text-zinc-500">
          Collections are derived from channels found in search results. Try a search with channel metadata.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 max-w-3xl rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-fuchsia-400">Transparency note</p>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          YouTube Data API search results do not provide verified album releases. Naava&apos;s collections are derived
          from public channel uploads and are clearly labelled as uploads collections — not official albums.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {channels.map((channel) => (
          <div key={channel.key} className="glass-card flex min-w-0 items-start gap-4 rounded-2xl p-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-fuchsia-600/25 via-zinc-900 to-violet-600/20 text-fuchsia-300">
              <ListMusic size={26} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Derived collection</p>
              <h3 className="mt-0.5 truncate text-base font-black text-white">{channel.name} uploads</h3>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Public uploads from {channel.name}, loaded from YouTube when opened. Not an official album.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenCollection({
                      channelId: channel.channelId || '',
                      name: channel.name,
                      collectionId: 'uploads',
                    })
                  }
                  aria-label={`Open uploads collection for ${channel.name}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  View collection
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenArtist({ channelId: channel.channelId || '', name: channel.name })}
                  className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-bold text-zinc-300 transition-colors hover:bg-white/5 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  Artist profile
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
