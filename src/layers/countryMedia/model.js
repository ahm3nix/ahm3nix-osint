/**
 * Country media: the pure parts shared by the browser layer and the local
 * server's `/api/country-media/*` routes. Google News RSS becomes headlines;
 * two Wikidata queries become a country's most-followed public figures with
 * their Instagram, X, TikTok and YouTube accounts. No network, no DOM.
 * @module layers/countryMedia/model
 */
import { firstXmlBlock, xmlBlocks } from '../../sources/xmlBlocks.js';

/** Headlines kept per country. */
export const NEWS_ITEM_LIMIT = 20;
/** People kept per country. */
export const INFLUENCER_LIMIT = 15;
/** People the first Wikidata query ranks before their accounts are read. */
export const TOP_PEOPLE_QUERIED = 25;
/** TV channels kept per country. */
export const CHANNEL_LIMIT = 6;

const ISO2 = /^[A-Z]{2}$/;
const YOUTUBE_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;

/**
 * Google News's own country editions: ISO code → `[hl, ceid language]`.
 * A country not listed reads a Google News search for its name instead.
 */
export const GOOGLE_NEWS_EDITIONS = Object.freeze({
  AE: ['ar', 'ar'],
  AR: ['es-419', 'es-419'],
  AT: ['de', 'de'],
  AU: ['en-AU', 'en'],
  BD: ['bn', 'bn'],
  BE: ['fr', 'fr'],
  BG: ['bg', 'bg'],
  BR: ['pt-BR', 'pt-419'],
  BW: ['en-BW', 'en'],
  CA: ['en-CA', 'en'],
  CH: ['de', 'de'],
  CL: ['es-419', 'es-419'],
  CN: ['zh-CN', 'zh-Hans'],
  CO: ['es-419', 'es-419'],
  CU: ['es-419', 'es-419'],
  CZ: ['cs', 'cs'],
  DE: ['de', 'de'],
  EG: ['ar', 'ar'],
  ES: ['es', 'es'],
  ET: ['en-ET', 'en'],
  FR: ['fr', 'fr'],
  GB: ['en-GB', 'en'],
  GH: ['en-GH', 'en'],
  GR: ['el', 'el'],
  HK: ['zh-HK', 'zh-Hant'],
  HU: ['hu', 'hu'],
  ID: ['id', 'id'],
  IE: ['en-IE', 'en'],
  IL: ['he', 'he'],
  IN: ['en-IN', 'en'],
  IT: ['it', 'it'],
  JP: ['ja', 'ja'],
  KE: ['en-KE', 'en'],
  KR: ['ko', 'ko'],
  LB: ['ar', 'ar'],
  LT: ['lt', 'lt'],
  LV: ['lv', 'lv'],
  MA: ['fr', 'fr'],
  MX: ['es-419', 'es-419'],
  MY: ['en-MY', 'en'],
  NA: ['en-NA', 'en'],
  NG: ['en-NG', 'en'],
  NL: ['nl', 'nl'],
  NO: ['no', 'no'],
  NZ: ['en-NZ', 'en'],
  PE: ['es-419', 'es-419'],
  PH: ['en-PH', 'en'],
  PK: ['en-PK', 'en'],
  PL: ['pl', 'pl'],
  PT: ['pt-PT', 'pt-150'],
  RO: ['ro', 'ro'],
  RS: ['sr', 'sr'],
  RU: ['ru', 'ru'],
  SA: ['ar', 'ar'],
  SE: ['sv', 'sv'],
  SG: ['en-SG', 'en'],
  SI: ['sl', 'sl'],
  SK: ['sk', 'sk'],
  SN: ['fr', 'fr'],
  TH: ['th', 'th'],
  TR: ['tr', 'tr'],
  TW: ['zh-TW', 'zh-Hant'],
  TZ: ['en-TZ', 'en'],
  UA: ['uk', 'uk'],
  UG: ['en-UG', 'en'],
  US: ['en-US', 'en'],
  VE: ['es-419', 'es-419'],
  VN: ['vi', 'vi'],
  ZA: ['en-ZA', 'en'],
  ZW: ['en-ZW', 'en'],
});

