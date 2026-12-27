import { useEffect } from 'react';
import { Headphones, X } from 'lucide-react';

export default function GuestLimitModal({ open, onSignup, onLogin, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-limit-title"
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0e0e12]/95 p-8 text-center shadow-2xl backdrop-blur-xl animate-scale-up"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full bg-fuchsia-600/20 blur-3xl"
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute right-6 top-6 text-zinc-500 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          <X size={20} aria-hidden="true" />
        </button>

        <div className="relative z-10 flex flex-col items-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300 shadow-lg shadow-fuchsia-950/30">
            <Headphones size={26} aria-hidden="true" />
          </div>

          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-fuchsia-300">
            Beyond the Sound
          </p>
          <h3 id="guest-limit-title" className="mb-2.5 text-2xl font-black tracking-tight text-white">
            Keep the music playing
          </h3>
          <p className="mb-7 max-w-sm text-sm leading-relaxed text-zinc-400">
            You&apos;ve enjoyed your 3 free guest songs. Create a free NAAVA account for unlimited
            listening, playlists, and cloud sync across your devices.
          </p>

          <div className="flex w-full flex-col gap-3">
            <button
              type="button"
              onClick={onSignup}
              className="w-full rounded-full bg-white py-3 text-sm font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300"
            >
              Sign up for free
            </button>

            <button
              type="button"
              onClick={onLogin}
              className="w-full rounded-full border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Already have an account? Log in
            </button>

            <button
              type="button"
              onClick={onClose}
              className="mt-1 py-2 text-xs font-semibold text-zinc-400 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
