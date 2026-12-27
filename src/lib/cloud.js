import { mergeLibraries, sanitizeLibrary } from './library.js';

const DEFAULT_TIMEOUT_MS = 15000;
const TOKEN_PATTERN = /^\S{1,8192}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isLibrarySnapshot(value) {
  return (
    isPlainObject(value) &&
    typeof value.version === 'number' &&
    isPlainObject(value.likedSongs) &&
    Array.isArray(value.playlists) &&
    Array.isArray(value.recentlyPlayed) &&
    isPlainObject(value.preferences) &&
    isPlainObject(value.tombstones) &&
    isPlainObject(value.tombstones.liked) &&
    isPlainObject(value.tombstones.playlists) &&
    (value.tombstones.recent === null || typeof value.tombstones.recent === 'string')
  );
}

function sanitizeCloudUser(raw) {
  if (!isPlainObject(raw) || typeof raw.id !== 'string') return null;
  const id = raw.id.trim().slice(0, 80);
  if (!id) return null;
  const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase().slice(0, 254) : '';
  const displayName =
    typeof raw.displayName === 'string'
      ? raw.displayName.replace(/\s+/g, ' ').trim().slice(0, 80)
      : email
        ? email.split('@')[0]
        : 'Listener';
  return { id, email, displayName: displayName || 'Listener' };
}

function errorMessage(result, fallback) {
  if (isPlainObject(result?.data?.error) && typeof result.data.error.message === 'string') {
    return result.data.error.message;
  }
  return fallback;
}

export async function requestJson(
  path,
  { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {},
) {
  if (typeof fetchImpl !== 'function') {
    return { ok: false, status: 0, data: null, networkError: true };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { Accept: 'application/json' };
    const init = {
      method,
      credentials: 'same-origin',
      headers,
      signal: controller.signal,
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(path, init);
    const contentType =
      typeof response?.headers?.get === 'function'
        ? response.headers.get('content-type') || ''
        : '';
    let data = null;
    if (contentType.toLowerCase().includes('application/json')) {
      try {
        const text = typeof response.text === 'function' ? await response.text() : '';
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
    }
    return {
      ok: Boolean(response?.ok),
      status: Number(response?.status) || 0,
      data,
      networkError: false,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: null,
      networkError: true,
      aborted: error?.name === 'AbortError',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSession({ fetchImpl = globalThis.fetch } = {}) {
  const result = await requestJson('/api/auth/session', { fetchImpl });
  if (result.networkError || !result.ok || !isPlainObject(result.data)) {
    return {
      configured: false,
      user: null,
      unavailable: !result.networkError && result.status >= 500,
    };
  }
  if (result.data.configured !== true) {
    return { configured: false, user: null, unavailable: false };
  }
  return {
    configured: true,
    user: sanitizeCloudUser(result.data.user),
    unavailable: false,
  };
}

export async function loginAccount({ email, password }, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    fetchImpl,
  });
  if (!result.ok) {
    return { ok: false, error: errorMessage(result, 'Could not log in. Please try again.'), status: result.status };
  }
  const user = sanitizeCloudUser(result.data?.user);
  if (result.data?.configured !== true || !user) {
    return { ok: false, error: 'Account service returned an unexpected response.', status: result.status };
  }
  return { ok: true, user };
}

export async function signupAccount({ fullName, email, password }, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/signup', {
    method: 'POST',
    body: { fullName, email, password },
    fetchImpl,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: errorMessage(result, 'Could not create your account. Please try again.'),
      status: result.status,
    };
  }
  const user = sanitizeCloudUser(result.data?.user);
  if (result.data?.configured !== true) {
    return { ok: false, error: 'Account service returned an unexpected response.', status: result.status };
  }
  if (!user) {
    return {
      ok: true,
      user: null,
      requiresEmailConfirmation: Boolean(result.data.requiresEmailConfirmation),
    };
  }
  return { ok: true, user, requiresEmailConfirmation: false };
}

export async function verifySignupOtp({ email, token }, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/verify-otp', {
    method: 'POST',
    body: { email, token },
    fetchImpl,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: errorMessage(result, 'That verification code is invalid or expired. Request a new code.'),
      status: result.status,
      code: typeof result.data?.error?.code === 'string' ? result.data.error.code : '',
    };
  }
  const user = sanitizeCloudUser(result.data?.user);
  if (result.data?.configured !== true || !user) {
    return { ok: false, error: 'Account service returned an unexpected response.', status: result.status };
  }
  return { ok: true, user };
}

export async function resendSignupOtp({ email }, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/resend-otp', {
    method: 'POST',
    body: { email },
    fetchImpl,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: errorMessage(result, 'Could not send a new verification code. Please try again.'),
      status: result.status,
    };
  }
  return {
    ok: true,
    message:
      typeof result.data?.message === 'string'
        ? result.data.message
        : 'If this email is awaiting verification, a new 6-digit code has been sent.',
  };
}

export async function logoutAccount({ fetchImpl } = {}) {
  const result = await requestJson('/api/auth/logout', {
    method: 'POST',
    body: {},
    fetchImpl,
  });
  if (!result.ok) {
    return { ok: false, error: errorMessage(result, 'Could not log out. Please try again.'), status: result.status };
  }
  return { ok: true };
}

export async function recoverAccount({ email }, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/recover', {
    method: 'POST',
    body: { email },
    fetchImpl,
  });
  if (!result.ok) {
    return { ok: false, error: errorMessage(result, 'Could not send a reset email. Please try again.'), status: result.status };
  }
  return {
    ok: true,
    message:
      typeof result.data?.message === 'string'
        ? result.data.message
        : 'If an account exists for that email, a password reset link has been sent.',
  };
}

