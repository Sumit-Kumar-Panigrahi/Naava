import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Sparkles, X } from 'lucide-react';
import { syncStatusLabel } from '../lib/cloud.js';

const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-zinc-500 transition-colors focus:border-fuchsia-500/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400';
const primaryButtonClass =
  'w-full rounded-full bg-white py-3 font-bold text-zinc-950 transition-colors hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 disabled:cursor-not-allowed disabled:opacity-60';
const googleButtonClass =
  'w-full rounded-full border border-white/10 bg-white/5 py-3 font-bold text-white transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-60';
const linkButtonClass =
  'font-bold text-fuchsia-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400';

const disabledInputClass =
  'w-full cursor-not-allowed rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-zinc-400 opacity-70 focus:outline-none';
const disabledButtonClass =
  'w-full cursor-not-allowed rounded-xl bg-gradient-to-r from-fuchsia-600/50 to-violet-600/50 py-3 font-bold text-white/70';

function AvailabilityNotice({ heading = 'Coming soon', children }) {
  return (
    <div
      role="note"
      className="mb-5 rounded-2xl border border-fuchsia-500/20 bg-fuchsia-500/[0.07] p-4 text-left"
    >
      <p className="mb-1 flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-fuchsia-300">
        <Clock size={14} aria-hidden="true" />
        {heading}
      </p>
      <p className="text-sm font-medium leading-relaxed text-zinc-300">{children}</p>
    </div>
  );
}

function FormMessages({ error, notice }) {
  if (error) {
    return (
      <p
        role="alert"
        className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-200"
      >
        {error}
      </p>
    );
  }
  if (notice) {
    return (
      <p
        role="status"
        className="mb-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-200"
      >
        {notice}
      </p>
    );
  }
  return null;
}

function SignupVerifiedPanel({ onContinue }) {
  return (
    <div role="status" aria-live="polite">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
        <CheckCircle2 size={22} aria-hidden="true" />
      </div>
      <h3 className="mb-2 text-2xl font-black">Email Verified</h3>
      <p className="mb-5 text-sm text-zinc-400">
        Your NAAVA account is verified. Your library can now sync securely across your devices.
      </p>
      <button type="button" onClick={onContinue} className={primaryButtonClass}>
        Continue to NAAVA
      </button>
    </div>
  );
}

export default function AccountModals({
  activeModal,
  onClose,
  onSwitchModal,
  configured = false,
  unavailable = false,
  user = null,
  notice = '',
  recoveryMode = false,
  syncState,
  onLogin,
  onGoogle,
  onSignup,
  onVerifyOtp,
  onResendOtp,
  onRecover,
  onUpdatePassword,
  onLogout,
  onClearNotice,
}) {
  const [signupVerified, setSignupVerified] = useState(false);

  const closeModal = useCallback(() => {
    setSignupVerified(false);
    onClose();
  }, [onClose]);

  const switchModal = useCallback(
    (modal) => {
      setSignupVerified(false);
      onSwitchModal(modal);
    },
    [onSwitchModal],
  );

  useEffect(() => {
    if (!activeModal) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal, closeModal]);

  const handleVerifyOtp = async (details) => {
    const result = await onVerifyOtp(details);
    if (result?.ok) setSignupVerified(true);
    return result;
  };

  if (!activeModal) return null;

  const isConfigured = Boolean(configured);

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={closeModal} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account and membership"
        className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/[0.1] bg-[#0e0e12]/95 p-8 shadow-2xl backdrop-blur-xl animate-scale-up"
      >
        <button
          type="button"
          onClick={closeModal}
          aria-label="Close dialog"
          className="absolute right-6 top-6 text-zinc-500 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
        >
          <X size={20} aria-hidden="true" />
        </button>

        {activeModal === 'login' &&
          (isConfigured ? (
            user ? (
              <SignedInPanel
                user={user}
                syncState={syncState}
                onLogout={onLogout}
                onClose={closeModal}
              />
            ) : (
              <LoginForm
                onLogin={onLogin}
                onGoogle={onGoogle}
                onClose={closeModal}
                onSwitchModal={switchModal}
                notice={notice}
                onClearNotice={onClearNotice}
              />
            )
          ) : (
            <LoginPlaceholder unavailable={unavailable} onSwitchModal={switchModal} />
          ))}

        {activeModal === 'forgot' &&
          (isConfigured ? (
            recoveryMode ? (
              <UpdatePasswordForm
                onUpdatePassword={onUpdatePassword}
                onClose={closeModal}
                notice={notice}
                onClearNotice={onClearNotice}
              />
            ) : user ? (
              <SignedInPanel
                user={user}
                syncState={syncState}
                onLogout={onLogout}
                onClose={closeModal}
              />
            ) : (
              <RecoverForm
                onRecover={onRecover}
                onSwitchModal={switchModal}
                notice={notice}
                onClearNotice={onClearNotice}
              />
            )
          ) : (
            <ForgotPlaceholder unavailable={unavailable} onSwitchModal={switchModal} />
          ))}

        {activeModal === 'signup' &&
          (isConfigured ? (
            signupVerified ? (
              <SignupVerifiedPanel onContinue={closeModal} />
            ) : user ? (
              <SignedInPanel
                user={user}
                syncState={syncState}
                onLogout={onLogout}
                onClose={closeModal}
              />
            ) : (
              <SignupForm
                onSignup={onSignup}
                onGoogle={onGoogle}
                onVerifyOtp={handleVerifyOtp}
                onResendOtp={onResendOtp}
                onClose={closeModal}
                onSwitchModal={switchModal}
                onClearNotice={onClearNotice}
              />
            )
          ) : (
            <SignupPlaceholder unavailable={unavailable} onSwitchModal={switchModal} />
          ))}

        {activeModal === 'upgrade' && <UpgradeModal />}
      </div>
    </div>
  );
}

