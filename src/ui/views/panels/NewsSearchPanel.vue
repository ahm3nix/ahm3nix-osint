<script setup>
import { storeToRefs } from 'pinia';
import { computed, nextTick, ref, watch } from 'vue';
import { formatDate, t } from '../../../i18n/index.js';
import { NEWS_DAYS } from '../../../search/newsSearch.js';
import UiButton from '../../kit/UiButton.vue';
import UiCloseButton from '../../kit/UiCloseButton.vue';
import UiIcon from '../../kit/UiIcon.vue';
import RailPanel from '../../rail/RailPanel.vue';
import { useLocationStore } from '../../stores/location.js';
import { useNewsSearchStore } from '../../stores/newsSearch.js';
import { usePanelChromeStore } from '../../stores/panelChrome.js';

// The latest headlines for a typed country, city or topic, opened from the
// search field. A headline that names a large city or a country can move the
// map there; the place is read from its words, so it is offered, not shown
// as the report's own position.
const PANEL_ID = 'news-search-panel';

const store = useNewsSearchStore();
const { status, query, days, source, items } = storeToRefs(store);
const locationStore = useLocationStore();

const text = ref('');
watch(query, (asked) => (text.value = asked), { immediate: true });

// A new search opens the section and brings it into view, at Context's top.
const chrome = usePanelChromeStore();
watch(status, async (now) => {
  if (now !== 'loading') return;
  if (chrome.panels[PANEL_ID]?.collapsed) chrome.act('toggle', PANEL_ID);
  await nextTick();
  const scroller = globalThis.document?.getElementById(PANEL_ID)?.closest('[data-rail-scroller]');
  if (scroller) scroller.scrollTop = 0;
});

const when = (ms) => formatDate(ms, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dayLabel = (count) => ({ 1: t('24 hours'), 7: t('7 days'), 30: t('30 days') })[count];
const note = computed(() => {
  if (status.value === 'loading') return t('Loading');
  if (status.value === 'busy') return t('Too many news searches. Try again in a minute.');
  if (status.value === 'down') return t('The news sources did not answer. Try again in a minute.');
  if (status.value === 'ok' && !items.value.length) return t('No headlines found for “{query}”.', { query: query.value });
  return '';
});
const sectionWords = computed(() => ({
  expandLabel: t('Expand News search section'),
  collapseLabel: t('Collapse News search section'),
  expandTitle: t('Expand News search'),
  collapseTitle: t('Collapse News search'),
}));

function goTo(place) {
  void locationStore.controls?.search(place.query);
}
</script>

<template>
<RailPanel :id="PANEL_ID" tag="section" :hidden="!status" :aria-label="t('News search')" :title="t('NEWS SEARCH')" :toggle-words="sectionWords" :glow="false" scroll>
  <template v-if="status">
    <form class="news-search-form" role="search" @submit.prevent="store.search(text)">
      <input v-model="text" type="search" minlength="2" maxlength="120" :aria-label="t('Country, city or topic')" :placeholder="t('Country, city or topic')" autocomplete="off" />
      <UiButton type="submit" :label="t('Search news')"><UiIcon name="search" :size="null" /></UiButton>
      <UiCloseButton type="button" bare glyph="icon" :label="t('Close news search')" @click="store.close()" />
    </form>
    <div class="news-search-days" role="group" :aria-label="t('How far back')">
      <UiButton v-for="count in NEWS_DAYS" :key="count" type="button" :pressed="days === count" pressed-class="is-on" @click="store.search(query, { within: count })">{{ dayLabel(count) }}</UiButton>
    </div>
    <p v-if="note" class="news-search-note" role="status" aria-live="polite">{{ note }}</p>
    <ol v-if="items.length" class="news-search-list">
      <li v-for="item in items" :key="item.url">
        <a :href="item.url" target="_blank" rel="noopener noreferrer" dir="auto">{{ item.title }}</a>
        <div class="news-search-meta">
        <small dir="auto">{{ [item.source, when(item.publishedMs)].filter(Boolean).join(' · ') }}</small>
        <UiButton v-if="item.place" type="button" class="news-search-place" :label="t('Go to {place}', { place: item.place.name })" @click="goTo(item.place)"><UiIcon name="location_on" :size="null" />{{ item.place.name }}</UiButton>
        </div>
      </li>
    </ol>
    <p v-if="items.length" class="news-search-note">{{ t('Source: {source}. Places are read from the headline and can be wrong.', { source }) }}</p>
  </template>
</RailPanel>
</template>

<style scoped>
.news-search-form,
.news-search-days {
  display: flex;
  gap: 6px;
}
.news-search-form input {
  flex: 1;
  min-width: 0;
  padding: 6px 10px;
  border: 1px solid rgba(95, 227, 174, 0.28);
  border-radius: 8px;
  background: rgba(2, 15, 20, 0.6);
  color: inherit;
  font: inherit;
  font-size: 13px;
}
.news-search-form input:focus-visible {
  outline: 2px solid #5fe3ae;
  outline-offset: 1px;
}
.news-search-form button,
.news-search-days button,
.news-search-place {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid rgba(95, 227, 174, 0.28);
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.news-search-days button.is-on {
  background: rgba(95, 227, 174, 0.2);
  color: #8eeec8;
}
.news-search-note {
  margin: 2px 0;
  font-size: 11px;
  opacity: 0.75;
}
.news-search-list {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 13px;
  line-height: 1.4;
}
.news-search-list li {
  padding: 8px 0;
  border-bottom: 1px solid rgba(95, 227, 174, 0.12);
}
.news-search-list a {
  display: block;
}
.news-search-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 3px;
}
.news-search-list small {
  font-size: 11px;
  opacity: 0.7;
}
.news-search-place {
  flex: none;
  padding: 2px 8px;
  font-size: 11px;
  border-radius: 999px;
  color: #8eeec8;
}
.news-search-place :deep(.ui-icon),
.news-search-place :deep(.material-symbols-outlined) {
  font-size: 14px;
}
</style>
