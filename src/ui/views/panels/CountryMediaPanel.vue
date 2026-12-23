<script setup>
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { formatDate, formatNumber, t } from '../../../i18n/index.js';
import { createYouTubeLivePlayer } from '../../../data/youtubeLivePlayer.js';
import UiButton from '../../kit/UiButton.vue';
import UiIcon from '../../kit/UiIcon.vue';
import RailPanel from '../../rail/RailPanel.vue';
import { usePanelChromeStore } from '../../stores/panelChrome.js';
import { useCountryMediaPanelStore } from '../../stores/countryMediaPanel.js';

// The Country media layer's section in Context (src/layers/countryMedia):
// the country at the map centre, its TV channels live on YouTube, its top
// headlines and its most-followed public figures. Nothing plays until the
// viewer presses Play; collapsing the section or Context stops the player.
const PANEL_ID = 'country-media-panel';
// Brand names, shown as written in every language.
const PLATFORM_NAMES = Object.freeze({ instagram: 'Instagram', x: 'X', tiktok: 'TikTok', youtube: 'YouTube' });

const { panel } = storeToRefs(useCountryMediaPanelStore());
const { panels } = storeToRefs(usePanelChromeStore());
const hidden = computed(
  () =>
    !panel.value ||
    (panels.value[PANEL_ID]?.collapsed ?? false) ||
    panels.value['global-context-panel']?.collapsed === true,
);

const channels = computed(() => panel.value?.channels?.items ?? []);
const channelIndex = ref(0);
const channel = computed(() => channels.value[Math.min(channelIndex.value, channels.value.length - 1)] ?? null);
const playerHost = ref(null);
const playerState = ref('idle');
let player = null;

function stop() {
  player?.destroy();
  player = null;
  playerState.value = 'idle';
}
function play() {
  if (hidden.value || !channel.value || !playerHost.value) return;
  stop();
  player = createYouTubeLivePlayer({
    host: playerHost.value,
    channelId: channel.value.youtubeChannelId,
    onChange: ({ state }) => (playerState.value = state),
  });
}
function step(delta) {
  const n = channels.value.length;
  if (n < 2) return;
  stop();
  channelIndex.value = (channelIndex.value + delta + n) % n;
}
// A new country starts at its first channel, stopped.
watch(
  () => panel.value?.country?.code ?? null,
  () => {
    stop();
    channelIndex.value = 0;
  },
);
watch(hidden, (now) => {
  if (now) stop();
});
onBeforeUnmount(stop);

// A YouTube account Wikidata knows only by its channel id has no @handle.
const handleText = (account) =>
  /^UC[A-Za-z0-9_-]{22}$/.test(account.handle) ? t('YouTube channel') : `@${account.handle}`;
const compact = (value) => formatNumber(value, { notation: 'compact', maximumFractionDigits: 1 });
const day = (ms) => (Number.isFinite(ms) ? formatDate(ms, { day: 'numeric', month: 'short' }) : '');
const statusLine = computed(() => {
  const view = panel.value;
  if (!view) return '';
  if (view.status === 'loading') return t('Loading');
  if (view.status === 'sea') return t('Move the map over a country');
  if (view.status === 'error') return t('Country media unavailable');
  return '';
});
const sectionWords = computed(() => ({
  expandLabel: t('Expand Country media section'),
  collapseLabel: t('Collapse Country media section'),
  expandTitle: t('Expand Country media'),
  collapseTitle: t('Collapse Country media'),
}));
</script>

