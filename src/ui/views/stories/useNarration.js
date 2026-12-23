import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { getLocale, onLocaleChange } from '../../../i18n/index.js';
import { createNarrator, narrationOf } from '../../../stories/narrator.js';
import { storyText } from '../../../stories/storyMeta.js';

/**
 * The voice-over of the open story, following its playback.
 * @param {{story: () => object, chapter: import('vue').Ref<number>,
 *   store: object}} options
 */
export function useNarration({ story, chapter, store }) {
  const narrator = createNarrator();
  const locale = ref(getLocale());
  const voices = ref(0);
  // A person's own scene is read only by a voice on the device: other voices
  // send the text to the browser maker's servers.
  const voice = computed(
    () => (
      voices.value,
      narrator.voiceFor(locale.value, { localOnly: !!story().mine })
    ),
  );
  const synth = globalThis.speechSynthesis;
  const loaded = () => (voices.value += 1);

  watch(
    voice,
    (found) => {
      store.voiceReady = !!found;
    },
    { immediate: true },
  );
  watch(
    [
      () => story().id,
      chapter,
      () => store.playback.playing,
      () => store.voice,
      voice,
    ],
    ([id, index, playing, on, speaker], [oldId, , , , oldSpeaker] = []) => {
      if (!on || id !== oldId || speaker !== oldSpeaker) narrator.reset();
      if (!on || !speaker) return;
      const { wallMs, durationMs } = store.playback;
      if (playing)
        narrator.play({
          key: `${id}#${index}`,
          text: storyText(narrationOf(story(), index)),
          voice: speaker,
        });
      // The last chapter may be read to its end after the picture stops.
      else if (wallMs < durationMs) narrator.pause();
    },
    { immediate: true },
  );
  // Played again from the start: a one-chapter story is read again too.
  watch(
    () => store.playback.wallMs,
    (now, before) => {
      if (now < before && now < 500 && chapter.value === 0) narrator.reset();
    },
    { flush: 'sync' },
  );

  let offLocale = null;
  onMounted(() => {
    synth?.addEventListener?.('voiceschanged', loaded);
    offLocale = onLocaleChange(() => (locale.value = getLocale()));
  });
  onBeforeUnmount(() => {
    synth?.removeEventListener?.('voiceschanged', loaded);
    offLocale?.();
    narrator.reset();
  });
}
