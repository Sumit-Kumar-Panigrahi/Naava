import { Heart, History, Home, LayoutGrid, ListMusic, Music, Radio, Sparkles, TrendingUp } from 'lucide-react';
import { syncStatusLabel } from '../lib/cloud.js';

const NAV_ITEMS = [
  { label: 'Discover', icon: Home },
  { label: 'Trending', icon: TrendingUp },
  { label: 'New Releases', icon: Radio },
  { label: 'Charts', icon: LayoutGrid },
];

function NavButton({ label, icon, active, badge, onClick }) {
  const IconComponent = icon;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`sidebar-link w-full text-left ${active ? 'active' : ''}`}
    >
      <IconComponent size={20} aria-hidden="true" />
      <span className="flex-1">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-zinc-300">
          {badge}
        </span>
      )}
    </button>
  );
}

export default function Sidebar({
  activeCategory,
  onNavigate,
  isOpen,
  likedCount,
  recentCount,
  playlists = [],
  activePlaylistId = '',
  onOpenPlaylist,
  onOpenModal,
  configured = false,
  user = null,
  syncState = null,
  onLogout,
  onRetrySync,
}) {
  return (
    <aside
      aria-label="Primary navigation"
      className={`fixed inset-y-0 left-0 z-[60] w-64 shrink-0 border-r border-white/[0.07] bg-[#0a0a0d]/95 backdrop-blur-xl transition-transform duration-300 ease-out lg:static lg:translate-x-0 ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="flex h-full flex-col overflow-y-auto px-4 py-6">
        <div className="mb-10 ml-12 flex items-center gap-3 px-2 lg:ml-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-fuchsia-600 to-violet-600">
            <Music className="h-4.5 w-4.5 text-white" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block truncate text-xl font-black leading-none tracking-tight text-white">
              NAA<span className="text-fuchsia-500">VA</span>
            </span>
            <span className="mt-1 block truncate text-[9px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
              Beyond the Sound
            </span>
          </div>
        </div>

        <nav className="mb-8 space-y-1" aria-label="Main">
          <p className="mb-2.5 px-3.5 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500">Menu</p>
          {NAV_ITEMS.map((item) => (
            <NavButton
              key={item.label}
              label={item.label}
              icon={item.icon}
              active={activeCategory === item.label}
              onClick={() => onNavigate(item.label)}
            />
          ))}
        </nav>

        <div className="space-y-1">
          <p className="mb-2.5 px-3.5 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500">Your Library</p>
          <NavButton
            label="Liked Songs"
            icon={Heart}
            active={activeCategory === 'Liked Songs'}
            badge={likedCount}
            onClick={() => onNavigate('Liked Songs')}
          />
          <NavButton
            label="Recently Played"
            icon={History}
            active={activeCategory === 'Recently Played'}
            badge={recentCount}
            onClick={() => onNavigate('Recently Played')}
          />
          <NavButton
            label="Playlists"
            icon={ListMusic}
            active={activeCategory === 'Playlists' && !activePlaylistId}
            badge={playlists.length}
            onClick={() => onNavigate('Playlists')}
          />
          {playlists.length > 0 && (
            <div className="space-y-0.5 pl-3 pt-1" aria-label="Saved playlists">
              {playlists.slice(0, 5).map((playlist) => (
                <button
                  key={playlist.id}
                  type="button"
                  onClick={() => onOpenPlaylist?.(playlist.id)}
                  aria-label={`Open ${playlist.name} playlist from library`}
                  aria-current={activePlaylistId === playlist.id ? 'page' : undefined}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 ${
                    activePlaylistId === playlist.id
                      ? 'bg-fuchsia-500/10 text-fuchsia-300'
                      : 'text-zinc-500 hover:bg-white/5 hover:text-zinc-200'
                  }`}
                >
                  <span className="h-1 w-1 shrink-0 rounded-full bg-current opacity-60" aria-hidden="true" />
                  <span className="truncate">{playlist.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-auto space-y-4 pt-8">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <Sparkles size={16} className="mb-2 text-fuchsia-400" aria-hidden="true" />
            <p className="mb-1 text-sm font-bold text-white">Go Premium</p>
            <p className="mb-3 text-[11px] leading-relaxed text-zinc-400">No ads, unlimited skips, and high fidelity sound.</p>
            <button
              type="button"
              onClick={() => onOpenModal('upgrade')}
              title="Premium is coming soon"
              className="w-full rounded-full bg-white py-2 text-xs font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Upgrade
            </button>
          </div>

          {configured && user ? (
            <div className="flex flex-col gap-2 border-t border-white/10 pt-2 lg:hidden">
              <div className="mt-2 rounded-xl border border-white/10 bg-white/5 p-3">
                <p className="truncate text-sm font-bold text-white" title={user.email || user.displayName}>
                  {user.displayName || 'Listener'}
                </p>
                <p
                  role="status"
                  aria-live="polite"
                  title={syncState?.error || syncStatusLabel(syncState)}
                  className="mt-0.5 truncate text-[10px] font-bold uppercase tracking-wider text-zinc-400"
                >
                  {syncStatusLabel(syncState)}
                </p>
                {syncState?.status === 'error' && (
                  <button
                    type="button"
                    onClick={() => onRetrySync?.()}
                    className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
                  >
                    Retry sync
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onLogout?.()}
                title="Log out of this account"
                className="w-full rounded-xl bg-white/10 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
              >
                Log out
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 border-t border-white/10 pt-2 lg:hidden">
              <button
                type="button"
                onClick={() => onOpenModal('login')}
                title={configured ? 'Log in to sync your library' : 'Accounts are coming soon'}
                className="mt-2 w-full py-2.5 text-sm font-bold text-zinc-400 transition-colors hover:text-white"
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => onOpenModal('signup')}
                title={configured ? 'Create a Naava account' : 'Accounts are coming soon'}
                className="w-full rounded-xl bg-white/10 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/20"
              >
                Sign Up
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