function LoginPlaceholder({ unavailable = false, onSwitchModal }) {
  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Welcome Back</h3>
      <p className="mb-5 text-sm text-zinc-400">Log in to Naava to sync your library.</p>

      {unavailable ? (
        <AvailabilityNotice heading="Temporarily unavailable">
          The account service is temporarily unavailable. Please try again shortly. Your liked songs,
          search history, and recently played tracks are still saved on this device only.
        </AvailabilityNotice>
      ) : (
        <AvailabilityNotice>
          Login is not available yet. Accounts and cloud sync are still in development. Your liked songs,
          search history, and recently played tracks are saved on this device only.
        </AvailabilityNotice>
      )}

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
              className={`text-[11px] ${linkButtonClass}`}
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
          className={`text-xs ${linkButtonClass}`}
        >
          Sign up
        </button>
      </p>
    </div>
  );
}

function ForgotPlaceholder({ unavailable = false, onSwitchModal }) {
  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Reset Password</h3>
      <p className="mb-5 text-sm text-zinc-400">Recover access to your Naava account.</p>

      {unavailable ? (
        <AvailabilityNotice heading="Temporarily unavailable">
          Password reset is temporarily unavailable because the account service cannot be reached. No
          reset request has been sent.
        </AvailabilityNotice>
      ) : (
        <AvailabilityNotice>
          Password reset is unavailable because Naava accounts are not supported yet. No reset request
          has been sent.
        </AvailabilityNotice>
      )}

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
          className={`text-xs ${linkButtonClass}`}
        >
          Back to login
        </button>
      </p>
    </div>
  );
}

function SignupPlaceholder({ unavailable = false, onSwitchModal }) {
  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Join Naava</h3>
      <p className="mb-5 text-sm text-zinc-400">Create an account to save your favorite tracks.</p>

      {unavailable ? (
        <AvailabilityNotice heading="Temporarily unavailable">
          Sign up is temporarily unavailable because the account service cannot be reached. No account
          has been created.
        </AvailabilityNotice>
      ) : (
        <AvailabilityNotice>
          Sign up is not available yet. Account creation and cloud library sync are still in development.
          No account has been created.
        </AvailabilityNotice>
      )}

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
          className={`text-xs ${linkButtonClass}`}
        >
          Log in
        </button>
      </p>
    </div>
  );
}

