import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import { getLocale } from '../../i18n/index.js';
import { placeNews, searchNews } from '../../search/newsSearch.js';

/**
 * The news search in Context: what was asked, and its headlines. `status` is
 * null (closed), `loading`, `ok`, `busy` (too many searches) or `down`.
 */
export const useNewsSearchStore = defineStore('gev-news-search', () => {
  const status = ref(null);
  const query = ref('');
  const days = ref(7);
  const source = ref('');
  const items = shallowRef([]);
  let running = null;

  async function search(text, { within = days.value } = {}) {
    const asked = String(text ?? '').trim();
    if (asked.length < 2) return;
    running?.abort();
    const controller = (running = new AbortController());
    const { signal } = controller;
    query.value = asked;
    days.value = within;
    status.value = 'loading';
    items.value = [];
    try {
      const found = await searchNews(
        { query: asked, days: within, lang: getLocale() || 'en' },
        { signal },
      );
      if (signal.aborted) return;
      source.value = found.source;
      items.value = found.items;
      status.value = 'ok';
      // The places need the city pack: the headlines do not wait for it.
      const placed = await placeNews(found.items, asked).catch(() => null);
      if (placed && !signal.aborted) items.value = placed;
    } catch (error) {
      if (signal.aborted) return;
      status.value = error?.code === 'busy' ? 'busy' : 'down';
    }
  }

  function close() {
    running?.abort();
    running = null;
    status.value = null;
    items.value = [];
  }

  return { status, query, days, source, items, search, close };
});
