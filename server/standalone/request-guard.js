import { admitSameSiteKeyless } from '../providers/common/same-site.js';

const GUARDED_ROUTE = /^\/(?:api|mcp)(?:[/.]|$)/i;

function answer(res, status, error) {
  if (res.headersSent) return void res.destroy?.();
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error }));
}

/** Whether a handler can read this target: `//`, for one, is not a URL. */
function isReadableTarget(url) {
  return URL.canParse(url || '/', 'http://localhost');
}

/**
 * Wrap one route handler. A target no handler can parse is answered 400, and
 * a handler that throws or rejects is answered 500. The router ignores a
 * returned promise, so without this one rejected request ends the process.
 */
export function guardedHandler(handler, route = '') {
  const failed = (res, error) => {
    console.error(`[request-guard] ${route} failed:`, error?.name || 'Error');
    answer(res, 500, 'Internal server error');
  };
  return function guarded(req, res, next) {
    if (!isReadableTarget(req.url)) return answer(res, 400, 'Bad request');
    try {
      const result = handler.call(this, req, res, next);
      if (typeof result?.then === 'function')
        return result.then(undefined, (error) => failed(res, error));
      return result;
    } catch (error) {
      return failed(res, error);
    }
  };
}

/**
 * Vite plugin guarding every `/api` and `/mcp` route on the dev and preview
 * servers. It installs before the providers, so the routes they mount
 * afterwards are wrapped, and refuses `/api` requests other websites make:
 * they cannot read an answer, but could still spend a provider's quota.
 */
export function requestGuardPlugin() {
  const install = ({ middlewares }) => {
    const use = middlewares.use.bind(middlewares);
    middlewares.use = (route, ...handlers) =>
      typeof route === 'string' && GUARDED_ROUTE.test(route)
        ? use(
            route,
            ...handlers.map((handler) =>
              typeof handler === 'function' && handler.length < 4
                ? guardedHandler(handler, route)
                : handler,
            ),
          )
        : use(route, ...handlers);
    middlewares.use('/api', (req, res, next) => {
      if (!admitSameSiteKeyless(req, res)) next();
    });
  };
  return {
    name: 'request-guard',
    enforce: 'pre',
    configureServer: install,
    configurePreviewServer: install,
  };
}
