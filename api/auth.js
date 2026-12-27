import { createAuthHandlers } from '../server/auth.js';
import { sendError } from '../server/http.js';

const AUTH_ROUTE_QUERY_PARAM = '__naava_route';
const AUTH_ROUTE_PATH_PREFIX = '/api/auth/';

// Vercel rewrites every public /api/auth/* path to this single function with
// an explicit route token. The public URLs, methods, and handler behavior are
// unchanged; keeping the mapping explicit avoids any catch-all routing.
export const AUTH_ROUTE_ACTIONS = Object.freeze({
  session: 'session',
  login: 'login',
  signup: 'signup',
  'verify-otp': 'verifyOtp',
  'resend-otp': 'resendOtp',
  logout: 'logout',
  recover: 'recover',
  password: 'password',
  google: 'google',
  callback: 'callback',
});

function resolveRouteName(req) {
  let parsed;
  try {
    parsed = new URL(typeof req.url === 'string' && req.url ? req.url : '/', 'http://localhost');
  } catch {
    return '';
  }

  const queryRoutes = parsed.searchParams.getAll(AUTH_ROUTE_QUERY_PARAM);
  if (parsed.pathname.startsWith(AUTH_ROUTE_PATH_PREFIX)) {
    const pathRoute = parsed.pathname.slice(AUTH_ROUTE_PATH_PREFIX.length);
    if (queryRoutes.length > 1) return '';
    // Vercel rewrites keep the original public path and append the destination
    // query token; accept both only when they identify the same action.
    if (queryRoutes.length === 1 && queryRoutes[0] !== pathRoute) return '';
    return pathRoute;
  }
  if (queryRoutes.length !== 1) return '';
  return queryRoutes[0];
}

export function createAuthRouteHandler(options = {}) {
  const handlers = options.handlers || createAuthHandlers(options);

  return async function authRouteHandler(req, res) {
    try {
      const routeName = resolveRouteName(req);
      const handlerName = Object.hasOwn(AUTH_ROUTE_ACTIONS, routeName)
        ? AUTH_ROUTE_ACTIONS[routeName]
        : '';
      if (!handlerName) {
        sendError(res, 404, 'NOT_FOUND', 'Not found.');
        return;
      }
      const handler = handlers[handlerName];
      if (typeof handler !== 'function') {
        throw new TypeError('Missing auth route handler.');
      }
      await handler(req, res);
    } catch {
      if (!res.headersSent) {
        sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };
}

export default createAuthRouteHandler();
