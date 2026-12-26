import { Heart, History, Home, LayoutGrid, Music, Radio, Sparkles, TrendingUp } from 'lucide-react';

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
  onOpenModal,
}) {
  return (
    <aside
      aria-label="Primary navigation"
      className={`fixed inset-y-0 left-0 z-[60] w-72 glass-panel transition-transform duration-500 lg:static lg:translate-x-0 ${
        isOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="flex h-full flex-col overflow-y-auto p-6">
        <div className="mb-12 flex items-center gap-3 px-2 ml-12 lg:ml-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-fuchsia-600 to-violet-600 shadow-lg shadow-fuchsia-500/20">
            <Music className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <span className="truncate text-2xl font-black tracking-tighter">
            Naa<span className="text-fuchsia-500">va</span>
          </span>
        </div>

        <nav className="mb-10 space-y-1" aria-label="Main">
          <p className="mb-4 px-4 text-[10px] font-bold uppercase tracking-widest text-zinc-500">Menu</p>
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
          <p className="mb-4 px-4 text-[10px] font-bold uppercase tracking-widest text-zinc-500">Your Library</p>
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
        </div>

        <div className="mt-auto space-y-4 pt-8">
          <div className="rounded-2xl border border-fuchsia-500/10 bg-gradient-to-tr from-fuchsia-600/10 to-violet-600/10 p-4 backdrop-blur-md">
            <Sparkles size={18} className="mb-2 text-fuchsia-400" aria-hidden="true" />
            <p className="mb-1 text-sm font-bold">Go Premium</p>
            <p className="mb-3 text-[11px] text-zinc-400">No ads, unlimited skips, and high fidelity sound.</p>
            <button
              type="button"
              onClick={() => onOpenModal('upgrade')}
              title="Premium is coming soon"
              className="w-full rounded-xl bg-white py-2 text-xs font-bold text-black transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Upgrade
            </button>
          </div>

          <div className="flex flex-col gap-2 border-t border-white/10 pt-2 lg:hidden">
            <button
              type="button"
              onClick={() => onOpenModal('login')}
              title="Accounts are coming soon"
              className="mt-2 w-full py-2.5 text-sm font-bold text-zinc-400 transition-colors hover:text-white"
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('signup')}
              title="Accounts are coming soon"
              className="w-full rounded-xl bg-white/10 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/20"
            >
              Sign Up
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
