import test from 'node:test';
import assert from 'node:assert/strict';
import { countryMediaProxy } from './countryMedia.js';

const PAKISTAN = { code: 'PK', name: 'Pakistan' };
const BHUTAN = { code: 'BT', name: 'Bhutan' };
const COUNTRIES = { PK: PAKISTAN, BT: BHUTAN };
const countryByCode = (code) => COUNTRIES[code] ?? null;
// Pakistan north of 24°, Bhutan around 27°N 90°E, sea elsewhere.
const countryAt = (lat, lon) =>
  lon > 85 && lon < 93 ? BHUTAN : lat > 24 && lon > 60 && lon < 78 ? PAKISTAN : null;

const uri = (id) => ({ value: `http://www.wikidata.org/entity/${id}` });
const lit = (value) => ({ value: String(value) });
const UC = 'UCMmpLL2ucRHAXbNHiCPyIyg';

const PEOPLE = { results: { bindings: [{ p: uri('Q1'), top: lit(14800000) }] } };
const ACCOUNTS = {
  results: {
    bindings: [
      {
        p: uri('Q1'),
        pLabel: lit('Ayeza Khan'),
        q: { value: 'http://www.wikidata.org/prop/qualifier/P2003' },
        handle: lit('ayezakhan.ak'),
        followers: lit(14800000),
        when: lit('2025-11-11T00:00:00Z'),
      },
    ],
  },
};
const CHANNELS = {
  results: {
    bindings: [
      {
        ch: uri('Q4653979'),
        chLabel: lit('ARY News'),
        yt: lit(UC),
        typeLabel: lit('television channel'),
        subs: lit(15600000),
      },
    ],
  },
};
const RSS =
  '<rss><channel><item><title>Headline - Dawn</title>' +
  '<link>https://news.google.com/rss/articles/x</link>' +
  '<source url="https://dawn.com">Dawn</source></item></channel></rss>';

const QLEVER = 'https://qlever.dev/api/wikidata?';

/** Which query a SPARQL request is. */
const partOf = (query) =>
  query.includes('P2397 ?yt') ? 'channels' : query.includes('VALUES ?p') ? 'accounts' : 'people';

/**
 * Upstream fake: `down` names the parts answering HTTP 503; 'qlever' takes the
 * QLever mirror down as a whole.
 */
function fakeFetch(down = new Set()) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const href = String(url);
    calls.push({ url: href, options });
    if (href.startsWith('https://news.google.com/')) {
      if (down.has('news')) return new Response('', { status: 503 });
      return new Response(RSS, { headers: { 'content-type': 'application/rss+xml' } });
    }
    if (href.startsWith(QLEVER)) {
      if (down.has('qlever')) return new Response('', { status: 503 });
      const query = new URL(href).searchParams.get('query');
      if (down.has(partOf(query))) return new Response('', { status: 503 });
      return Response.json(PEOPLE);
    }
    if (href.startsWith('https://query.wikidata.org/sparql?')) {
      const query = new URL(href).searchParams.get('query');
      const part = partOf(query);
      if (down.has(part) || (part === 'accounts' && down.has('people')))
        return new Response('', { status: 503 });
      return Response.json(
        { channels: CHANNELS, accounts: ACCOUNTS, people: PEOPLE }[part],
      );
    }
    return new Response('', { status: 404 });
  };
  const callsTo = (prefix) => calls.filter(({ url }) => url.startsWith(prefix)).length;
  return { fetchImpl, calls, callsTo };
}

function handlerOf(plugin) {
  let handler;
  plugin.configureServer({ middlewares: { use: (_path, fn) => (handler = fn) } });
  return handler;
}

function request(handler, url, method = 'GET') {
  return new Promise((resolve) => {
    const res = {
      destroyed: false,
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
      },
      end(body) {
        resolve({ status: this.status, headers: this.headers, body: JSON.parse(body) });
      },
    };
    handler({ method, url, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, res);
  });
}

const make = (fake, clock = { t: Date.parse('2026-12-06T12:00:00Z') }) =>
  handlerOf(
    countryMediaProxy({
      fetchImpl: fake.fetchImpl,
      now: () => clock.t,
      countryAt,
      countryByCode,
    }),
  );

test('a country code answers all three sections', async () => {
  const fake = fakeFetch();
  const res = await request(make(fake), '/?country=PK');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.country, { code: 'PK', name: 'Pakistan' });
  assert.equal(res.body.channels.status, 'ok');
  assert.equal(res.body.channels.items[0].name, 'ARY News');
  assert.equal(res.body.headlines.status, 'ok');
  assert.deepEqual(res.body.headlines.items[0], {
    title: 'Headline',
    url: 'https://news.google.com/rss/articles/x',
    source: 'Dawn',
    publishedMs: null,
  });
  assert.equal(res.body.influencers.status, 'ok');
  assert.equal(res.body.influencers.items[0].name, 'Ayeza Khan');
  // Top people from QLever, their accounts and the channels from Wikidata,
  // the news from Google.
  assert.equal(fake.callsTo(QLEVER), 1);
  assert.equal(fake.callsTo('https://query.wikidata.org/'), 2);
  assert.equal(fake.callsTo('https://news.google.com/rss?'), 1);
  for (const { url, options } of fake.calls) {
    assert.match(url, /^https:\/\/(news\.google\.com|query\.wikidata\.org|qlever\.dev)\//);
    assert.equal(options.redirect, 'error');
  }
});

