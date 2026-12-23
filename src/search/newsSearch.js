import { countryName, foldName, loadCities } from '../data/wikidataCities.js';
import { readResponseJsonCapped } from '../sources/httpBody.js';

const MAX_BYTES = 512 * 1024;
export const NEWS_DAYS = Object.freeze([1, 7, 30]);
/** Smaller cities share their names with too many people and words. */
const MIN_POPULATION = 300_000;
/** Cities and countries whose names are also everyday or personal names. */
const NOT_PLACES = new Set(
  (
    'chad jordan georgia turkey reading nice mobile orange split most male ' +
    'victoria leon lincoln jackson charlotte madison austin orlando ' +
    'florence kent hull sale general central union same date march'
  ).split(' '),
);

const isText = (value) => typeof value === 'string' && value.trim() !== '';

function item(raw) {
  if (!isText(raw?.title) || !Number.isFinite(raw?.publishedMs)) return null;
  let url;
  try {
    url = new URL(raw.url);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  return {
    title: raw.title,
    url: url.href,
    source: isText(raw.source) ? raw.source : null,
    publishedMs: raw.publishedMs,
  };
}

/**
 * Headlines for typed words from the local server, newest first.
 * @returns {Promise<{source: string, items: Array<object>}>} Rejects with
 *   `code` 'busy' (too many searches) or 'down' (no source answered).
 */
export async function searchNews(
  { query, days = 7, lang = 'en' },
  { signal, fetchImpl = (...args) => globalThis.fetch(...args) } = {},
) {
  const params = new URLSearchParams({ q: query, days: String(days), lang });
  const failure = (code) => Object.assign(new Error(code), { code });
  const response = await fetchImpl(`/api/news-search?${params}`, { signal });
  if (!response.ok) {
    void response.body?.cancel?.().catch(() => {});
    throw failure(response.status === 429 ? 'busy' : 'down');
  }
  const body = await readResponseJsonCapped(response, MAX_BYTES, signal);
  if (!Array.isArray(body?.items)) throw failure('down');
  return {
    source: isText(body.source) ? body.source : '',
    items: body.items.map(item).filter(Boolean),
  };
}

/**
 * The first large city a headline names, else the first country, from the
 * bundled city pack: a guess from the words alone, so ambiguous names are left
 * out. The place that was searched for is on every headline, so it is no news.
 * @param {string} title
 * @param {{names: Map, countries: Map}} pack
 * @param {string} [asked] The words searched for.
 * @returns {{name: string, query: string}|null}
 */
export function placeInTitle(title, { names, countries }, asked = '') {
  const words = String(title).match(/[\p{L}\p{M}][\p{L}\p{M}'’.-]*/gu) ?? [];
  const clean = words.map((word) => word.replace(/['’]s?$|[.'’-]+$/gu, ''));
  const searched = foldName(asked);
  let country = null;
  for (let i = 0; i < clean.length; i++) {
    for (let length = Math.min(3, clean.length - i); length > 0; length--) {
      const part = clean.slice(i, i + length);
      // A name starts with a capital: "nice" is no city.
      if (!part.every((word) => /^\p{Lu}/u.test(word))) continue;
      const name = part.join(' ');
      const key = foldName(name);
      if (key.length < 4 || key === searched || NOT_PLACES.has(key)) continue;
      if (countries.has(key)) {
        country ??= { name, query: name };
        break;
      }
      const city = names.get(key)?.[0];
      if (city?.[3] >= MIN_POPULATION)
        return {
          name: city[0],
          query: [city[0], countryName(city[4], 'en')]
            .filter(Boolean)
            .join(', '),
        };
    }
  }
  return country;
}

/** Each headline with the place it names, or null. */
export async function placeNews(items, asked, load = loadCities) {
  const pack = await load();
  return items.map((entry) => ({
    ...entry,
    place: placeInTitle(entry.title, pack, asked),
  }));
}

const NEWS = '(?:news|headlines)';
const ABOUT = new RegExp(
  `^(?:(?:latest|breaking|recent|today'?s)\\s+)?${NEWS}\\s+(?:(?:about|in|on|for|from|of)\\s+)?(.+)$`,
  'i',
);
const TRAILING = new RegExp(`^(.+?)\\s+(?:latest\\s+)?${NEWS}$`, 'i');
/** Lines that switch the News layer or open its panel, not a search. */
const COMMAND =
  /^(?:>|(?:show|hide|open|close|turn|switch|enable|disable|toggle|start|stop|add|remove|clear)\b)|\b(?:on|off|layer|panel|list|here)$/i;

/** What a line such as "news Karachi" or "Karachi news" asks about, or ''. */
export function newsAsked(line) {
  const text = String(line ?? '').trim();
  if (COMMAND.test(text)) return '';
  const about = (ABOUT.exec(text) ?? TRAILING.exec(text))?.[1]?.trim() ?? '';
  return /^(?:latest|breaking|recent|the|today'?s?)$/i.test(about) ||
    about.length < 2
    ? ''
    : about;
}
