const DEFAULT_JSON_BODY_LIMIT = 32 * 1024;

export function sendJson(res, status, body, headers = {}) {
  const serialized = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  res.end(serialized);
}

export function sendError(res, status, code, message, headers = {}) {
  sendJson(
    res,
    status,
    { error: { code, message } },
    { 'Cache-Control': 'no-store', ...headers },
  );
}

export function sendRedirect(res, location, headers = {}, status = 302) {
  res.statusCode = status;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value);
  }
  res.end();
}

export function firstHeader(value) {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : '';
}

export function getClientIp(req) {
  const forwarded = firstHeader(req.headers?.['x-forwarded-for']);
  if (forwarded.trim()) return forwarded.split(',')[0].trim();
  const realIp = firstHeader(req.headers?.['x-real-ip']);
  if (realIp.trim()) return realIp.trim();
  return req.socket?.remoteAddress || 'unknown';
}

export function isSecureRequest(req) {
  const proto = firstHeader(req.headers?.['x-forwarded-proto']).split(',')[0].trim().toLowerCase();
  if (proto) return proto === 'https';
  return Boolean(req.socket?.encrypted);
}

export function isOriginAllowed(req) {
  const origin = firstHeader(req.headers?.origin).trim();
  if (!origin) return true;
  const forwardedHost = firstHeader(req.headers?.['x-forwarded-host']).split(',')[0].trim();
  const host = forwardedHost || firstHeader(req.headers?.host).split(',')[0].trim();
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.host.toLowerCase() === host.toLowerCase()
      : false;
  } catch {
    return false;
  }
}

export function hasJsonContentType(req) {
  const contentType = firstHeader(req.headers?.['content-type']).trim();
  return /^application\/json(?:\s*;|$)/i.test(contentType);
}

export function parseCookies(req) {
  const header = firstHeader(req.headers?.cookie);
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    const rawValue = part.slice(separator + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

export function serializeCookie(
  name,
  value,
  { maxAge, secure = false, path = '/' } = {},
) {
  const cookiePath =
    typeof path === 'string' && path.startsWith('/') && !/[\s;\r\n]/.test(path) ? path : '/';
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${cookiePath}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (Number.isFinite(maxAge)) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  }
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function bodyTooLargeError() {
  const error = new Error('Request body is too large.');
  error.code = 'BODY_TOO_LARGE';
  return error;
}

export async function readJsonBody(req, { maxBytes = DEFAULT_JSON_BODY_LIMIT, allowEmpty = false } = {}) {
  const declaredLength = Number.parseInt(firstHeader(req.headers?.['content-length']), 10);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw bodyTooLargeError();
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) throw bodyTooLargeError();
    chunks.push(buffer);
  }

  if (total === 0) {
    if (allowEmpty) return { value: {} };
    return { error: ['INVALID_BODY', 'A JSON request body is required.'] };
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return { error: ['INVALID_JSON', 'Request body must be valid JSON.'] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { error: ['INVALID_BODY', 'Request body must be a JSON object.'] };
  }
  return { value: parsed };
}

export function hasOnlyKeys(body, allowedKeys) {
  const allowed = new Set(allowedKeys);
  return Object.keys(body || {}).every((key) => allowed.has(key));
}

export function createRateLimiter({ windowMs, max, now = Date.now }) {
  const buckets = new Map();
  const maxEntries = 5000;

  return {
    consume(key) {
      const timestamp = now();
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= timestamp) {
        bucket = { count: 0, resetAt: timestamp + windowMs };
      }
      if (bucket.count >= max) {
        return {
          allowed: false,
          retryAfter: Math.max(1, Math.ceil((bucket.resetAt - timestamp) / 1000)),
        };
      }
      bucket.count += 1;
      buckets.delete(key);
      buckets.set(key, bucket);
      if (buckets.size > maxEntries) {
        const oldestKey = buckets.keys().next().value;
        buckets.delete(oldestKey);
      }
      return { allowed: true, retryAfter: 0 };
    },
  };
}
