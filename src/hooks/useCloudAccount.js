import { useCallback, useEffect, useRef, useState } from 'react';
import {
  exchangeAuthCallback,
  fetchSession,
  librarySignature,
  loginAccount,
  logoutAccount,
  mergeCloudLibrary,
  parseAuthCallbackHash,
  parseOAuthCallbackQuery,
  pushCloudLibrary,
  recoverAccount,
  resendSignupOtp,
  signupAccount,
  startGoogleAuth,
  updateAccountPassword,
  verifySignupOtp,
} from '../lib/cloud.js';

const SYNC_DEBOUNCE_MS = 900;
const RETRY_DELAYS_MS = [3000, 8000, 20000];

const nowIso = () => new Date().toISOString();

const INITIAL_SESSION = {
  status: 'checking',
  configured: false,
  user: null,
  unavailable: false,
};

const INITIAL_SYNC = {
  status: 'local',
  lastSyncedAt: '',
  libraryUpdatedAt: '',
  error: '',
  attempt: 0,
  retrying: false,
};

function isRetryableStatus(status) {
  return status === 0 || status === 429 || status >= 500;
}

export function useCloudAccount({
  library,
  replaceLibrary,
  onAccountActivated,
  onAccountCleared,
  onRecovery,
  onOAuthError,
} = {}) {
  const [session, setSession] = useState(INITIAL_SESSION);
  const [syncState, setSyncState] = useState(INITIAL_SYNC);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [notice, setNotice] = useState('');

  const sessionRef = useRef(INITIAL_SESSION);
  const libraryRef = useRef(library);
  const replaceLibraryRef = useRef(replaceLibrary);
  const onAccountActivatedRef = useRef(onAccountActivated);
  const onAccountClearedRef = useRef(onAccountCleared);
  const onRecoveryRef = useRef(onRecovery);
  const onOAuthErrorRef = useRef(onOAuthError);
  const lastSyncedRef = useRef(null);
  const syncingRef = useRef(false);
  const queuedSyncRef = useRef(false);
  const syncTimerRef = useRef(null);
  const retryAttemptRef = useRef(0);
  const authEpochRef = useRef(0);
  const mountedRef = useRef(true);
  const runSyncRef = useRef(() => {});

  const updateSession = useCallback((next) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const scheduleSync = useCallback((delay) => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      runSyncRef.current();
    }, Math.max(0, delay));
  }, []);

  const runSync = useCallback(async () => {
    if (!mountedRef.current) return;
    const activeSession = sessionRef.current;
    if (!activeSession.configured || !activeSession.user) return;
    if (syncingRef.current) {
      queuedSyncRef.current = true;
      return;
    }
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }

    syncingRef.current = true;
    const epoch = authEpochRef.current;
    const sentLibrary = libraryRef.current;
    setSyncState((previous) => ({
      ...previous,
      status: 'syncing',
      error: '',
      retrying: false,
    }));

    let result;
    try {
      result = await pushCloudLibrary(sentLibrary);
    } catch {
      result = {
        ok: false,
        status: 0,
        error: 'Cloud sync failed. Your local library was not changed.',
      };
    }
    if (!mountedRef.current || epoch !== authEpochRef.current) return;

    if (!result.ok) {
      syncingRef.current = false;
      queuedSyncRef.current = false;
      if (result.status === 401) {
        authEpochRef.current += 1;
        retryAttemptRef.current = 0;
        lastSyncedRef.current = null;
        onAccountClearedRef.current?.();
        updateSession({ status: 'ready', configured: true, user: null, unavailable: false });
        setSyncState({ ...INITIAL_SYNC, error: result.error });
        setNotice(result.error || 'Your session expired. Log in again to continue syncing.');
        return;
      }

      const attempt = retryAttemptRef.current;
      const willRetry = isRetryableStatus(result.status) && attempt < RETRY_DELAYS_MS.length;
      const nextAttempt = willRetry ? attempt + 1 : attempt;
      retryAttemptRef.current = nextAttempt;
      setSyncState((previous) => ({
        status: 'error',
        lastSyncedAt: previous.lastSyncedAt,
        libraryUpdatedAt: previous.libraryUpdatedAt,
        error: result.error,
        attempt: nextAttempt,
        retrying: willRetry,
      }));
      if (willRetry) {
        scheduleSync(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
      }
      return;
    }

    try {
      // Merge the latest local state again so edits made while the request was
      // in flight are preserved, and only replace local data after the server
      // confirms the sync succeeded.
      const merged = mergeCloudLibrary(libraryRef.current, result.library, nowIso());
      const replaced = replaceLibraryRef.current ? replaceLibraryRef.current(merged) : merged;
      lastSyncedRef.current = replaced;
      retryAttemptRef.current = 0;
      syncingRef.current = false;

      const stillPending = librarySignature(merged) !== librarySignature(result.library);
      const shouldQueue = queuedSyncRef.current;
      queuedSyncRef.current = false;
      setSyncState({
        status: stillPending ? 'pending' : 'synced',
        lastSyncedAt: result.syncedAt || nowIso(),
        libraryUpdatedAt: result.library.updatedAt,
        error: '',
        attempt: 0,
        retrying: false,
      });
      if (stillPending || shouldQueue) {
        scheduleSync(stillPending ? 60 : 0);
      }
    } catch {
      syncingRef.current = false;
      queuedSyncRef.current = false;
      setSyncState((previous) => ({
        status: 'error',
        lastSyncedAt: previous.lastSyncedAt,
        libraryUpdatedAt: previous.libraryUpdatedAt,
        error: 'Cloud sync failed to update the local library. Your data was not deleted.',
        attempt: 0,
        retrying: false,
      }));
    }
  }, [scheduleSync, updateSession]);

  useEffect(() => {
    runSyncRef.current = runSync;
  }, [runSync]);

  useEffect(() => {
    libraryRef.current = library;
    if (library === lastSyncedRef.current) return;
    if (!sessionRef.current.configured || !sessionRef.current.user) return;
    // The pending status is derived below from the newer library.updatedAt;
    // this effect only schedules the debounced sync request.
    scheduleSync(SYNC_DEBOUNCE_MS);
  }, [library, scheduleSync]);

  useEffect(() => {
    replaceLibraryRef.current = replaceLibrary;
  }, [replaceLibrary]);

  useEffect(() => {
    onAccountActivatedRef.current = onAccountActivated;
  }, [onAccountActivated]);

  useEffect(() => {
    onAccountClearedRef.current = onAccountCleared;
  }, [onAccountCleared]);

  useEffect(() => {
    onRecoveryRef.current = onRecovery;
  }, [onRecovery]);

  useEffect(() => {
    onOAuthErrorRef.current = onOAuthError;
  }, [onOAuthError]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, []);

  const clearNotice = useCallback(() => {
    setNotice('');
  }, []);

  const activateUser = useCallback((user) => {
    authEpochRef.current += 1;
    syncingRef.current = false;
    queuedSyncRef.current = false;
    retryAttemptRef.current = 0;
    lastSyncedRef.current = null;
    setNotice('');
    setRecoveryMode(false);
    onAccountActivatedRef.current?.(user);
    updateSession({ status: 'ready', configured: true, user, unavailable: false });
    setSyncState((previous) => ({
      ...previous,
      status: 'pending',
      error: '',
      retrying: false,
    }));
    scheduleSync(0);
  }, [scheduleSync, updateSession]);

  const login = useCallback(async (credentials) => {
    const result = await loginAccount(credentials);
    if (!result.ok) return result;
    activateUser(result.user);
    return result;
  }, [activateUser]);

  const signup = useCallback(async (details) => {
    const result = await signupAccount(details);
    if (!result.ok) return result;
    if (result.user) activateUser(result.user);
    else clearNotice();
    return result;
  }, [activateUser, clearNotice]);

  const verifyOtp = useCallback(async (details) => {
    const result = await verifySignupOtp(details);
    if (!result.ok) return result;
    activateUser(result.user);
    return result;
  }, [activateUser]);

  const resendOtp = useCallback(async ({ email }) => resendSignupOtp({ email }), []);

  const startGoogle = useCallback(() => startGoogleAuth(), []);

  const logout = useCallback(async () => {
    const result = await logoutAccount();
    if (!result.ok) return result;
    authEpochRef.current += 1;
    syncingRef.current = false;
    queuedSyncRef.current = false;
    retryAttemptRef.current = 0;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    lastSyncedRef.current = null;
    setNotice('');
    setRecoveryMode(false);
    onAccountClearedRef.current?.();
    updateSession({ status: 'ready', configured: true, user: null, unavailable: false });
    setSyncState(INITIAL_SYNC);
    return { ok: true };
  }, [updateSession]);

  const recover = useCallback(async ({ email }) => {
    const result = await recoverAccount({ email });
    if (result.ok) setNotice('');
    return result;
  }, []);

  const updatePassword = useCallback(async ({ password }) => {
    const result = await updateAccountPassword({ password });
    if (!result.ok) return result;
    if (result.user) {
      updateSession({ ...sessionRef.current, user: result.user });
    }
    setRecoveryMode(false);
    setNotice('');
    return result;
  }, [updateSession]);

  const retrySync = useCallback(() => {
    if (!sessionRef.current.configured || !sessionRef.current.user) return;
    retryAttemptRef.current = 0;
    setSyncState((previous) => ({
      ...previous,
      status: 'pending',
      error: '',
      retrying: false,
    }));
    scheduleSync(0);
  }, [scheduleSync]);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      if (typeof window !== 'undefined' && window.location.search) {
        const oauthResult = parseOAuthCallbackQuery(window.location.search);
        if (oauthResult.handled) {
          const cleanUrl = `${window.location.pathname}${oauthResult.cleanSearch}${window.location.hash}`;
          window.history.replaceState(null, '', cleanUrl);
          if (oauthResult.error && !cancelled) {
            setNotice(oauthResult.error);
            onOAuthErrorRef.current?.();
          }
        }
      }

      if (typeof window !== 'undefined' && window.location.hash) {
        const parsed = parseAuthCallbackHash(window.location.hash);
        if (parsed.tokens || parsed.error) {
          const cleanUrl = `${window.location.pathname}${window.location.search}`;
          window.history.replaceState(null, '', cleanUrl);
          if (parsed.error) {
            if (!cancelled) setNotice(parsed.error);
          } else if (parsed.tokens) {
            const exchanged = await exchangeAuthCallback(parsed.tokens);
            if (cancelled) return;
            if (exchanged.ok) {
              authEpochRef.current += 1;
              syncingRef.current = false;
              queuedSyncRef.current = false;
              retryAttemptRef.current = 0;
              lastSyncedRef.current = null;
              onAccountActivatedRef.current?.(exchanged.user);
              updateSession({
                status: 'ready',
                configured: true,
                user: exchanged.user,
                unavailable: false,
              });
              if (exchanged.recovery) {
                setRecoveryMode(true);
                onRecoveryRef.current?.();
              }
              scheduleSync(0);
              return;
            }
            setNotice(exchanged.error);
          }
        }
      }

      const sessionResult = await fetchSession();
      if (cancelled) return;
      const nextSession = {
        status: 'ready',
        configured: Boolean(sessionResult.configured),
        user: sessionResult.configured ? sessionResult.user : null,
        unavailable: Boolean(sessionResult.unavailable),
      };
      updateSession(nextSession);
      if (nextSession.user) {
        onAccountActivatedRef.current?.(nextSession.user);
        scheduleSync(0);
      } else {
        onAccountClearedRef.current?.();
      }
    };

    boot();
    return () => {
      cancelled = true;
    };
  }, [scheduleSync, updateSession]);

  const effectiveSyncState =
    session.user &&
    syncState.status === 'synced' &&
    Date.parse(library?.updatedAt || '') > Date.parse(syncState.libraryUpdatedAt || '')
      ? { ...syncState, status: 'pending' }
      : syncState;

  return {
    configured: session.configured,
    unavailable: session.unavailable,
    checking: session.status === 'checking',
    user: session.user,
    syncState: effectiveSyncState,
    recoveryMode,
    notice,
    clearNotice,
    login,
    signup,
    verifyOtp,
    resendOtp,
    startGoogle,
    logout,
    recover,
    updatePassword,
    retrySync,
  };
}
