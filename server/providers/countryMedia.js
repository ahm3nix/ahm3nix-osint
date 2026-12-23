// The Country media layer's route: for the country at a point (or by its ISO
// code), its TV channels on YouTube and its most-followed public figures from
// Wikidata (CC0), and its top headlines from Google News. Keyless. Every
// upstream URL is built here from a country the bundled Natural Earth pack
// knows, so a request can never point the server anywhere else.
//
// GET /api/country-media?country=PK | ?lat=<deg>&lon=<deg> [&parts=a,b]
//   200 { country: {code, name}, channels, headlines, influencers, fetchedAt }
//       each section { status: 'ok'|'error', items: [] }
//   `parts` (any of channels, headlines, influencers) limits the answer to
//   those sections, so the page can show the fast ones before the slow one.
//   A point at sea takes the nearest country within 300 km.
//   400 bad parameters · 404 { error: 'no_country' } at sea · 502 all failed

import {
  channelsQuery,
  influencerAccountsQuery,
  newsFeedUrl,
  parseNewsRss,
  reduceChannels,
  reduceInfluencers,
  topPeopleIds,
  topPeopleQuery,
} from '../../src/layers/countryMedia/model.js';
import {
  countryAt as naturalEarthCountryAt,
  countryByCode as naturalEarthCountryByCode,
} from './news/areas.js';
import {
  readCappedResponseText,
  readResponseJsonCapped,
} from './common/http.js';
import { clientKey, makeRateLimiter } from './common/rate-limit.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** How long each section's answer is kept. */
const TTL_MS = Object.freeze({
  headlines: 15 * MINUTE,
  channels: 24 * HOUR,
  influencers: 24 * HOUR,
});
/**
 * A point at sea looks this far, in steps, for the nearest country. A place
 * found by search is framed a little above the screen's middle, so on a coast
 * (Japan, Karachi, New York) the exact centre is often water.
 */
const NEAR_COAST_STEPS_KM = Object.freeze([50, 100, 150, 200, 250, 300]);
const COMPASS = Object.freeze(Array.from({ length: 16 }, (_, i) => i * 22.5));
/** The sections, in answer order. */
const SECTIONS = Object.freeze(['channels', 'headlines', 'influencers']);
/** After a section fails for a country it is not asked again for this long. */
const RETRY_MS = 5 * MINUTE;
/** Countries remembered at most per section, the oldest dropped first. */
const MAX_ENTRIES = 300;
// Wikidata's own limit is 60 s; it is often slow, rarely that slow.
const WIKIDATA_TIMEOUT_MS = 45_000;
const NEWS_TIMEOUT_MS = 15_000;
const MIB = 1024 * 1024;
const SPARQL = 'https://query.wikidata.org/sparql?';
// QLever's public Wikidata mirror (University of Freiburg). The top-people
// query takes Wikidata 22-65 s for a large country (Germany, the US) and
// often times out; QLever answers it in about a second. Measured 2026-12-07.
const QLEVER = 'https://qlever.dev/api/wikidata?';
const QLEVER_TIMEOUT_MS = 15_000;
// Wikidata's query service declares these itself; QLever needs them stated.
const WIKIDATA_PREFIXES =
  'PREFIX wd: <http://www.wikidata.org/entity/> ' +
  'PREFIX wdt: <http://www.wikidata.org/prop/direct/> ' +
  'PREFIX p: <http://www.wikidata.org/prop/> ' +
  'PREFIX ps: <http://www.wikidata.org/prop/statement/> ';
// Wikimedia asks automated clients to name themselves.
const USER_AGENT =
  'AHM3NIX OSINT country media layer (https://github.com/ahm3nix/ahm3nix-osint)';

/**
 * Vite plugin serving `/api/country-media`.
 * @param {{fetchImpl?: typeof fetch, now?: () => number,
 *   countryAt?: (lat: number, lon: number) => ({code: string, name: string}|null),
 *   countryByCode?: (code: string) => ({code: string, name: string}|null)}} [options]
 */
