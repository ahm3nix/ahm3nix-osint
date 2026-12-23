// The voice-over: which voice, what it says, and when it stops.
import '../testSupport/registerDom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { createNarrator, narrationOf, pickVoice } from './narrator.js';
import { storyById } from './catalog.js';
import { useStoriesStore } from '../ui/stores/stories.js';
import StoryScreen from '../ui/views/stories/StoryScreen.vue';

const voice = (lang, localService = true) => ({ lang, localService, name: lang });
class Utterance {
  constructor(text) {
    this.text = text;
  }
}
function fakeSynth(voices = [voice('en-US')]) {
  const log = [];
  const synth = new EventTarget();
  return Object.assign(synth, {
    log,
    current: null,
    getVoices: () => voices,
    speak(u) {
      log.push(u.text);
      synth.current = u;
    },
    cancel() {
      log.push('(cancel)');
      const u = synth.current;
      synth.current = null;
      u?.onerror?.({ error: 'interrupted' });
    },
    end() {
      const u = synth.current;
      synth.current = null;
      u.onend();
    },
  });
}
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a voice is picked by language, on the device before online', () => {
  const online = voice('pt-BR', false);
  const voices = [online, voice('pt_PT'), voice('iw-IL'), voice('zh-TW'), voice('zh-CN')];
  assert.equal(pickVoice(voices, 'pt').lang, 'pt_PT');
  assert.equal(pickVoice(voices, 'he').lang, 'iw-IL');
  assert.equal(pickVoice(voices, 'zh-Hant').lang, 'zh-TW');
  assert.equal(pickVoice(voices, 'zh-CN').lang, 'zh-CN');
  assert.equal(pickVoice(voices, 'ar'), null);
  assert.equal(pickVoice([online], 'pt'), online);
  assert.equal(pickVoice([online], 'pt', { localOnly: true }), null);
});

test('a chapter says its caption, else the description, else its place', () => {
  const chapters = [{ title: 'A' }, { title: 'B', caption: 'C.' }, { title: 'Shot 3' }];
  const story = { description: 'D.', chapters };
  assert.deepEqual([0, 1, 2, 3].map((i) => narrationOf(story, i)), ['D.', 'C.', '', '']);
  assert.equal(narrationOf({ ...story, mine: true }, 0), 'A');
});

test('chapters never overlap, a pause cuts, and playing on reads again', async () => {
  const synth = fakeSynth();
  const n = createNarrator({ synth, Utterance });
  const v = voice('en-US');
  n.play({ key: 1, text: 'one', voice: v });
  n.play({ key: 2, text: 'two', voice: v });
  assert.deepEqual(synth.log, ['one']);
  synth.end();
  assert.deepEqual(synth.log, ['one', 'two']);
  n.pause();
  n.play({ key: 2, text: 'two', voice: v });
  await later(260);
  assert.deepEqual(synth.log, ['one', 'two'], 'a moment’s stop is not a pause');
  n.pause();
  await later(260);
  n.play({ key: 2, text: 'two', voice: v });
  assert.deepEqual(synth.log.slice(2), ['(cancel)', 'two']);
  synth.end();
  n.play({ key: 2, text: 'two', voice: v });
  assert.equal(synth.log.length, 4, 'a chapter read to its end is not repeated');
});

test('the story screen reads as it plays, and the Voice button silences it', async (t) => {
  const synth = fakeSynth();
  const before = [globalThis.speechSynthesis, globalThis.SpeechSynthesisUtterance];
  [globalThis.speechSynthesis, globalThis.SpeechSynthesisUtterance] = [synth, Utterance];
  const host = document.body.appendChild(document.createElement('div'));
  const pinia = createPinia();
  const store = useStoriesStore(pinia);
  store.connect({});
  const story = storyById('gev:karachi-port');
  store.storyId = story.id;
  const app = createApp(StoryScreen, { story }).use(pinia);
  app.mount(host);
  t.after(() => {
    app.unmount();
    host.remove();
    localStorage.removeItem('gevStoriesVoice');
    [globalThis.speechSynthesis, globalThis.SpeechSynthesisUtterance] = before;
  });
  assert.deepEqual(synth.log, [], 'silent until it plays');
  const play = (wallMs) => ({ wallMs, durationMs: story.durationMs, playing: true, chapterIndex: 0 });
  store.playback = play(100);
  await nextTick();
  assert.deepEqual(synth.log, [story.chapters[0].caption]);
  const button = host.querySelector('#railVoice');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  button.click();
  await nextTick();
  assert.equal(synth.log.at(-1), '(cancel)');
  assert.equal(localStorage.getItem('gevStoriesVoice'), '0');
  button.click();
  await nextTick();
  assert.equal(synth.log.at(-1), story.chapters[0].caption);
});
