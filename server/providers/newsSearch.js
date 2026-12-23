// Latest news for a typed country, city or topic. Keyless: Google News RSS
// in the page's language, then GDELT when Google does not answer.
//
// GET /api/news-search?q=<2-120 characters>[&days=1|7|30][&lang=<locale>]
//   200 { query, days, source, items: [{title, url, source, publishedMs}],
//         fetchedAt } newest first; no items is a true "nothing found"
//   400 bad parameters · 429 too many · 502 { error: 'news_unavailable' }
//
// The upstream addresses are fixed here; only the words come from the page.

import { parseNewsRss } from '../../src/layers/countryMedia/model.js';
import { normalizeRegionalArticles } from '../../src/data/regionalModel.js';
import { clientKey, makeRateLimiter } from './common/rate-limit.js';
import { sameSiteGated } from './common/same-site.js';
import { fetchRegionalJson, fetchRegionalText } from './regional/http.js';

const MINUTE = 60_000;
const KEEP_MS = 10 * MINUTE;
/** After every source fails, the same search is not sent on for this long. */
const RETRY_MS = MINUTE;
const MAX_ENTRIES = 200;
const MAX_ITEMS = 40;
/** Google answers about 100, by relevance; the newest are picked from all. */
const MAX_READ = 100;
const GOOGLE_TIMEOUT_MS = 12_000;
// GDELT often takes 20 s.
const GDELT_TIMEOUT_MS = 25_000;
/** A feed's clock may run a little ahead. */
const FUTURE_SLACK_MS = 10 * MINUTE;
const HEADERS = Object.freeze({ 'User-Agent': 'AHM3NIX-OSINT/0.1' });
const DAYS = Object.freeze([1, 7, 30]);

/** Page language → Google News edition (hl, gl, ceid). */
const EDITIONS = Object.freeze({
  en: ['en-US', 'US', 'US:en'],
  ar: ['ar', 'SA', 'SA:ar'],
  de: ['de', 'DE', 'DE:de'],
  es: ['es', 'ES', 'ES:es'],
  fr: ['fr', 'FR', 'FR:fr'],
  he: ['he', 'IL', 'IL:he'],
  it: ['it', 'IT', 'IT:it'],
  ja: ['ja', 'JP', 'JP:ja'],
  pt: ['pt-BR', 'BR', 'BR:pt-419'],
  ru: ['ru', 'RU', 'RU:ru'],
  sv: ['sv', 'SE', 'SE:sv'],
  uk: ['uk', 'UA', 'UA:uk'],
  'zh-CN': ['zh-CN', 'CN', 'CN:zh-Hans'],
  'zh-Hant': ['zh-TW', 'TW', 'TW:zh-Hant'],
});

/**
 * The words to search for: quotes, brackets and the feeds' own `name:`
 * operators are plain spaces, so a search stays inside its time window.
 */
function searchWords(raw) {
  return String(raw ?? '')
    .replace(/[\p{C}"\\()<>:]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Newest first, inside the window, one per title. */
function recent(items, { now, days }) {
  const seen = new Set();
  return items
    .filter(
      ({ publishedMs }) =>
        publishedMs !== null &&
        publishedMs >= now - days * 24 * 60 * MINUTE &&
        publishedMs <= now + FUTURE_SLACK_MS,
    )
    .sort((a, b) => b.publishedMs - a.publishedMs)
    .filter(({ title }) => {
      const key = title.toLowerCase();
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, MAX_ITEMS);
}

/**
 * Vite plugin serving `/api/news-search`.
 * @param {{fetchImpl?: typeof fetch, now?: () => number}} [options]
 */
export function newsSearchProxy({
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
} = {}) {
  const allow = makeRateLimiter({
    windowMs: MINUTE,
    max: 20,
    globalMax: 60,
  });
  const cache = new Map();
  const inFlight = new Map();

  async function google(query, days, lang) {
    const [hl, gl, ceid] = EDITIONS[lang];
    const params = new URLSearchParams({
      q: `${query} when:${days}d`,
      hl,
      gl,
      ceid,
    });
    const xml = await fetchRegionalText(
      `https://news.google.com/rss/search?${params}`,
      { headers: HEADERS, timeoutMs: GOOGLE_TIMEOUT_MS, fetchImpl },
    );
    // A consent or error page is not an empty result.
    if (!/<rss[\s>]/i.test(xml)) throw new Error('news_malformed');
    return { source: 'Google News', items: parseNewsRss(xml, MAX_READ) };
  }

  async function gdelt(query, days) {
    const params = new URLSearchParams({
      query,
      mode: 'artlist',
      format: 'json',
      maxrecords: String(MAX_READ),
      sort: 'datedesc',
      timespan: `${days}d`,
    });
    const payload = await fetchRegionalJson(
      `https://api.gdeltproject.org/api/v2/doc/doc?${params}`,
      { headers: HEADERS, timeoutMs: GDELT_TIMEOUT_MS, fetchImpl },
    );
    return {
      source: 'GDELT',
      items: normalizeRegionalArticles(payload, MAX_READ).map((article) => {
        const at = Date.parse(article.publishedAt ?? '');
        return {
          title: article.title,
          url: article.url,
          source: article.domain || null,
          publishedMs: Number.isFinite(at) ? at : null,
        };
      }),
    };
  }

  async function load(query, days, lang) {
    const { source, items } = await google(query, days, lang).catch(() =>
      gdelt(query, days),
    );
    const at = now();
    return {
      query,
      days,
      source,
      items: recent(items, { now: at, days }),
      fetchedAt: at,
    };
  }

  function remember(key, entry) {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  }

  async function find(query, days, lang) {
    const key = `${lang}|${days}|${query.toLowerCase()}`;
    const kept = cache.get(key);
    if (kept && now() < kept.until) return kept.body;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = load(query, days, lang)
        .then(
          (body) => {
            remember(key, { body, until: now() + KEEP_MS });
            return body;
          },
          () => {
            remember(key, { body: null, until: now() + RETRY_MS });
            return null;
          },
        )
        .finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  }

  async function handler(req, res) {
    const json = (status, value) => {
      if (res.destroyed) return;
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...(status === 405 ? { Allow: 'GET' } : {}),
        ...(status === 429 ? { 'Retry-After': '60' } : {}),
      });
      res.end(JSON.stringify(value));
    };
    if (req.method !== 'GET') return json(405, { error: 'method_not_allowed' });
    const [path, search = ''] = (req.url || '/').split('?');
    if (path !== '/' && path !== '')
      return json(404, { error: 'unknown_route' });
    const params = new URLSearchParams(search);
    const query = searchWords(params.get('q'));
    const days = Number(params.get('days') ?? 7);
    const lang = params.get('lang') ?? 'en';
    if (
      query.length < 2 ||
      query.length > 120 ||
      !DAYS.includes(days) ||
      !Object.hasOwn(EDITIONS, lang)
    )
      return json(400, { error: 'bad_request' });
    if (!allow(clientKey(req))) return json(429, { error: 'rate_limited' });
    const body = await find(query, days, lang);
    return body ? json(200, body) : json(502, { error: 'news_unavailable' });
  }

  const gated = sameSiteGated(handler);
  return {
    name: 'news-search',
    configureServer({ middlewares }) {
      middlewares.use('/api/news-search', gated);
    },
    configurePreviewServer({ middlewares }) {
      middlewares.use('/api/news-search', gated);
    },
  };
}