export function countryMediaProxy({
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  countryAt = naturalEarthCountryAt,
  countryByCode = naturalEarthCountryByCode,
} = {}) {
  const allow = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 600 });
  /** section → Map(code → {value, at} | {retryAt}) */
  const cache = {
    headlines: new Map(),
    channels: new Map(),
    influencers: new Map(),
  };
  const inFlight = new Map();

  async function sparql(query, { endpoint = SPARQL } = {}) {
    const qlever = endpoint === QLEVER;
    const signal = AbortSignal.timeout(
      qlever ? QLEVER_TIMEOUT_MS : WIKIDATA_TIMEOUT_MS,
    );
    const url = qlever
      ? `${QLEVER}${new URLSearchParams({ query: WIKIDATA_PREFIXES + query })}`
      : `${SPARQL}${new URLSearchParams({ format: 'json', query })}`;
    const response = await fetchImpl(url, {
      signal,
      redirect: 'error',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/sparql-results+json',
      },
    });
    if (!response.ok) {
      await response.body?.cancel?.();
      throw new Error(`wikidata_http_${response.status}`);
    }
    const payload = await readResponseJsonCapped(response, 4 * MIB, signal);
    if (!Array.isArray(payload?.results?.bindings))
      throw new Error('wikidata_malformed');
    return payload;
  }

  const loaders = {
    async headlines(country) {
      const response = await fetchImpl(
        newsFeedUrl(country.code, country.name),
        {
          signal: AbortSignal.timeout(NEWS_TIMEOUT_MS),
          redirect: 'error',
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/rss+xml' },
        },
      );
      if (!response.ok) {
        await response.body?.cancel?.();
        throw new Error(`news_http_${response.status}`);
      }
      const { tooLarge, text } = await readCappedResponseText(response, MIB);
      if (tooLarge || !/<rss[\s>]/i.test(text))
        throw new Error('news_malformed');
      return parseNewsRss(text);
    },
    async channels(country) {
      return reduceChannels(await sparql(channelsQuery(country.code)));
    },
    async influencers(country) {
      const query = topPeopleQuery(country.code);
      // QLever first; Wikidata itself if the mirror is down or malformed.
      const people = await sparql(query, { endpoint: QLEVER }).catch(() =>
        sparql(query),
      );
      const ids = topPeopleIds(people);
      if (!ids.length) return [];
      return reduceInfluencers(
        await sparql(influencerAccountsQuery(ids, ['en'])),
      );
    },
  };

  /** One section for one country: cached, retried after a wait, coalesced. */
  async function section(name, country) {
    const store = cache[name];
    const at = now();
    const kept = store.get(country.code);
    if (kept && 'value' in kept && at - kept.at < TTL_MS[name])
      return { status: 'ok', items: kept.value };
    if (kept && 'retryAt' in kept && at < kept.retryAt)
      return { status: 'error', items: [] };
    const key = `${name}:${country.code}`;
    let pending = inFlight.get(key);
    if (!pending) {
      pending = loaders[name](country).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    try {
      const value = await pending;
      remember(store, country.code, { value, at: now() });
      return { status: 'ok', items: value };
    } catch {
      remember(store, country.code, { retryAt: now() + RETRY_MS });
      return { status: 'error', items: [] };
    }
  }

  function remember(store, code, entry) {
    store.delete(code);
    store.set(code, entry);
    while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value);
  }

  /** The sections a request asks for, or `undefined` when invalid. */
  function requestedParts(params) {
    const raw = params.get('parts');
    if (raw === null) return SECTIONS;
    const asked = new Set(raw.split(','));
    if (![...asked].every((name) => SECTIONS.includes(name))) return undefined;
    return SECTIONS.filter((name) => asked.has(name));
  }

  /** The country a request names, `null` at sea, or `undefined` when invalid. */
  function requestedCountry(params) {
    const code = params.get('country');
    if (code !== null) {
      if (!/^[A-Z]{2}$/.test(code)) return undefined;
      return countryByCode(code) ?? undefined;
    }
    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    if (params.get('lat') === null || params.get('lon') === null)
      return undefined;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
    return nearestCountry(lat, lon);
  }

  /** The country at a point, else the nearest within 300 km, else null. */
  function nearestCountry(lat, lon) {
    const here = countryAt(lat, lon);
    if (here) return here;
    const kmPerDegLon =
      111.32 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
    for (const km of NEAR_COAST_STEPS_KM) {
      for (const bearing of COMPASS) {
        const rad = (bearing * Math.PI) / 180;
        const pLat = lat + (km * Math.cos(rad)) / 110.57;
        let pLon = lon + (km * Math.sin(rad)) / kmPerDegLon;
        if (Math.abs(pLat) > 90) continue;
        if (pLon > 180) pLon -= 360;
        if (pLon < -180) pLon += 360;
        const near = countryAt(pLat, pLon);
        if (near) return near;
      }
    }
    return null;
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
    const [path, query = ''] = (req.url || '/').split('?');
    if (path !== '/' && path !== '')
      return json(404, { error: 'unknown_route' });
    const params = new URLSearchParams(query);
    const country = requestedCountry(params);
    const parts = requestedParts(params);
    if (country === undefined || parts === undefined)
      return json(400, { error: 'bad_request' });
    if (country === null) return json(404, { error: 'no_country' });
    if (!allow(clientKey(req))) return json(429, { error: 'rate_limited' });
    const place = { code: country.code, name: country.name };
    const answers = await Promise.all(
      parts.map((name) => section(name, place)),
    );
    const body = {
      country: place,
      ...Object.fromEntries(parts.map((name, i) => [name, answers[i]])),
      fetchedAt: now(),
    };
    const anyOk = answers.some((s) => s.status === 'ok');
    json(
      anyOk ? 200 : 502,
      anyOk ? body : { ...body, error: 'country_media_unavailable' },
    );
  }

  return {
    name: 'country-media',
    configureServer({ middlewares }) {
      middlewares.use('/api/country-media', handler);
    },
    configurePreviewServer({ middlewares }) {
      middlewares.use('/api/country-media', handler);
    },
  };
}
