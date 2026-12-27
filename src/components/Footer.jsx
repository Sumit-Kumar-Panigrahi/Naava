import { Music } from 'lucide-react';

const EXPLORE_LINKS = ['Discover', 'Trending', 'New Releases', 'Charts'];
const LIBRARY_LINKS = ['Liked Songs', 'Recently Played', 'Playlists'];

export default function Footer({ onNavigate, hasMiniPlayer = false }) {
  return (
    <footer
      aria-label="Site footer"
      className={`mt-16 border-t border-white/[0.07] bg-[#070709] px-4 pt-10 sm:px-6 sm:pt-12 lg:px-12 ${
        hasMiniPlayer ? 'pb-36 sm:pb-32' : 'pb-10 sm:pb-12'
      }`}
    >
      <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-10">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-fuchsia-600 to-violet-600">
              <Music className="h-4 w-4 text-white" aria-hidden="true" />
            </div>
            <span className="text-lg font-black tracking-tight text-white">
              NAA<span className="text-fuchsia-500">VA</span>
            </span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
            Beyond the Sound
          </p>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-zinc-400">
            Find your rhythm with curated global hits and deep cuts.
          </p>
        </div>

        <div className="min-w-0">
          <h2 className="mb-3.5 text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500">
            Explore
          </h2>
          <ul className="space-y-2 sm:space-y-2.5">
            {EXPLORE_LINKS.map((item) => (
              <li key={item}>
                <button
                  type="button"
                  onClick={() => onNavigate(item)}
                  className="block max-w-full text-left text-sm font-medium leading-5 text-zinc-400 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  {item}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0">
          <h2 className="mb-3.5 text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500">
            Your Library
          </h2>
          <ul className="space-y-2 sm:space-y-2.5">
            {LIBRARY_LINKS.map((item) => (
              <li key={item}>
                <button
                  type="button"
                  onClick={() => onNavigate(item)}
                  className="block max-w-full text-left text-sm font-medium leading-5 text-zinc-400 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                >
                  {item}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mx-auto mt-8 flex max-w-[1440px] flex-col gap-2 border-t border-white/[0.06] pt-6 text-xs leading-5 text-zinc-500 sm:mt-10 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p className="min-w-0">© 2026 NAAVA. All rights reserved.</p>
        <p className="min-w-0 sm:text-right">
          Developed by{' '}
          <span className="font-semibold text-zinc-300">Sumit Kumar Panigrahi</span>
        </p>
      </div>
    </footer>
  );
}
