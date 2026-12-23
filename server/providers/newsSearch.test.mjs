import assert from 'node:assert/strict';
import test from 'node:test';
import { newsSearchProxy } from './newsSearch.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const item = (title, hoursAgo, source = 'Dawn') =>
  `<item><title>${title} - ${source}</title><link>https://news.example/${encodeURIComponent(title)}</link>` +
  `<pubDate>${new Date(NOW - hoursAgo * 3600e3).toUTCString()}</pubDate><source url="https://d.example">${source}</source></item>`;
const rss = (...items) =>
  new Response(`<rss><channel>${items.join('')}</channel></rss>`);

function serve(fetchImpl, now = () => NOW) {
  let handler;
  newsSearchProxy({ fetchImpl, now }).configureServer({
    middlewares: { use: (_, fn) => (handler = fn) },
  });
  return (query, headers = {}) =>
    new Promise((resolve) => {
      const res = {
        writeHead: (status) => (res.status = status),
        setHeader() {},
        end: (text) =>
          resolve({
            status: res.status ?? res.statusCode,
            body: JSON.parse(text || 'null'),
          }),
      };
      handler(
        {
          method: 'GET',
          url: `/?${query}`,
          headers: { host: 'localhost', ...headers },
          socket: { remoteAddress: '127.0.0.1' },
        },
        res,
      );
    });
}

test('headlines come newest first, once each, inside the window', async () => {
  const urls = [];
  const get = serve(async (url) => {
    urls.push(new URL(url));
    return rss(
      item('Old', 30),
      item('Older story', 5),
      item('Newest', 1),
      item('Newest', 2, 'Geo'),
    );
  });
  const { status, body } = await get('q=karachi&days=1&lang=ar');
  assert.equal(status, 200);
  assert.equal(body.source, 'Google News');
  assert.deepEqual(
    body.items.map(({ title, source }) => [title, source]),
    [
      ['Newest', 'Dawn'],
      ['Older story', 'Dawn'],
    ],
  );
  assert.equal(urls[0].searchParams.get('q'), 'karachi when:1d');
  assert.equal(urls[0].searchParams.get('hl'), 'ar');
  await get('q=KARACHI&days=1&lang=ar');
  assert.equal(urls.length, 1, 'the same search is kept');
});

test('GDELT answers when Google does not; nothing found is no failure', async () => {
  const get = serve(async (url) =>
    String(url).includes('google')
      ? new Response('<html>consent</html>')
      : Response.json({
          articles: [
            {
              title: 'Flood',
              url: 'https://a.example/1',
              domain: 'a.example',
              seendate: '20261223T100000Z',
            },
          ],
        }),
  );
  const { body } = await get('q=flood');
  assert.equal(body.source, 'GDELT');
  assert.equal(body.items[0].publishedMs, NOW - 2 * 3600e3);
  const empty = await serve(async () => rss())('q=flood');
  assert.deepEqual([empty.status, empty.body.items], [200, []]);
});

test('when both sources fail it says so and waits a minute', async () => {
  let calls = 0;
  let at = NOW;
  const get = serve(
    async () => {
      calls++;
      return new Response('', { status: 503 });
    },
    () => at,
  );
  assert.equal((await get('q=flood')).status, 502);
  assert.equal((await get('q=flood')).status, 502);
  assert.equal(calls, 2);
  at += 61_000;
  await get('q=flood');
  assert.equal(calls, 4);
});

test('bad requests and other sites are refused; feed operators are plain words', async () => {
  const asked = [];
  const get = serve(async (url) => {
    asked.push(new URL(url).searchParams.get('q'));
    return rss();
  });
  for (const query of [
    'q=a',
    'q=ab&days=5',
    'q=ab&lang=xx',
    `q=${'a'.repeat(121)}`,
  ])
    assert.equal((await get(query)).status, 400, query);
  assert.equal(
    (await get('q=flood', { 'sec-fetch-site': 'cross-site' })).status,
    403,
  );
  assert.deepEqual(asked, []);
  await get(`q=${encodeURIComponent('"flood" when:9y')}`);
  assert.deepEqual(asked, ['flood when 9y when:7d']);
});
