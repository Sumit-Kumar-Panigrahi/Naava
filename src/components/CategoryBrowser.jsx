import { Sparkles, TrendingUp, Music2, Globe2, Disc, AudioLines, Star, Heart, Moon, Wind, Zap, PartyPopper, HeartHandshake } from 'lucide-react';
import { DISCOVER_CATEGORIES } from '../lib/discovery.js';

const CATEGORY_ICONS = {
  sparkles: Sparkles,
  trending: TrendingUp,
  music: Music2,
  globe: Globe2,
  disc: Disc,
  audio: AudioLines,
  star: Star,
  heart: Heart,
  moon: Moon,
  wind: Wind,
  zap: Zap,
  party: PartyPopper,
  heartHand: HeartHandshake,
};

export function DiscoverCategories({ activeId, onSelect }) {
  return (
    <div className="mb-8 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-7" role="group" aria-label="Discovery categories">
      {DISCOVER_CATEGORIES.map((category) => {
        const Icon = CATEGORY_ICONS[category.icon] || Music2;
        const active = category.id === activeId;
        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onSelect(category.id)}
            aria-pressed={active}
            title={category.description}
            className={`flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-left transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 ${
              active
                ? 'border-fuchsia-500/60 bg-gradient-to-tr from-fuchsia-600/25 to-violet-600/20 text-white shadow-lg shadow-fuchsia-500/10'
                : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                active ? 'bg-fuchsia-500/25 text-fuchsia-300' : 'bg-white/5 text-zinc-500'
              }`}
            >
              <Icon size={16} aria-hidden="true" />
            </span>
            <span className="truncate text-xs font-bold sm:text-[13px]">{category.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function FilterTabs({ items, activeId, onChange, label }) {
  return (
    <div
      className="mb-8 flex gap-2 overflow-x-auto pb-1"
      role="group"
      aria-label={label}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-pressed={active}
            className={`shrink-0 rounded-full border px-4 py-2 text-xs font-bold transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 ${
              active
                ? 'border-fuchsia-500/60 bg-gradient-to-r from-fuchsia-600/30 to-violet-600/30 text-white'
                : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
