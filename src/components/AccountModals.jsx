import { useEffect } from 'react';
import { Clock, Sparkles, X } from 'lucide-react';

function AvailabilityNotice({ children }) {
  return (
    <div
      role="note"
      className="mb-5 rounded-2xl border border-fuchsia-500/20 bg-fuchsia-500/[0.07] p-4 text-left"
    >
      <p className="mb-1 flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-fuchsia-300">
        <Clock size={14} aria-hidden="true" />
        Coming soon
      </p>
      <p className="text-sm font-medium leading-relaxed text-zinc-300">{children}</p>
    </div>
  );
}

const disabledInputClass =
  'w-full cursor-not-allowed rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-zinc-400 opacity-70 focus:outline-none';
const disabledButtonClass =
  'w-full cursor-not-allowed rounded-xl bg-gradient-to-r from-fuchsia-600/50 to-violet-600/50 py-3 font-bold text-white/70';

export default function AccountModals({ activeModal, onClose, onSwitchModal }) {
  useEffect(() => {
    if (!activeModal) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal, onClose]);

  if (!activeModal) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account and membership"
        className="relative w-full max-w-md rounded-[32px] border border-white/10 bg-[#111]/85 p-8 shadow-2xl glass-card animate-scale-up"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute right-6 top-6 text-zinc-500 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          <X size={20} aria-hidden="true" />
        </button>

        {activeModal === 'login' && <LoginModal onSwitchModal={onSwitchModal} />}
        {activeModal === 'forgot' && <ForgotModal onSwitchModal={onSwitchModal} />}
        {activeModal === 'signup' && <SignupModal onSwitchModal={onSwitchModal} />}
        {activeModal === 'upgrade' && <UpgradeModal />}
      </div>
    </div>
  );
}

function LoginModal({ onSwitchModal }) {
  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Welcome Back</h3>
      <p className="mb-5 text-sm text-zinc-400">Log in to Naava to sync your library.</p>

      <AvailabilityNotice>
        Login is not available yet. Accounts and cloud sync are still in development. Your liked songs,
        search history, and recently played tracks are saved on this device only.
      </AvailabilityNotice>

      <div className="space-y-4">
        <input
          type="email"
          placeholder="Email Address"
          autoComplete="email"
          disabled
          aria-label="Email address (unavailable)"
          className={disabledInputClass}
        />
        <div>
          <input
            type="password"
            placeholder="Password"
            autoComplete="current-password"
            disabled
            aria-label="Password (unavailable)"
            className={disabledInputClass}
          />
          <div className="mt-2 text-right">
            <button
              type="button"
              onClick={() => onSwitchModal('forgot')}
              className="text-[11px] font-bold text-fuchsia-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
            >
              Forgot Password?
            </button>
          </div>
        </div>
        <button type="button" disabled className={disabledButtonClass}>
          Login unavailable
        </button>
      </div>

      <p className="mt-6 text-center text-xs text-zinc-500">
        Don&apos;t have an account?{' '}
        <button
          type="button"
          onClick={() => onSwitchModal('signup')}
          className="font-bold text-fuchsia-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          Sign up
        </button>
      </p>
    </div>
  );
}

function ForgotModal({ onSwitchModal }) {
  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Reset Password</h3>
      <p className="mb-5 text-sm text-zinc-400">Recover access to your Naava account.</p>

      <AvailabilityNotice>
        Password reset is unavailable because Naava accounts are not supported yet. No reset request
        has been sent.
      </AvailabilityNotice>

      <div className="space-y-4">
        <input
          type="email"
          placeholder="Email Address"
          autoComplete="email"
          disabled
          aria-label="Email address (unavailable)"
          className={disabledInputClass}
        />
        <input
          type="password"
          placeholder="New Password"
          autoComplete="new-password"
          disabled
          aria-label="New password (unavailable)"
          className={disabledInputClass}
        />
        <input
          type="password"
          placeholder="Confirm New Password"
          autoComplete="new-password"
          disabled
          aria-label="Confirm new password (unavailable)"
          className={disabledInputClass}
        />
        <button type="button" disabled className={disabledButtonClass}>
          Reset unavailable
        </button>
      </div>

      <p className="mt-6 text-center text-xs text-zinc-500">
        <button
          type="button"
          onClick={() => onSwitchModal('login')}
          className="font-bold text-fuchsia-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          Back to login
        </button>
      </p>
    </div>
  );
}

function SignupModal({ onSwitchModal }) {
  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Join Naava</h3>
      <p className="mb-5 text-sm text-zinc-400">Create an account to save your favorite tracks.</p>

      <AvailabilityNotice>
        Sign up is not available yet. Account creation and cloud library sync are still in development.
        No account has been created.
      </AvailabilityNotice>

      <div className="space-y-4">
        <input
          type="text"
          placeholder="Full Name"
          autoComplete="name"
          disabled
          aria-label="Full name (unavailable)"
          className={disabledInputClass}
        />
        <input
          type="email"
          placeholder="Email Address"
          autoComplete="email"
          disabled
          aria-label="Email address (unavailable)"
          className={disabledInputClass}
        />
        <input
          type="password"
          placeholder="Create Password"
          autoComplete="new-password"
          disabled
          aria-label="Create password (unavailable)"
          className={disabledInputClass}
        />
        <button type="button" disabled className={disabledButtonClass}>
          Sign up unavailable
        </button>
      </div>

      <p className="mt-6 text-center text-xs text-zinc-500">
        Already have an account?{' '}
        <button
          type="button"
          onClick={() => onSwitchModal('login')}
          className="font-bold text-fuchsia-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          Log in
        </button>
      </p>
    </div>
  );
}

function UpgradeModal() {
  return (
    <div className="text-center">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-tr from-fuchsia-600 to-violet-600 shadow-lg shadow-fuchsia-500/40">
        <Sparkles className="h-8 w-8 text-white" aria-hidden="true" />
      </div>
      <h3 className="mb-2 text-2xl font-black">Naava Premium</h3>
      <p className="mb-5 text-sm text-zinc-400">Planned features for a future Naava membership.</p>

      <AvailabilityNotice>
        Premium is coming soon. Subscriptions and payments are not available yet, so no purchase can be
        made from this screen.
      </AvailabilityNotice>

      <div className="mb-6 rounded-2xl border border-white/10 bg-white/5 p-4 text-left">
        <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-zinc-500">Planned features</p>
        {['Ad-free music listening', 'Play any song, even on mobile', 'Unlimited skips'].map((feature) => (
          <div key={feature} className="mb-3 flex items-center gap-3 last:mb-0">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-fuchsia-500/20">
              <span className="text-xs text-fuchsia-400">✓</span>
            </div>
            <span className="text-sm font-medium">{feature}</span>
          </div>
        ))}
      </div>

      <button type="button" disabled className={disabledButtonClass}>
        Premium coming soon
      </button>
      <p className="mt-4 text-center text-[10px] font-bold uppercase tracking-wider text-zinc-500">
        No payment will be taken
      </p>
    </div>
  );
}