test('a point is resolved to its country; the sea is 404', async () => {
  const fake = fakeFetch();
  const handler = make(fake);
  const land = await request(handler, '/?lat=27.5&lon=90.4');
  assert.equal(land.status, 200);
  assert.equal(land.body.country.code, 'BT');
  // Bhutan has no Google News edition: a search for its name.
  assert.ok(fake.calls.some(({ url }) => url.startsWith('https://news.google.com/rss/search?q=Bhutan&')));
  const sea = await request(handler, '/?lat=0&lon=-30');
  assert.equal(sea.status, 404);
  assert.equal(sea.body.error, 'no_country');
  // Just off the coast (100 km south of the fake Pakistan's edge at 24°N):
  // the nearest country, as a search framed above the screen's middle needs.
  const coast = await request(handler, '/?lat=23.2&lon=67');
  assert.equal(coast.status, 200);
  assert.equal(coast.body.country.code, 'PK');
});

test('a bad request is 400 and reaches no upstream', async () => {
  const fake = fakeFetch();
  const handler = make(fake);
  for (const url of [
    '/?country=XX',
    '/?country=pk',
    '/?country=PK%22',
    '/?lat=200&lon=0',
    '/?lat=abc&lon=1',
    '/',
  ]) {
    const res = await request(handler, url);
    assert.equal(res.status, 400, url);
  }
  assert.equal((await request(handler, '/?country=PK', 'POST')).status, 405);
  assert.equal(fake.calls.length, 0);
});

test('parts limits the answer to the sections asked for', async () => {
  const fake = fakeFetch();
  const handler = make(fake);
  const quick = await request(handler, '/?country=PK&parts=channels,headlines');
  assert.equal(quick.status, 200);
  assert.deepEqual(Object.keys(quick.body).sort(), ['channels', 'country', 'fetchedAt', 'headlines']);
  assert.equal(fake.callsTo(QLEVER), 0, 'the slow section is not read');
  const slow = await request(handler, '/?country=PK&parts=influencers');
  assert.deepEqual(Object.keys(slow.body).sort(), ['country', 'fetchedAt', 'influencers']);
  assert.equal(slow.body.influencers.items[0].name, 'Ayeza Khan');
  for (const url of ['/?country=PK&parts=', '/?country=PK&parts=posts', '/?country=PK&parts=headlines,posts']) {
    assert.equal((await request(handler, url)).status, 400, url);
  }
});

test('parts asking only for a failing section is 502', async () => {
  const fake = fakeFetch(new Set(['people']));
  const res = await request(make(fake), '/?country=PK&parts=influencers');
  assert.equal(res.status, 502);
});

test('a second request within the cache times reads nothing upstream', async () => {
  const fake = fakeFetch();
  const clock = { t: Date.parse('2026-12-06T12:00:00Z') };
  const handler = make(fake, clock);
  await request(handler, '/?country=PK');
  const before = fake.calls.length;
  clock.t += 10 * 60 * 1000;
  await request(handler, '/?country=PK');
  assert.equal(fake.calls.length, before);
  // After 16 minutes only the headlines are read again.
  clock.t += 6 * 60 * 1000;
  await request(handler, '/?country=PK');
  assert.equal(fake.calls.length, before + 1);
  assert.equal(fake.callsTo('https://news.google.com/'), 2);
});

test('one failing section never empties the others', async () => {
  const fake = fakeFetch(new Set(['people']));
  const res = await request(make(fake), '/?country=PK');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.influencers, { status: 'error', items: [] });
  assert.equal(res.body.channels.status, 'ok');
  assert.equal(res.body.headlines.status, 'ok');
});

test('every section failing is 502, and a failure is not cached as data', async () => {
  const down = new Set(['people', 'channels', 'news']);
  const fake = fakeFetch(down);
  const clock = { t: Date.parse('2026-12-06T12:00:00Z') };
  const handler = make(fake, clock);
  const res = await request(handler, '/?country=PK');
  assert.equal(res.status, 502);
  down.clear();
  // Within the retry wait nothing is asked again; after it, everything is.
  const calls = fake.calls.length;
  await request(handler, '/?country=PK');
  assert.equal(fake.calls.length, calls);
  clock.t += 6 * 60 * 1000;
  const later = await request(handler, '/?country=PK');
  assert.equal(later.status, 200);
  assert.equal(later.body.influencers.items[0].name, 'Ayeza Khan');
});

test('a country with nobody on record answers an empty list, not an error', async () => {
  const fake = fakeFetch();
  const empty = {
    ...fake,
    fetchImpl: async (url, options) => {
      if (String(url).startsWith('https://query.wikidata.org/'))
        return Response.json({ results: { bindings: [] } });
      return fake.fetchImpl(url, options);
    },
  };
  const res = await request(make(empty), '/?country=BT');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.influencers, { status: 'ok', items: [] });
  assert.deepEqual(res.body.channels, { status: 'ok', items: [] });
});

test('the top-people query goes to QLever with the Wikidata prefixes it needs', async () => {
  const fake = fakeFetch();
  await request(make(fake), '/?country=PK');
  const call = fake.calls.find(({ url }) => url.startsWith(QLEVER));
  const query = new URL(call.url).searchParams.get('query');
  assert.equal(partOf(query), 'people');
  for (const prefix of ['wd:', 'wdt:', 'p:', 'ps:'])
    assert.match(query, new RegExp(`PREFIX ${prefix} <http://www\\.wikidata\\.org/`));
  assert.equal(call.options.redirect, 'error');
});

test('with QLever down the top people come from Wikidata instead', async () => {
  const fake = fakeFetch(new Set(['qlever']));
  const res = await request(make(fake), '/?country=PK');
  assert.equal(res.body.influencers.status, 'ok');
  assert.equal(res.body.influencers.items[0].name, 'Ayeza Khan');
  assert.equal(fake.callsTo(QLEVER), 1);
  assert.equal(fake.callsTo('https://query.wikidata.org/'), 3);
});