function LoginForm({ onLogin, onGoogle, onClose, onSwitchModal, notice, onClearNotice }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleGoogle = () => {
    if (submitting) return;
    setError('');
    onClearNotice?.();
    onGoogle?.();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Enter your email address and password.');
      return;
    }
    setSubmitting(true);
    setError('');
    onClearNotice?.();
    try {
      const result = await onLogin({ email: trimmedEmail, password });
      if (result?.ok) {
        onClose();
        return;
      }
      setError(result?.error || 'Could not log in. Please try again.');
    } catch {
      setError('Could not log in. Please try again.');
    }
    setSubmitting(false);
  };

  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Welcome Back</h3>
      <p className="mb-5 text-sm text-zinc-400">
        Log in to sync your liked songs, playlists, and listening history across devices.
      </p>

      <FormMessages error={error} notice={notice} />

      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <input
          type="email"
          placeholder="Email Address"
          autoComplete="email"
          aria-label="Email address"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (error) setError('');
            onClearNotice?.();
          }}
          className={inputClass}
        />
        <div>
          <input
            type="password"
            placeholder="Password"
            autoComplete="current-password"
            aria-label="Password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (error) setError('');
            }}
            className={inputClass}
          />
          <div className="mt-2 text-right">
            <button
              type="button"
              onClick={() => onSwitchModal('forgot')}
              className={`text-[11px] ${linkButtonClass}`}
            >
              Forgot Password?
            </button>
          </div>
        </div>
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className={primaryButtonClass}
        >
          {submitting ? 'Logging in…' : 'Log in'}
        </button>
      </form>

      <div className="mt-4">
        <button
          type="button"
          onClick={handleGoogle}
          disabled={submitting || !onGoogle}
          className={googleButtonClass}
        >
          Continue with Google
        </button>
      </div>

      <p className="mt-6 text-center text-xs text-zinc-500">
        Don&apos;t have an account?{' '}
        <button
          type="button"
          onClick={() => onSwitchModal('signup')}
          className={`text-xs ${linkButtonClass}`}
        >
          Sign up
        </button>
      </p>
    </div>
  );
}

