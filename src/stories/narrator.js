/**
 * The voice-over: reads a story's chapters aloud with the voices the browser
 * already has (Web Speech API), so it needs no key and no server of ours.
 */

/** 'zh-Hant' and 'he' as voices name them, most fitting first. */
const VOICE_TAGS = {
  'zh-hant': ['zh-tw', 'zh-hk', 'zh-hant'],
  'zh-cn': ['zh-cn', 'zh-hans', 'zh-sg'],
  he: ['he', 'iw'],
  en: ['en-us', 'en-gb', 'en'],
};
/** A run reports itself stopped for a moment as it starts or changes shot. */
const STOP_AFTER_MS = 200;

const tagOf = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replaceAll('_', '-');

/**
 * The voice to read `locale` with, or null when the device has none.
 * @param {SpeechSynthesisVoice[]} voices
 * @param {string} locale
 * @param {{localOnly?: boolean}} [options] `localOnly`: never a voice that
 *   sends the text to its maker's servers.
 */
export function pickVoice(voices, locale, { localOnly = false } = {}) {
  const wanted = tagOf(locale);
  const tags = VOICE_TAGS[wanted] ?? [wanted];
  const usable = [...(voices ?? [])].filter(
    (voice) => !localOnly || voice.localService,
  );
  for (const tag of tags) {
    const matches = usable.filter((voice) => {
      const lang = tagOf(voice.lang);
      return lang === tag || lang.startsWith(`${tag}-`);
    });
    const best =
      matches.find((voice) => voice.localService && voice.default) ??
      matches.find((voice) => voice.localService) ??
      matches[0];
    if (best) return best;
  }
  return null;
}

/**
 * What the voice says for a chapter: its caption, else the story's
 * description on the first chapter, else the place's name. A person's own
 * untitled shots ("Shot 2") are not read out.
 * @param {object} story
 * @param {number} index
 * @returns {string} English source text ('' for nothing).
 */
export function narrationOf(story, index) {
  const chapter = story?.chapters?.[index];
  if (!chapter) return '';
  if (chapter.caption) return chapter.caption;
  if (index === 0 && !story.mine && story.description) return story.description;
  const title = chapter.title ?? '';
  return /^Shot \d+$/.test(title) ? '' : title;
}

/**
 * Speaks one chapter at a time. A chapter that comes up while the last one is
 * still being read waits for it to end; a pause or a jump cuts it short, and
 * playing on reads the unfinished chapter again from its start.
 * @param {{synth?: SpeechSynthesis, Utterance?: Function}} [speech]
 */
export function createNarrator({
  synth = globalThis.speechSynthesis,
  Utterance = globalThis.SpeechSynthesisUtterance,
} = {}) {
  const supported = !!synth && typeof Utterance === 'function';
  let line = null; // the chapter to read: { key, text, lang, voice, done }
  let speaking = null; // the line being read
  let current = null; // its utterance, held so it is not collected mid-speech
  let stopTimer = 0;

  function speak() {
    if (speaking || !line || line.done) return;
    const mine = line;
    const utterance = new Utterance(mine.text);
    utterance.lang = mine.voice.lang;
    utterance.voice = mine.voice;
    const finish = () => {
      if (current !== utterance) return; // cut short: not finished
      current = null;
      speaking = null;
      mine.done = true;
      speak();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    speaking = mine;
    current = utterance;
    synth.speak(utterance);
  }

  function cut() {
    clearTimeout(stopTimer);
    stopTimer = 0;
    if (!speaking) return;
    speaking = null;
    current = null;
    synth.cancel();
  }

  return {
    supported,
    /** @returns {SpeechSynthesisVoice|null} */
    voiceFor: (locale, options) =>
      supported ? pickVoice(synth.getVoices(), locale, options) : null,
    /** Read this chapter; the same one again does nothing unless cut short. */
    play({ key, text, voice }) {
      if (!supported || !voice) return;
      // Stopped to jump elsewhere: do not finish the old chapter first.
      if (stopTimer && line?.key !== key) cut();
      clearTimeout(stopTimer);
      stopTimer = 0;
      if (line?.key !== key) line = { key, text, voice, done: !text };
      speak();
    },
    /** The story paused or was moved: stop, unless it plays on at once. */
    pause() {
      if (!stopTimer) stopTimer = setTimeout(cut, STOP_AFTER_MS);
    },
    /** Stop now and forget the chapter, so it can be read afresh. */
    reset() {
      cut();
      line = null;
    },
  };
}
