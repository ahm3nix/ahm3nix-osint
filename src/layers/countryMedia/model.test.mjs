import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANNEL_LIMIT,
  GOOGLE_NEWS_EDITIONS,
  INFLUENCER_LIMIT,
  NEWS_ITEM_LIMIT,
  channelsQuery,
  googleNewsUrl,
  influencerAccountsQuery,
  newsFeedUrl,
  reduceChannels,
  parseNewsRss,
  profileUrl,
  reduceInfluencers,
  topPeopleIds,
  topPeopleQuery,
} from './model.js';

const TABLE = Object.freeze([
  {
    code: 'PK',
    name: 'Pakistan',
    wikidata: 'Q843',
    capital: [33.69, 73.06],
    news: { hl: 'en-PK', gl: 'PK', ceid: 'PK:en' },
    labelLanguages: ['en', 'ur'],
    channels: [],
  },
]);

test('the Google News feed URL comes from the row, not from the request', () => {
  assert.equal(
    googleNewsUrl(TABLE[0]),
    'https://news.google.com/rss?hl=en-PK&gl=PK&ceid=PK%3Aen',
  );
});

const item = (inner) => `<item>${inner}</item>`;
const rss = (...items) =>
  `<?xml version="1.0"?><rss><channel><title>Top</title>${items.join('')}</channel></rss>`;

test('RSS items become headlines: CDATA, entities, source and date', () => {
  const xml = rss(
    item(
      '<title><![CDATA[Rain floods Karachi &amp; Hyderabad - Dawn]]></title>' +
        '<link>https://news.google.com/rss/articles/abc?oc=5</link>' +
        '<pubDate>Sat, 05 Dec 2026 10:00:00 GMT</pubDate>' +
        '<source url="https://www.dawn.com">Dawn</source>',
    ),
    item(
      '<title>PM &quot;meets&quot; envoys &#8211; Geo</title>' +
        '<link>https://example.com/b</link>',
    ),
  );
  assert.deepEqual(parseNewsRss(xml), [
    {
      title: 'Rain floods Karachi & Hyderabad',
      url: 'https://news.google.com/rss/articles/abc?oc=5',
      source: 'Dawn',
      publishedMs: Date.parse('2026-12-05T10:00:00Z'),
    },
    {
      title: 'PM "meets" envoys – Geo',
      url: 'https://example.com/b',
      source: null,
      publishedMs: null,
    },
  ]);
});

test('items without a title or with a non-http link are dropped', () => {
  const xml = rss(
    item('<title></title><link>https://example.com/a</link>'),
    item('<title>Hi</title><link>javascript:alert(1)</link>'),
    item('<title>No link</title>'),
    item('<title>Kept</title><link>http://example.com/c</link>'),
  );
  assert.deepEqual(
    parseNewsRss(xml).map((h) => h.title),
    ['Kept'],
  );
});

test('headlines are capped', () => {
  const many = Array.from({ length: 40 }, (_, i) =>
    item(`<title>T${i}</title><link>https://example.com/${i}</link>`),
  );
  assert.equal(parseNewsRss(rss(...many)).length, NEWS_ITEM_LIMIT);
  assert.deepEqual(parseNewsRss('not xml'), []);
  assert.deepEqual(parseNewsRss(null), []);
});

test('the people query filters by citizenship and the accounts query by id', () => {
  const q1 = topPeopleQuery('PK');
  assert.match(q1, /\?c wdt:P297 "PK"/);
  assert.match(q1, /wdt:P27 \?c/);
  assert.match(q1, /wdt:P31 wd:Q5/);
  assert.match(q1, /LIMIT 25/);
  assert.throws(() => topPeopleQuery('P"K'), /invalid/);
  assert.throws(() => topPeopleQuery('pk'), /invalid/);
  const q2 = influencerAccountsQuery(['Q1', 'Q22'], ['en', 'ur']);
  assert.match(q2, /VALUES \?p \{ wd:Q1 wd:Q22 \}/);
  assert.match(q2, /"mul,en,ur"/);
  for (const p of ['P2002', 'P6552', 'P2003', 'P7085', 'P2397', 'P585'])
    assert.match(q2, new RegExp(`pq:${p}`));
  assert.throws(() => influencerAccountsQuery(['Q1"'], ['en']), /invalid/);
});

