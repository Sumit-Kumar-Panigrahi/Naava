import { useCallback, useEffect, useRef, useState } from 'react';

const INTRO_SESSION_KEY = 'naava_intro_played';
const TARGET_INTRO_DURATION_SECONDS = 4.5;
const MAX_INTRO_WAIT_MS = 4900;
const EXIT_TRANSITION_MS = 600;

function computePlaybackRate(duration) {
  if (!Number.isFinite(duration) || duration <= TARGET_INTRO_DURATION_SECONDS) {
    return 1;
  }
  return Math.min(2, Math.max(1, duration / TARGET_INTRO_DURATION_SECONDS));
}

function hasPlayedThisSession() {
  try {
    return window.sessionStorage.getItem(INTRO_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markPlayedThisSession() {
  try {
    window.sessionStorage.setItem(INTRO_SESSION_KEY, '1');
  } catch {
    // Ignore storage failures in restricted browsing contexts.
  }
}

export default function CinematicIntro({ onComplete }) {
  const [shouldRender, setShouldRender] = useState(() => !hasPlayedThisSession());
  const [isExiting, setIsExiting] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  const videoRef = useRef(null);
  const exitingRef = useRef(false);
  const exitTimerRef = useRef(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const startExit = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    markPlayedThisSession();
    setIsExiting(true);
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      setShouldRender(false);
    }, EXIT_TRANSITION_MS);
  }, []);

  useEffect(() => {
    if (!shouldRender) {
      onCompleteRef.current?.();
      return undefined;
    }

    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [shouldRender]);

  useEffect(() => {
    if (!shouldRender || videoFailed) return undefined;
    const video = videoRef.current;
    if (!video) return undefined;

    video.muted = true;
    const initialRate = computePlaybackRate(video.duration);
    video.defaultPlaybackRate = initialRate;
    video.playbackRate = initialRate;

    const fallbackTimer = setTimeout(() => {
      startExit();
    }, MAX_INTRO_WAIT_MS);

    const beginPlayback = () => {
      if (exitingRef.current) return;
      const rate = computePlaybackRate(video.duration);
      video.defaultPlaybackRate = rate;
      video.playbackRate = rate;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          if (!exitingRef.current) {
            setVideoFailed(true);
            startExit();
          }
        });
      }
    };

    if (video.readyState >= 2) {
      beginPlayback();
      return () => clearTimeout(fallbackTimer);
    }

    video.addEventListener('loadeddata', beginPlayback, { once: true });
    return () => {
      clearTimeout(fallbackTimer);
      video.removeEventListener('loadeddata', beginPlayback);
    };
  }, [shouldRender, videoFailed, startExit]);

  if (!shouldRender) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Naava"
      className={`fixed inset-0 z-[300] flex items-center justify-center overflow-hidden bg-[#050505] transition-opacity duration-500 ease-out ${
        isExiting ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Background media layer — original colors preserved */}
      {!fallbackFailed && (
        <img
          src="/intro/intro-fallback.jpg"
          alt=""
          aria-hidden="true"
          onError={() => setFallbackFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-500 ${
            videoFailed ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {!videoFailed && (
        <video
          ref={videoRef}
          src="/intro/intro-video.mp4"
          poster="/intro/intro-fallback.jpg"
          autoPlay
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            video.currentTime = 0;
            const rate = computePlaybackRate(video.duration);
            video.defaultPlaybackRate = rate;
            video.playbackRate = rate;
          }}
          onEnded={startExit}
          onError={() => {
            setVideoFailed(true);
            startExit();
          }}
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
      )}

      {/* Subtle readability scrim preserving original video colors */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/30 to-black/70"
      />

      {/* Centered cinematic wordmark & subtitle */}
      <div
        className={`relative z-10 flex flex-col items-center px-6 text-center transition-transform duration-700 ease-out ${
          isExiting ? 'scale-[1.03]' : 'scale-100'
        }`}
      >
        <h1 className="font-intro select-none text-[clamp(3.75rem,16vw,10.5rem)] font-black uppercase leading-[0.88] tracking-[-0.055em] text-[#eef4ff] drop-shadow-[0_8px_40px_rgba(0,0,0,0.65)]">
          NAAVA
        </h1>
        <p className="mt-4 select-none text-sm font-medium tracking-[0.06em] text-white/90 drop-shadow-[0_2px_12px_rgba(0,0,0,0.75)] sm:mt-5 sm:text-base md:text-lg">
          Beyond the Sound
        </p>
      </div>

      {/* Minimal bottom loading indicator */}
      <div className="pointer-events-none absolute bottom-10 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-3 sm:bottom-12">
        <span className="intro-spinner h-7 w-7 rounded-full border-2 border-white/15 border-r-white border-t-white" aria-hidden="true" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/90 sm:text-xs">
          LOADING
        </span>
      </div>
    </div>
  );
}
