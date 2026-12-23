<script setup>
import { computed } from 'vue';
import { t } from '../../../i18n/index.js';
import { useStoriesStore } from '../../stores/stories.js';
import UiButton from '../../kit/UiButton.vue';

/**
 * The right rail over the story map (prototype `.ov-rail`): Open in GEV (it
 * opens the scene in GEV's Scenes panel), Share and the voice-over.
 */
const store = useStoriesStore();
// A scene saved on this device only: a link to it opens nothing elsewhere.
const localOnly = computed(() => !!store.byId(store.storyId)?.mine);

const speech = !!globalThis.speechSynthesis;
const speaking = computed(() => store.voice && store.voiceReady);
function toggleVoice() {
  if (!store.voiceReady) {
    store.flashHint(t('This device has no voice for this language'), 2600);
    return;
  }
  store.setVoice(!store.voice);
}

async function share() {
  const url = store.controller.shareLink();
  try {
    await navigator.clipboard.writeText(url);
    store.flashHint(t('Story link copied'), 1800);
  } catch {
    store.flashHint(url, 2600);
  }
}
</script>

<template>
  <div id="ovRail" class="ov ov-rail">
    <!-- The scene opens in GEV's Scenes panel. -->
    <UiButton
      id="railGev"
      class="rail-btn rail-gev"
      :aria-label="t('Open this moment in AHM3NIX')"
      @click="store.controller.openInGev()"
    >
      <span class="ic"><img class="eye" src="/ahm3nix.png" alt="" /></span
      >{{ t('Open') }}
    </UiButton>
    <UiButton
      v-if="!localOnly"
      id="railShare"
      class="rail-btn"
      :aria-label="t('Share this story')"
      @click="share"
    >
      <span class="ic"
        ><span class="share-icon" aria-hidden="true">&#x1F517;</span></span
      >{{ t('Share') }}
    </UiButton>
    <UiButton
      v-if="speech"
      id="railVoice"
      class="rail-btn"
      :aria-label="t('Voice-over')"
      :pressed="speaking"
      @click="toggleVoice"
    >
      <span class="ic">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" />
          <path
            :d="
              speaking
                ? 'M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11'
                : 'M16 9.5l5 5M21 9.5l-5 5'
            "
          />
        </svg> </span
      >{{ t('Voice', { context: 'story' }) }}
    </UiButton>
  </div>
</template>