const uri = (id) => ({ value: `http://www.wikidata.org/entity/${id}` });
const pq = (id) => ({ value: `http://www.wikidata.org/prop/qualifier/${id}` });
const lit = (value) => ({ value: String(value) });

test('top people ids come from the first query, in order', () => {
  assert.deepEqual(
    topPeopleIds({
      results: { bindings: [{ p: uri('Q5') }, { p: uri('Q7') }, { p: lit('x') }] },
    }),
    ['Q5', 'Q7'],
  );
  assert.deepEqual(topPeopleIds({}), []);
});

const row = (p, name, q, handle, followers, when, xHandle) => ({
  p: uri(p),
  pLabel: lit(name),
  q: pq(q),
  handle: lit(handle),
  followers: lit(followers),
  ...(when ? { when: lit(`${when}T00:00:00Z`) } : {}),
  ...(xHandle ? { xHandle: lit(xHandle) } : {}),
});

test('accounts reduce to one per platform, newest count first', () => {
  const people = reduceInfluencers({
    results: {
      bindings: [
        row('Q1', 'Ayeza Khan', 'P2003', 'ayezakhan.ak', 13000000, '2024-01-01'),
        row('Q1', 'Ayeza Khan', 'P2003', 'ayezakhan.ak', 14800000, '2025-11-11'),
        row('Q1', 'Ayeza Khan', 'P6552', '123', 900000, '2023-02-01', 'Ayezakhanak3'),
        row('Q2', 'Jannat Mirza', 'P7085', 'jannatmirza', 20200000, '2022-09-24'),
        row('Q2', 'Jannat Mirza', 'P2397', 'UCabc', 471000, null),
        row('Q3', 'No Handle', 'P6552', '999', 50000000, '2023-02-01'),
        row('Q4', 'Q4', 'P2002', 'someone', 10, '2023-01-01'),
      ],
    },
  });
  assert.deepEqual(
    people.map((p) => p.name),
    ['Jannat Mirza', 'Ayeza Khan', 'Q4'],
  );
  const ayeza = people[1];
  assert.deepEqual(ayeza.accounts, [
    {
      platform: 'instagram',
      handle: 'ayezakhan.ak',
      url: 'https://www.instagram.com/ayezakhan.ak/',
      followers: 14800000,
      asOf: '2025-11',
    },
    {
      platform: 'x',
      handle: 'Ayezakhanak3',
      url: 'https://x.com/Ayezakhanak3',
      followers: 900000,
      asOf: '2023-02',
    },
  ]);
  assert.equal(people[0].accounts[1].url, 'https://www.youtube.com/channel/UCabc');
  assert.equal(people[0].accounts[1].asOf, null);
  assert.equal(people[0].wikidata, 'Q2');
  assert.equal(people[0].top, 20200000);
});

test('influencers are capped and junk counts are ignored', () => {
  const bindings = Array.from({ length: 30 }, (_, i) =>
    row(`Q${i + 1}`, `P${i}`, 'P2003', `h${i}`, 1000 + i, '2025-01-01'),
  );
  bindings.push(row('Q99', 'Bad', 'P2003', 'bad', -5, '2025-01-01'));
  bindings.push(row('Q98', 'Bad2', 'P2003', 'bad2', 'NaN', '2025-01-01'));
  const people = reduceInfluencers({ results: { bindings } });
  assert.equal(people.length, INFLUENCER_LIMIT);
  assert.equal(people[0].name, 'P29');
  assert.deepEqual(reduceInfluencers(null), []);
});

test('profile URLs per platform encode the handle', () => {
  assert.equal(profileUrl('tiktok', 'a.b'), 'https://www.tiktok.com/@a.b');
  assert.equal(profileUrl('x', 'a b'), 'https://x.com/a%20b');
  assert.equal(profileUrl('myspace', 'a'), null);
});