function SignupForm({
  onSignup,
  onGoogle,
  onVerifyOtp,
  onResendOtp,
  onClose,
  onSwitchModal,
  onClearNotice,
}) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpNotice, setOtpNotice] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleGoogle = () => {
    if (submitting) return;
    setError('');
    onClearNotice?.();
    onGoogle?.();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedName) {
      setError('Enter your name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const result = await onSignup({ fullName: trimmedName, email: trimmedEmail, password });
      if (result?.ok && result.user) {
        onClose();
        return;
      }
      if (result?.ok && (result.requiresEmailOtp || result.requiresEmailConfirmation)) {
        setConfirmationEmail(trimmedEmail);
        setPassword('');
        setOtp('');
        setOtpError('');
        setOtpNotice('');
        setCooldown(60);
        setSubmitting(false);
        return;
      }
      setError(result?.error || 'Could not create your account. Please try again.');
    } catch {
      setError('Could not create your account. Please try again.');
    }
    setSubmitting(false);
  };

  const handleVerifyOtp = async (event) => {
    event.preventDefault();
    if (verifying) return;
    if (!/^\d{6}$/.test(otp)) {
      setOtpError('Enter the 6-digit verification code from your email.');
      return;
    }
    setVerifying(true);
    setOtpError('');
    setOtpNotice('');
    try {
      const result = await onVerifyOtp({ email: confirmationEmail, token: otp });
      if (result?.ok) {
        setOtp('');
        setVerified(true);
        setVerifying(false);
        return;
      }
      setOtpError(result?.error || 'That verification code is invalid or expired. Request a new code.');
    } catch {
      setOtpError('Could not verify the code. Please try again.');
    }
    setVerifying(false);
  };

  const handleResendOtp = async () => {
    if (resending || cooldown > 0) return;
    setResending(true);
    setOtpError('');
    setOtpNotice('');
    try {
      const result = await onResendOtp({ email: confirmationEmail });
      if (result?.ok) {
        setOtp('');
        setOtpNotice(result.message || 'If this email is awaiting verification, a new 6-digit code has been sent.');
        setCooldown(60);
      } else {
        setOtpError(result?.error || 'Could not send a new verification code. Please try again.');
        if (result?.status === 429) setCooldown(60);
      }
    } catch {
      setOtpError('Could not send a new verification code. Please try again.');
    }
    setResending(false);
  };

  const resetSignup = () => {
    setConfirmationEmail('');
    setOtp('');
    setOtpError('');
    setOtpNotice('');
    setCooldown(0);
    setSubmitting(false);
    setResending(false);
  };

  if (verified) {
    return (
      <div role="status" aria-live="polite">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
          <CheckCircle2 size={22} aria-hidden="true" />
        </div>
        <h3 className="mb-2 text-2xl font-black">Email Verified</h3>
        <p className="mb-5 text-sm text-zinc-400">
          Your NAAVA account is verified. Your library can now sync securely across your devices.
        </p>
        <button type="button" onClick={onClose} className={primaryButtonClass}>
          Continue to NAAVA
        </button>
      </div>
    );
  }

  if (confirmationEmail) {
    return (
      <div>
        <h3 className="mb-2 text-2xl font-black">Verify Your Email</h3>
        <p className="mb-5 text-sm text-zinc-400">
          We sent a 6-digit verification code to{' '}
          <span className="font-semibold text-zinc-200">{confirmationEmail}</span>. Enter the code below to
          activate your account. Your local library stays on this device until your first sync.
        </p>

        <FormMessages error={otpError} notice={otpNotice} />

        <form className="space-y-4" onSubmit={handleVerifyOtp} noValidate>
          <div>
            <label htmlFor="signup-otp" className="mb-2 block text-xs font-semibold text-zinc-300">
              6-digit verification code
            </label>
            <input
              id="signup-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              placeholder="000000"
              aria-label="Six-digit verification code"
              value={otp}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
                setOtp(digits);
                if (otpError) setOtpError('');
                if (otpNotice) setOtpNotice('');
              }}
              className={`${inputClass} text-center text-xl font-bold tracking-[0.45em] placeholder:text-zinc-600`}
            />
            <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
              The code expires in 10 minutes. Check your spam or promotions folder if it doesn&apos;t arrive.
            </p>
          </div>
          <button
            type="submit"
            disabled={verifying}
            aria-busy={verifying}
            className={primaryButtonClass}
          >
            {verifying ? 'Verifying…' : 'Verify email'}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleResendOtp}
            disabled={resending || cooldown > 0}
            className="text-xs font-bold text-fuchsia-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:cursor-not-allowed disabled:text-zinc-500 disabled:no-underline"
          >
            {resending
              ? 'Sending new code…'
              : cooldown > 0
                ? `Resend code in ${cooldown}s`
                : 'Resend code'}
          </button>
          <button
            type="button"
            onClick={resetSignup}
            className="text-xs font-semibold text-zinc-400 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400"
          >
            Use a different email
          </button>
        </div>

        <p className="mt-6 text-center text-xs text-zinc-500">
          Already verified?{' '}
          <button
            type="button"
            onClick={() => onSwitchModal('login')}
            className={`text-xs ${linkButtonClass}`}
          >
            Log in
          </button>
        </p>
      </div>
    );
  }

  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Join Naava</h3>
      <p className="mb-5 text-sm text-zinc-400">
        Create an account to back up and sync your library across devices.
      </p>

      <FormMessages error={error} />

      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <input
          type="text"
          placeholder="Full Name"
          autoComplete="name"
          aria-label="Full name"
          value={fullName}
          onChange={(event) => {
            setFullName(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <input
          type="email"
          placeholder="Email Address"
          autoComplete="email"
          aria-label="Email address"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <input
          type="password"
          placeholder="Create Password"
          autoComplete="new-password"
          aria-label="Create password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <p className="text-[11px] text-zinc-500">Use at least 8 characters for your password.</p>
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className={primaryButtonClass}
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>

      <div className="mt-4">
        <button
          type="button"
          onClick={handleGoogle}
          disabled={submitting || !onGoogle}
          className={googleButtonClass}
        >
          Continue with Google
        </button>
      </div>

      <p className="mt-6 text-center text-xs text-zinc-500">
        Already have an account?{' '}
        <button
          type="button"
          onClick={() => onSwitchModal('login')}
          className={`text-xs ${linkButtonClass}`}
        >
          Log in
        </button>
      </p>
    </div>
  );
}

function RecoverForm({ onRecover, onSwitchModal, notice, onClearNotice }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    setError('');
    setMessage('');
    onClearNotice?.();
    try {
      const result = await onRecover({ email: trimmedEmail });
      if (result?.ok) {
        setMessage(
          result.message ||
            'If an account exists for that email, a password reset link has been sent.',
        );
        return;
      }
      setError(result?.error || 'Could not send a reset email. Please try again.');
    } catch {
      setError('Could not send a reset email. Please try again.');
    }
    setSubmitting(false);
  };

  const handleEmailChange = (event) => {
    setEmail(event.target.value);
    if (error) setError('');
    if (message) setMessage('');
    onClearNotice?.();
  };

  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Reset Password</h3>
      <p className="mb-5 text-sm text-zinc-400">
        Enter your account email and we&apos;ll send a password reset link if an account exists.
      </p>

      <FormMessages error={error} notice={message || notice} />

      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <input
          type="email"
          placeholder="Email Address"
          autoComplete="email"
          aria-label="Email address"
          value={email}
          onChange={handleEmailChange}
          className={inputClass}
        />
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className={primaryButtonClass}
        >
          {submitting ? 'Sending…' : 'Send reset link'}
        </button>
      </form>

      <p className="mt-6 text-center text-xs text-zinc-500">
        <button
          type="button"
          onClick={() => onSwitchModal('login')}
          className={`text-xs ${linkButtonClass}`}
        >
          Back to login
        </button>
      </p>
    </div>
  );
}

