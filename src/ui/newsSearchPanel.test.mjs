import assert from 'node:assert/strict';
import test from 'node:test';
import { createPinia } from 'pinia';
import { useNewsSearchStore } from './stores/newsSearch.js';

test('a newer search replaces an older one, and close forgets it', async (t) => {
  const waiting = [];
  t.mock.method(globalThis, 'fetch', (url, { signal } = {}) => {
    if (!String(url).startsWith('/api/news-search'))
      return Promise.reject(new Error('no city pack'));
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      waiting.push((title) =>
        resolve(
          Response.json({
            source: 'GDELT',
            items: [{ title, url: 'https://a.example/', publishedMs: 1 }],
          }),
        ),
      );
    });
  });
  const store = useNewsSearchStore(createPinia());
  const first = store.search('first');
  const second = store.search('second', { within: 1 });
  waiting[1]('Second story');
  await Promise.all([first, second]);
  assert.equal(store.status, 'ok');
  assert.deepEqual([store.query, store.days], ['second', 1]);
  // The city pack failed: the headlines stay, without places.
  assert.deepEqual(
    store.items.map(({ title }) => title),
    ['Second story'],
  );
  const third = store.search('third');
  store.close();
  await third;
  assert.equal(store.status, null);
});