test('any country has a feed: its Google News edition, else a search', () => {
  assert.equal(
    newsFeedUrl('PK', 'Pakistan'),
    'https://news.google.com/rss?hl=en-PK&gl=PK&ceid=PK%3Aen',
  );
  assert.equal(
    newsFeedUrl('FR', 'France'),
    'https://news.google.com/rss?hl=fr&gl=FR&ceid=FR%3Afr',
  );
  assert.equal(
    newsFeedUrl('BT', 'Bhutan'),
    'https://news.google.com/rss/search?q=Bhutan&hl=en-US&gl=US&ceid=US%3Aen',
  );
  assert.equal(
    newsFeedUrl('CI', "Côte d'Ivoire"),
    'https://news.google.com/rss/search?q=C%C3%B4te+d%27Ivoire&hl=en-US&gl=US&ceid=US%3Aen',
  );
  for (const [code, [hl, lang]] of Object.entries(GOOGLE_NEWS_EDITIONS)) {
    assert.match(code, /^[A-Z]{2}$/);
    assert.match(hl, /^[a-z]{2,3}(-[A-Za-z0-9]+)?$/);
    assert.match(lang, /^[a-z]{2,3}(-[A-Za-z0-9]+)?$/);
  }
});

test('the channel query asks by ISO code for YouTube ids on TV items', () => {
  const q = channelsQuery('PK');
  assert.match(q, /\?c wdt:P297 "PK"/);
  assert.match(q, /wdt:P17 \?c/);
  assert.match(q, /wdt:P2397 \?yt/);
  assert.match(q, /VALUES \?type \{ wd:Q1616075 wd:Q2001305 wd:Q1254874 \}/);
  assert.doesNotMatch(q, /CONTAINS/);
  // Starts from TV items, not from everything in the country (India timed out).
  assert.match(q, /hint:optimizer "None"/);
  assert.ok(q.indexOf('wdt:P31 ?type') < q.indexOf('wdt:P17 ?c'));
  assert.doesNotMatch(q, /wikibase:label/);
  assert.throws(() => channelsQuery('PK"'), /invalid/);
});

test('channels: news first, then by subscribers; bad ids and unlabelled items dropped', () => {
  const ch = (id, label, yt, type, subs) => ({
    ch: uri(id),
    chLabel: lit(label),
    yt: lit(yt),
    typeLabel: lit(type),
    ...(subs === undefined ? {} : { subs: lit(subs) }),
  });
  const id = (n) => `UC${String(n).padStart(22, 'a')}`;
  const out = reduceChannels({
    results: {
      bindings: [
        ch('Q1', 'Geo Entertainment', id(1), 'television station', 64400000),
        ch('Q2', 'ARY News', id(2), 'television channel', 15600000),
        ch('Q2', 'ARY News', id(2), 'television channel', 9000000),
        ch('Q3', 'Dunya News', id(3), 'television station', 8640000),
        ch('Q4', 'Q4', id(4), 'television station', 1),
        ch('Q5', 'Bad id', 'not-a-channel', 'television station', 1),
        ch('Q6', 'PTV World', id(6), '24-hour news channel'),
      ],
    },
  });
  assert.deepEqual(
    out.map((c) => c.name),
    ['ARY News', 'Dunya News', 'PTV World', 'Geo Entertainment'],
  );
  assert.deepEqual(out[0], {
    name: 'ARY News',
    youtubeChannelId: id(2),
    wikidata: 'Q2',
    news: true,
    url: `https://www.youtube.com/channel/${id(2)}/live`,
  });
  const many = Array.from({ length: 12 }, (_, i) =>
    ch(`Q${i + 10}`, `News ${i}`, id(i + 10), 'news channel', i),
  );
  assert.equal(reduceChannels({ results: { bindings: many } }).length, CHANNEL_LIMIT);
  assert.deepEqual(reduceChannels(null), []);
});
