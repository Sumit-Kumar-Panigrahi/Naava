import { Sparkles, TrendingUp, Music2, Globe2, Disc, Disc3, AudioLines, Star, Heart, Moon, Wind, Zap, PartyPopper, HeartHandshake } from 'lucide-react';
import { DISCOVER_CATEGORIES } from '../lib/discovery.js';

const CATEGORY_ICONS = {
  sparkles: Sparkles,
  trending: TrendingUp,
  music: Music2,
  globe: Globe2,
  disc: Disc,
  disc3: Disc3,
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
    <div
      className="mb-6 flex gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden"
      role="group"
      aria-label="Discovery categories"
    >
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
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 sm:text-[13px] ${
              active
                ? 'border-white bg-white text-zinc-950'
                : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:border-white/20 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            <Icon
              size={14}
              aria-hidden="true"
              className={active ? 'text-zinc-900' : 'text-zinc-500'}
            />
            <span className="whitespace-nowrap">{category.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function FilterTabs({ items, activeId, onChange, label }) {
  return (
    <div
      className="mb-6 flex gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden"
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
            className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 ${
              active
                ? 'border-white bg-white text-zinc-950'
                : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:border-white/20 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