function UpdatePasswordForm({ onUpdatePassword, onClose, notice, onClearNotice }) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    setError('');
    onClearNotice?.();
    try {
      const result = await onUpdatePassword({ password });
      if (result?.ok) {
        onClose();
        return;
      }
      setError(result?.error || 'Could not update your password. Please try again.');
    } catch {
      setError('Could not update your password. Please try again.');
    }
    setSubmitting(false);
  };

  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">Set a New Password</h3>
      <p className="mb-5 text-sm text-zinc-400">
        Your reset link was verified. Choose a new password for your Naava account.
      </p>

      <FormMessages error={error} notice={notice} />

      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        <input
          type="password"
          placeholder="New Password"
          autoComplete="new-password"
          aria-label="New password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <input
          type="password"
          placeholder="Confirm New Password"
          autoComplete="new-password"
          aria-label="Confirm new password"
          value={confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value);
            if (error) setError('');
          }}
          className={inputClass}
        />
        <p className="text-[11px] text-zinc-500">Use at least 8 characters for your password.</p>
        <button
          type="submit"
          disabled={submitting}
          aria-busy={submitting}
          className={primaryButtonClass}
        >
          {submitting ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </div>
  );
}

function SignedInPanel({ user, syncState, onLogout, onClose }) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogout = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const result = await onLogout?.();
      if (result?.ok) {
        onClose();
        return;
      }
      setError(result?.error || 'Could not log out. Please try again.');
    } catch {
      setError('Could not log out. Please try again.');
    }
    setSubmitting(false);
  };

  return (
    <div>
      <h3 className="mb-2 text-2xl font-black">You&apos;re Signed In</h3>
      <p className="mb-5 text-sm text-zinc-400">
        Signed in as <span className="font-semibold text-zinc-200">{user?.displayName || 'Listener'}</span>
        {user?.email ? <> ({user.email})</> : null}.
      </p>

      <FormMessages error={error} />

      <div className="mb-5 rounded-2xl border border-white/10 bg-white/5 p-4 text-left">
        <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Cloud library</p>
        <p className="mt-1 text-sm font-semibold text-zinc-200">{syncStatusLabel(syncState)}</p>
        {syncState?.error ? (
          <p className="mt-1 text-xs text-zinc-400">{syncState.error}</p>
        ) : (
          <p className="mt-1 text-xs text-zinc-400">
            Your likes, playlists, and recently played tracks are reconciled with this account.
          </p>
        )}
      </div>

      <div className="space-y-3">
        <button
          type="button"
          onClick={handleLogout}
          disabled={submitting}
          className="w-full rounded-xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-zinc-200 transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-400 disabled:opacity-60"
        >
          {submitting ? 'Logging out…' : 'Log out'}
        </button>
        <button type="button" onClick={onClose} className={primaryButtonClass}>
          Close
        </button>
      </div>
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