export async function updateAccountPassword({ password }, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/password', {
    method: 'POST',
    body: { password },
    fetchImpl,
  });
  if (!result.ok) {
    return { ok: false, error: errorMessage(result, 'Could not update your password. Please try again.'), status: result.status };
  }
  return { ok: true, user: sanitizeCloudUser(result.data?.user) };
}

export async function exchangeAuthCallback(tokens, { fetchImpl } = {}) {
  const result = await requestJson('/api/auth/callback', {
    method: 'POST',
    body: tokens,
    fetchImpl,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: errorMessage(result, 'This sign-in link is invalid or has expired.'),
      status: result.status,
    };
  }
  const user = sanitizeCloudUser(result.data?.user);
  if (!user) {
    return { ok: false, error: 'Account service returned an unexpected response.', status: result.status };
  }
  return { ok: true, user, recovery: Boolean(result.data?.recovery) };
}

export const GOOGLE_AUTH_PATH = '/api/auth/google';

export function startGoogleAuth({
  location = typeof window !== 'undefined' ? window.location : null,
} = {}) {
  if (!location || typeof location.assign !== 'function') return false;
  location.assign(GOOGLE_AUTH_PATH);
  return true;
}

export function parseAuthCallbackHash(hash) {
  const raw = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
  if (!raw) return { tokens: null, error: '' };
  let params;
  try {
    params = new URLSearchParams(raw);
  } catch {
    return { tokens: null, error: '' };
  }
  const error = params.get('error_description') || params.get('error') || '';
  if (error) {
    return { tokens: null, error: error.slice(0, 240) };
  }
  const accessToken = params.get('access_token') || '';
  const refreshToken = params.get('refresh_token') || '';
  if (!accessToken && !refreshToken) return { tokens: null, error: '' };
  if (!TOKEN_PATTERN.test(accessToken) || !TOKEN_PATTERN.test(refreshToken)) {
    return { tokens: null, error: 'This sign-in link is incomplete or invalid.' };
  }
  const type = (params.get('type') || '').slice(0, 40);
  return {
    tokens: { access_token: accessToken, refresh_token: refreshToken, type },
    error: '',
  };
}

export function parseOAuthCallbackQuery(search) {
  const raw = typeof search === 'string' ? search.replace(/^\?/, '') : '';
  if (!raw) return { handled: false, error: '', cleanSearch: '' };
  let params;
  try {
    params = new URLSearchParams(raw);
  } catch {
    return { handled: false, error: '', cleanSearch: '' };
  }
  if (!params.has('auth_error')) {
    return { handled: false, error: '', cleanSearch: '' };
  }
  const marker = (params.get('auth_error') || '').toLowerCase();
  params.delete('auth_error');
  const remaining = params.toString();
  return {
    handled: true,
    error:
      marker === 'google_cancelled'
        ? 'Google sign-in was cancelled.'
        : 'Google sign-in could not be completed. Please try again.',
    cleanSearch: remaining ? `?${remaining}` : '',
  };
}

export async function fetchCloudLibrary({ fetchImpl } = {}) {
  const result = await requestJson('/api/sync', { fetchImpl });
  if (!result.ok) {
    return {
      ok: false,
      error: errorMessage(result, 'Cloud library is temporarily unavailable.'),
      status: result.status,
    };
  }
  if (!isLibrarySnapshot(result.data?.library)) {
    return { ok: false, error: 'Cloud sync returned an unexpected library.', status: result.status };
  }
  return { ok: true, library: sanitizeLibrary(result.data.library) };
}

export async function pushCloudLibrary(library, { fetchImpl } = {}) {
  const payload = sanitizeLibrary(library);
  const result = await requestJson('/api/sync', {
    method: 'POST',
    body: { library: payload },
    fetchImpl,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: errorMessage(result, 'Cloud sync failed. Your local library was not changed.'),
      status: result.status,
    };
  }
  if (!isLibrarySnapshot(result.data?.library)) {
    return {
      ok: false,
      error: 'Cloud sync returned an unexpected response. Your local library was not changed.',
      status: result.status,
    };
  }
  return {
    ok: true,
    library: sanitizeLibrary(result.data.library),
    syncedAt: typeof result.data.syncedAt === 'string' ? result.data.syncedAt : '',
  };
}

export function mergeCloudLibrary(localLibrary, remoteLibrary, now = new Date().toISOString()) {
  return mergeLibraries(localLibrary, remoteLibrary, now);
}

function sortedObjectEntries(object) {
  return Object.keys(object)
    .sort()
    .map((key) => [key, object[key]]);
}

/**
 * Stable semantic signature used to detect whether a local library differs
 * from the canonical server copy after a sync request.
 */
export function librarySignature(raw, now = '1970-01-01T00:00:00.000Z') {
  const library = sanitizeLibrary(raw, now);
  return JSON.stringify({
    version: library.version,
    likedSongs: sortedObjectEntries(library.likedSongs),
    playlists: library.playlists,
    recentlyPlayed: library.recentlyPlayed,
    preferences: library.preferences,
    tombstones: {
      liked: sortedObjectEntries(library.tombstones.liked),
      playlists: sortedObjectEntries(library.tombstones.playlists),
      recent: library.tombstones.recent,
    },
    updatedAt: library.updatedAt,
  });
}

export function syncStatusLabel(syncState) {
  switch (syncState?.status) {
    case 'syncing':
      return 'Syncing…';
    case 'pending':
      return 'Sync pending';
    case 'synced':
      return 'Synced';
    case 'error':
      return syncState.retrying ? 'Sync failed · retry scheduled' : 'Sync failed';
    default:
      return 'Local library';
  }
}
