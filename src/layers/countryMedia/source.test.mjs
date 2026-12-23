import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCountryMediaSource } from './source.js';

const BODY = {
  country: { code: 'PK', name: 'Pakistan' },
  channels: { status: 'ok', items: [{ name: 'ARY News', youtubeChannelId: 'UCMmpLL2ucRHAXbNHiCPyIyg', wikidata: 'Q1', news: true, url: 'https://www.youtube.com/channel/UCMmpLL2ucRHAXbNHiCPyIyg/live' }] },
  headlines: { status: 'ok', items: [{ title: 'T', url: 'https://example.com/a', source: 'Dawn', publishedMs: 1 }] },
  influencers: { status: 'error', items: [] },
  fetchedAt: 5,
};

function fake(response) {
  const seen = [];
  return {
    seen,
    fetchImpl: async (url, options) => {
      seen.push({ url, options });
      return typeof response === 'function' ? response() : response;
    },
  };
}

test('a point is asked for at three decimals, same origin', async () => {
  const f = fake(Response.json(BODY));
  const source = createCountryMediaSource({ fetchImpl: f.fetchImpl });
  const out = await source.getCountryMedia({ lat: 33.123456, lon: 73.98765 });
  assert.equal(f.seen[0].url, '/api/country-media?lat=33.123&lon=73.988');
  assert.equal(out.country.code, 'PK');
  assert.equal(out.channels.items[0].name, 'ARY News');
  assert.equal(out.influencers.status, 'error');
});

test('a code is asked for by code', async () => {
  const f = fake(Response.json(BODY));
  await createCountryMediaSource({ fetchImpl: f.fetchImpl }).getCountryMedia({ code: 'PK' });
  assert.equal(f.seen[0].url, '/api/country-media?country=PK');
});

test('the sea is null, not an error', async () => {
  const f = fake(Response.json({ error: 'no_country' }, { status: 404 }));
  const out = await createCountryMediaSource({ fetchImpl: f.fetchImpl }).getCountryMedia({ lat: 0, lon: -30 });
  assert.equal(out, null);
});

test('other failures reject with the status', async () => {
  const f = fake(Response.json({}, { status: 502 }));
  await assert.rejects(
    createCountryMediaSource({ fetchImpl: f.fetchImpl }).getCountryMedia({ code: 'PK' }),
    /HTTP 502/,
  );
});

test('a malformed body rejects; unsafe links and junk rows are dropped', async () => {
  const bad = fake(Response.json({ country: null }));
  await assert.rejects(
    createCountryMediaSource({ fetchImpl: bad.fetchImpl }).getCountryMedia({ code: 'PK' }),
    /Malformed/,
  );
  const dirty = fake(
    Response.json({
      ...BODY,
      headlines: {
        status: 'ok',
        items: [
          { title: 'ok', url: 'https://example.com/x', source: null, publishedMs: null },
          { title: 'js', url: 'javascript:alert(1)' },
          { title: '', url: 'https://example.com/y' },
          'junk',
        ],
      },
      influencers: {
        status: 'ok',
        items: [
          {
            wikidata: 'Q1',
            name: 'A',
            top: 10,
            accounts: [
              { platform: 'x', handle: 'a', url: 'https://x.com/a', followers: 10, asOf: '2023-02' },
              { platform: 'x', handle: 'b', url: 'data:text/html,hi', followers: 5, asOf: null },
            ],
          },
          { wikidata: 'Q2', name: 'B', top: 1, accounts: [] },
        ],
      },
    }),
  );
  const out = await createCountryMediaSource({ fetchImpl: dirty.fetchImpl }).getCountryMedia({ code: 'PK' });
  assert.deepEqual(out.headlines.items.map((h) => h.title), ['ok']);
  assert.equal(out.influencers.items.length, 1);
  assert.equal(out.influencers.items[0].accounts.length, 1);
});

test('an aborted request rejects', async () => {
  const controller = new AbortController();
  controller.abort();
  const f = fake(Response.json(BODY));
  await assert.rejects(
    createCountryMediaSource({ fetchImpl: f.fetchImpl }).getCountryMedia({ code: 'PK' }, { signal: controller.signal }),
  );
  assert.equal(f.seen.length, 0);
});