/**
 * The headline feed for any country: its Google News edition when Google
 * publishes one, else a Google News search for the country's name.
 * @param {string} code ISO 3166-1 alpha-2.
 * @param {string} name The country's English name.
 * @returns {string}
 */
export function newsFeedUrl(code, name) {
  const edition = GOOGLE_NEWS_EDITIONS[code];
  if (edition)
    return googleNewsUrl({
      news: { hl: edition[0], gl: code, ceid: `${code}:${edition[1]}` },
    });
  const params = new URLSearchParams({
    q: name,
    hl: 'en-US',
    gl: 'US',
    ceid: 'US:en',
  });
  return `https://news.google.com/rss/search?${params}`;
}

const QID = /^Q[1-9]\d{0,11}$/;
const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i;

/**
 * The Google News top-stories feed for a country row.
 * @param {{news: {hl: string, gl: string, ceid: string}}} row
 * @returns {string}
 */
export function googleNewsUrl(row) {
  const params = new URLSearchParams({
    hl: row.news.hl,
    gl: row.news.gl,
    ceid: row.news.ceid,
  });
  return `https://news.google.com/rss?${params}`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeText(raw) {
  if (typeof raw !== 'string') return '';
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(raw);
  const text = cdata ? cdata[1] : raw;
  return text
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
      if (name[0] === '#') {
        const code =
          name[1] === 'x' || name[1] === 'X'
            ? parseInt(name.slice(2), 16)
            : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '';
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Longest feed field read; a title or link is far shorter. */
const MAX_FIELD_CHARS = 8192;

const tag = (xml, name) =>
  firstXmlBlock(
    xml,
    new RegExp(`<${name}(?:\\s[^<>]*)?>`, 'gi'),
    new RegExp(`</${name}>`, 'gi'),
  )?.slice(0, MAX_FIELD_CHARS);

function httpUrl(text) {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/**
 * Headlines from an RSS 2.0 document: title, link, publisher and time.
 * Google News appends " - Publisher" to each title; that suffix is removed
 * when the item names its publisher. Items without a title or an http(s)
 * link are dropped.
 * @param {unknown} xml
 * @param {number} [limit]
 * @returns {{title: string, url: string, source: string|null,
 *   publishedMs: number|null}[]}
 */
export function parseNewsRss(xml, limit = NEWS_ITEM_LIMIT) {
  if (typeof xml !== 'string') return [];
  const out = [];
  for (const { body } of xmlBlocks(
    xml,
    /<item(?:\s[^<>]*)?>/gi,
    /<\/item>/gi,
  )) {
    if (out.length >= limit) break;
    let title = decodeText(tag(body, 'title'));
    const url = httpUrl(decodeText(tag(body, 'link')));
    if (!title || !url) continue;
    const source = decodeText(tag(body, 'source')) || null;
    if (source && title.endsWith(` - ${source}`))
      title = title.slice(0, -(source.length + 3)).trim();
    const published = Date.parse(decodeText(tag(body, 'pubDate')));
    out.push({
      title,
      url,
      source,
      publishedMs: Number.isFinite(published) ? published : null,
    });
  }
  return out;
}

/**
 * Step one: the people of a citizenship with the largest recorded social
 * media follower count (P8687). Small enough that Wikidata answers in seconds;
 * joining the accounts here instead times out.
 * @param {string} code ISO 3166-1 alpha-2, e.g. `PK`.
 * @returns {string} SPARQL.
 */
export function topPeopleQuery(code) {
  if (!ISO2.test(code)) throw new Error('invalid country code');
  return (
    'SELECT ?p (MAX(?f) AS ?top) WHERE { ' +
    `?c wdt:P297 "${code}". ` +
    '?p wdt:P27 ?c; wdt:P31 wd:Q5; p:P8687/ps:P8687 ?f. ' +
    `} GROUP BY ?p ORDER BY DESC(?top) LIMIT ${TOP_PEOPLE_QUERIED}`
  );
}

/** Account qualifiers on a follower-count statement, by platform. */
const QUALIFIER_PLATFORM = Object.freeze({
  P2002: 'x',
  P6552: 'x',
  P2003: 'instagram',
  P7085: 'tiktok',
  P2397: 'youtube',
});

/**
 * Step two: every follower-count statement of those people with the account
 * it counts, its date, and the person's X handle (a count qualified only by
 * the numeric X id needs it).
 * @param {string[]} qids
 * @param {string[]} languages Label languages after `mul`, e.g. `['en','ur']`.
 * @returns {string} SPARQL.
 */
export function influencerAccountsQuery(qids, languages) {
  if (!qids.length || !qids.every((id) => QID.test(id)))
    throw new Error('invalid person QID');
  if (!languages.every((lang) => LANGUAGE.test(lang)))
    throw new Error('invalid label language');
  const values = qids.map((id) => `wd:${id}`).join(' ');
  const qualifiers = Object.keys(QUALIFIER_PLATFORM)
    .map((p) => `pq:${p}`)
    .join(' ');
  return (
    'SELECT ?p ?pLabel ?q ?handle ?followers ?when ?xHandle WHERE { ' +
    `VALUES ?p { ${values} } VALUES ?q { ${qualifiers} } ` +
    '?p p:P8687 ?st. ?st ps:P8687 ?followers; ?q ?handle. ' +
    'OPTIONAL { ?st pq:P585 ?when } OPTIONAL { ?p wdt:P2002 ?xHandle } ' +
    `SERVICE wikibase:label { bd:serviceParam wikibase:language "${['mul', ...languages].join(',')}". } }`
  );
}

const lastSegment = (value) =>
  typeof value === 'string' ? value.slice(value.lastIndexOf('/') + 1) : '';

/**
 * Person ids from the first query, in its order.
 * @param {unknown} payload SPARQL JSON results.
 * @returns {string[]}
 */
export function topPeopleIds(payload) {
  const bindings = payload?.results?.bindings;
  if (!Array.isArray(bindings)) return [];
  return bindings
    .map((b) => lastSegment(b?.p?.value))
    .filter((id) => QID.test(id));
}

/**
 * A public profile page for a platform handle, or null for an unknown one.
 * @param {string} platform
 * @param {string} handle
 * @returns {string|null}
 */
export function profileUrl(platform, handle) {
  const h = encodeURIComponent(handle);
  switch (platform) {
    case 'instagram':
      return `https://www.instagram.com/${h}/`;
    case 'x':
      return `https://x.com/${h}`;
    case 'tiktok':
      return `https://www.tiktok.com/@${h}`;
    case 'youtube':
      return `https://www.youtube.com/channel/${h}`;
    default:
      return null;
  }
}

/** Is `a` a better count than `b`: dated beats undated, newer, then larger. */
function better(a, b) {
  if (!b) return true;
  if (a.when && b.when && a.when !== b.when) return a.when > b.when;
  if (a.when && !b.when) return true;
  if (!a.when && b.when) return false;
  return a.followers > b.followers;
}

/**
 * The second query's rows as people with one account per platform: the
 * newest dated count (else the largest), accounts largest first, people by
 * their largest account. A person with no usable handle is left out.
 * @param {unknown} payload SPARQL JSON results.
 * @param {number} [limit]
 * @returns {{wikidata: string, name: string, top: number,
 *   accounts: {platform: string, handle: string, url: string,
 *   followers: number, asOf: string|null}[]}[]}
 */
export function reduceInfluencers(payload, limit = INFLUENCER_LIMIT) {
  const bindings = payload?.results?.bindings;
  if (!Array.isArray(bindings)) return [];
  const people = new Map();
  for (const b of bindings) {
    const id = lastSegment(b?.p?.value);
    const platform = QUALIFIER_PLATFORM[lastSegment(b?.q?.value)];
    const followers = Number(b?.followers?.value);
    if (!QID.test(id) || !platform) continue;
    if (!Number.isFinite(followers) || followers < 0) continue;
    const numericX = lastSegment(b.q.value) === 'P6552';
    const handle = (numericX ? b?.xHandle?.value : b?.handle?.value)?.trim();
    if (!handle) continue;
    const when = /^\d{4}-\d{2}-\d{2}/.exec(b?.when?.value ?? '')?.[0] ?? null;
    let person = people.get(id);
    if (!person) {
      person = { name: b?.pLabel?.value?.trim() || id, byPlatform: new Map() };
      people.set(id, person);
    }
    const candidate = { handle, followers: Math.round(followers), when };
    if (better(candidate, person.byPlatform.get(platform)))
      person.byPlatform.set(platform, candidate);
  }
  const out = [];
  for (const [wikidata, person] of people) {
    const accounts = [...person.byPlatform]
      .map(([platform, a]) => ({
        platform,
        handle: a.handle,
        url: profileUrl(platform, a.handle),
        followers: a.followers,
        asOf: a.when ? a.when.slice(0, 7) : null,
      }))
      .sort((a, b) => b.followers - a.followers);
    if (!accounts.length) continue;
    out.push({
      wikidata,
      name: person.name,
      top: accounts[0].followers,
      accounts,
    });
  }
  out.sort((a, b) => b.top - a.top || a.name.localeCompare(b.name));
  return out.slice(0, limit);
}

/** Wikidata types a TV channel item is an instance of: station, channel, network. */
export const TV_TYPES = Object.freeze(['Q1616075', 'Q2001305', 'Q1254874']);

/**
 * A country's TV channels with a YouTube channel on Wikidata: items located
 * in the country that are a television station, channel or network, with
 * their recorded subscriber count. Fixed types, not a label search, and no
 * label service: both time out for large countries.
 * @param {string} code ISO 3166-1 alpha-2.
 * @returns {string} SPARQL.
 */
export function channelsQuery(code) {
  if (!ISO2.test(code)) throw new Error('invalid country code');
  const types = TV_TYPES.map((id) => `wd:${id}`).join(' ');
  // Joined in the written order, from the TV items outwards: starting from
  // everything located in a large country (India) times out.
  return (
    'SELECT ?ch ?chLabel ?yt (MAX(?s) AS ?subs) WHERE { ' +
    // i18n-ignore: SPARQL, not UI copy
    'hint:Query hint:optimizer "None". ' +
    `VALUES ?type { ${types} } ?ch wdt:P31 ?type. ?ch wdt:P2397 ?yt. ` +
    `?ch wdt:P17 ?c. ?c wdt:P297 "${code}". ` +
    'OPTIONAL { ?ch wdt:P8687 ?s } ' +
    'OPTIONAL { ?ch rdfs:label ?chLabel. FILTER(LANG(?chLabel) IN ("en", "mul")) } ' +
    '} GROUP BY ?ch ?chLabel ?yt'
  );
}

/**
 * The channel query's rows as one entry per YouTube channel: news channels
 * first, then by subscribers. An item with no label or a malformed channel
 * id is left out.
 * @param {unknown} payload SPARQL JSON results.
 * @param {number} [limit]
 * @returns {{name: string, youtubeChannelId: string, wikidata: string,
 *   news: boolean, url: string}[]}
 */
export function reduceChannels(payload, limit = CHANNEL_LIMIT) {
  const bindings = payload?.results?.bindings;
  if (!Array.isArray(bindings)) return [];
  const byChannel = new Map();
  for (const b of bindings) {
    const wikidata = lastSegment(b?.ch?.value);
    const name = b?.chLabel?.value?.trim();
    const youtubeChannelId = b?.yt?.value?.trim();
    if (!QID.test(wikidata) || !name || name === wikidata) continue;
    if (!YOUTUBE_CHANNEL.test(youtubeChannelId ?? '')) continue;
    const subs = Number(b?.subs?.value);
    const type = (b?.typeLabel?.value ?? '').toLowerCase();
    const news = /news/i.test(name) || type.includes('news');
    const prev = byChannel.get(youtubeChannelId);
    const entry = {
      name,
      youtubeChannelId,
      wikidata,
      news: news || prev?.news === true,
      subs: Math.max(Number.isFinite(subs) ? subs : 0, prev?.subs ?? 0),
    };
    byChannel.set(youtubeChannelId, entry);
  }
  return [...byChannel.values()]
    .sort((a, b) => Number(b.news) - Number(a.news) || b.subs - a.subs)
    .slice(0, limit)
    .map(({ name, youtubeChannelId, wikidata, news }) => ({
      name,
      youtubeChannelId,
      wikidata,
      news,
      url: `https://www.youtube.com/channel/${youtubeChannelId}/live`,
    }));
}