<template>
<RailPanel :id="PANEL_ID" tag="section" :hidden="!panel" :aria-label="t('Country media for the country at the map centre')" :title="t('COUNTRY MEDIA')" :toggle-words="sectionWords" :glow="false" scroll>
  <template v-if="panel">
    <div class="live-subject country-media-subject">{{ panel.country?.name ?? '' }}</div>
    <p v-if="statusLine" class="live-status" role="status" aria-live="polite">{{ statusLine }}</p>

    <template v-if="panel.status === 'ok'">
      <h3 class="country-media-heading">{{ t('Live TV') }}</h3>
      <p v-if="panel.channels.status !== 'ok'" class="country-media-note">{{ t('Could not load this part. It will be tried again.') }}</p>
      <p v-else-if="!channels.length" class="country-media-note">{{ t('No TV channel with a YouTube channel is on record for {name}.', { name: panel.country.name }) }}</p>
      <template v-else>
        <div class="live-pick" role="group" :aria-label="t('Stream')">
          <UiButton v-if="channels.length > 1" type="button" class="live-step" @click="step(-1)" :aria-label="t('Previous stream')" :title="t('Previous stream')"><UiIcon name="chevron_left" :size="null" /></UiButton>
          <span class="live-stream-title" aria-live="polite">{{ channel.name }}<small v-if="channels.length > 1"> · {{ channelIndex + 1 }}/{{ channels.length }}</small></span>
          <UiButton v-if="channels.length > 1" type="button" class="live-step" @click="step(1)" :aria-label="t('Next stream')" :title="t('Next stream')"><UiIcon name="chevron_right" :size="null" /></UiButton>
        </div>
        <p class="live-privacy">{{ t('Video plays from YouTube, which sees your IP address.') }}</p>
        <div class="live-screen" :class="{ active: playerState === 'playing' || playerState === 'loading' }">
          <div ref="playerHost" class="live-player-host"></div>
          <UiButton v-if="playerState === 'idle'" class="live-play" @click="play"><UiIcon name="play_arrow" :size="null" />{{ t('Play') }}</UiButton>
          <div v-if="playerState === 'offline' || playerState === 'unavailable'" class="live-card" :class="{ offline: playerState === 'offline', unavailable: playerState === 'unavailable' }">
            <span class="live-card-dot" aria-hidden="true"></span>
            <strong>{{ playerState === 'offline' ? t('Stream is offline') : t('This stream cannot play here') }}</strong>
            <UiButton v-if="playerState === 'offline'" @click="play">{{ t('Try again') }}</UiButton>
          </div>
        </div>
        <p class="live-credit"><a :href="channel.url" target="_blank" rel="noopener noreferrer">{{ t('Open on YouTube') }}</a></p>
      </template>

      <h3 class="country-media-heading">{{ t('Headlines') }}</h3>
      <p v-if="panel.headlines.status !== 'ok'" class="country-media-note">{{ t('Could not load this part. It will be tried again.') }}</p>
      <p v-else-if="!panel.headlines.items.length" class="country-media-note">{{ t('No headlines right now.') }}</p>
      <ol v-else class="country-media-list">
        <li v-for="item in panel.headlines.items" :key="item.url">
          <a :href="item.url" target="_blank" rel="noopener noreferrer">{{ item.title }}</a>
          <small v-if="item.source || item.publishedMs"> {{ [item.source, day(item.publishedMs)].filter(Boolean).join(' · ') }}</small>
        </li>
      </ol>

      <h3 class="country-media-heading">{{ t('Influencers') }}</h3>
      <p v-if="panel.influencers.status === 'loading'" class="country-media-note" role="status">{{ t('Loading') }}</p>
      <p v-else-if="panel.influencers.status !== 'ok'" class="country-media-note">{{ t('Could not load this part. It will be tried again.') }}</p>
      <p v-else-if="!panel.influencers.items.length" class="country-media-note">{{ t('Nobody from {name} has follower counts on record.', { name: panel.country.name }) }}</p>
      <template v-else>
        <ol class="country-media-list country-media-people">
          <li v-for="person in panel.influencers.items" :key="person.name">
            <strong>{{ person.name }}</strong>
            <span v-for="account in person.accounts" :key="account.platform" class="country-media-account">
              {{ PLATFORM_NAMES[account.platform] }}
              <a :href="account.url" target="_blank" rel="noopener noreferrer">{{ handleText(account) }}</a>
              {{ compact(account.followers) }}<small v-if="account.asOf"> ({{ t('as of {date}', { date: account.asOf }) }})</small>
            </span>
          </li>
        </ol>
        <p class="country-media-note">{{ t('Follower counts come from Wikidata and can be years old; X counts stop in 2023.') }}</p>
      </template>
      <p class="live-credit">{{ t('Sources: YouTube, Google News, Wikidata') }}</p>
    </template>
  </template>
</RailPanel>
</template>

<style scoped>
.country-media-heading {
  margin: 10px 0 4px;
  font-size: 11px;
  letter-spacing: 0;
  text-transform: none;
  opacity: 0.75;
}
.country-media-note {
  margin: 2px 0 6px;
  font-size: 11px;
  opacity: 0.7;
}
.country-media-list {
  margin: 0;
  padding-inline-start: 18px;
  font-size: 12px;
  line-height: 1.35;
}
.country-media-list li {
  margin-bottom: 5px;
}
.country-media-list small {
  opacity: 0.65;
}
.country-media-people strong {
  display: block;
}
.country-media-account {
  display: block;
  font-size: 11px;
}
</style>
