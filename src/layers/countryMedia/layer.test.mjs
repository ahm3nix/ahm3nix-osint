import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_MEDIA_LAYER_ID, createCountryMediaLayer } from './index.js';

const PK = {
  country: { code: 'PK', name: 'Pakistan' },
  channels: { status: 'ok', items: [{ name: 'ARY News', youtubeChannelId: 'UCMmpLL2ucRHAXbNHiCPyIyg', news: true, url: 'u' }] },
  headlines: { status: 'ok', items: [{ title: 'T', url: 'https://example.com', source: null, publishedMs: null }] },
  influencers: { status: 'ok', items: [] },
  fetchedAt: 1,
};
const IN = { ...PK, country: { code: 'IN', name: 'India' } };

function fixture({ answers = {} } = {}) {
  const asked = [];
  const published = [];
  let moveEnd = null;
  let removed = 0;
  const timers = [];
  let centre = { lat: 33.7, lon: 73.1 };
  // Each read asks twice: the fast sections, then the slow one. `asked`
  // lists the reads (by their fast request); `slow` holds the slow requests
  // until a test lets them answer.
  const slow = [];
  const source = {
    async getCountryMedia(where, { signal, parts } = {}) {
      const fast = parts.includes('headlines');
      if (fast) asked.push(where);
      const key = where.code ?? `${Math.round(where.lat)},${Math.round(where.lon)}`;
      const answer = key in answers ? answers[key] : PK;
      if (!fast) await new Promise((resolve) => slow.push(resolve));
      if (answer instanceof Error) throw answer;
      signal?.throwIfAborted();
      if (!answer) return answer;
      const only = (name) => (parts.includes(name) ? answer[name] : { status: 'loading', items: [] });
      return { ...answer, channels: only('channels'), headlines: only('headlines'), influencers: only('influencers') };
    },
  };
  const layer = createCountryMediaLayer({
    source,
    publishPanel: (view) => published.push(view),
    camera: () => ({
      on(name, fn) {
        assert.equal(name, 'moveEnd');
        moveEnd = fn;
        return () => {
          removed += 1;
          moveEnd = null;
        };
      },
    }),
    centreOf: () => centre,
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: () => {},
  });
  const rowInvalidations = { n: 0 };
  layer.init({}, { panel: { invalidate: () => (rowInvalidations.n += 1) } });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const runTimers = async () => {
    while (timers.length) timers.shift().fn();
    await settle();
  };
  return {
    layer,
    asked,
    answerSlow: async () => {
      while (slow.length) slow.shift()();
      await settle();
    },
    published,
    rowInvalidations,
    timers,
    runTimers,
    settle,
    move: (lat, lon) => {
      centre = { lat, lon };
      moveEnd?.();
    },
    get listening() {
      return moveEnd !== null;
    },
    get removed() {
      return removed;
    },
  };
}

test('the layer is camera-driven and named', () => {
  const { layer } = fixture();
  assert.equal(layer.id, COUNTRY_MEDIA_LAYER_ID);
  assert.equal(layer.id, 'country-media');
  assert.equal(layer.updateInterval, 0);
});

test('enabling reads the country at the view centre and publishes it', async () => {
  const f = fixture();
  f.layer.enable();
  assert.equal(f.listening, true);
  assert.equal(f.published.at(-1).status, 'loading');
  await f.settle();
  assert.deepEqual(f.asked, [{ lat: 33.7, lon: 73.1 }]);
  const view = f.published.at(-1);
  assert.equal(view.status, 'ok');
  assert.equal(view.owner, 'country-media');
  assert.deepEqual(view.country, { code: 'PK', name: 'Pakistan' });
  assert.equal(view.channels.items[0].name, 'ARY News');
  assert.equal(f.layer.getStats().count, 2);
  assert.ok(f.rowInvalidations.n > 0);
});

test('a pan inside the same half-degree cell reads nothing; a new cell after settling does', async () => {
  const f = fixture({ answers: { '23,78': IN } });
  f.layer.enable();
  await f.settle();
  f.move(33.8, 73.2);
  await f.runTimers();
  assert.equal(f.asked.length, 1);
  f.move(23.2, 77.6);
  assert.equal(f.asked.length, 1, 'nothing before the settle timer');
  await f.runTimers();
  assert.equal(f.asked.length, 2);
  assert.equal(f.published.at(-1).country.code, 'IN');
});

test('the same country from another cell keeps its view without a loading flash', async () => {
  const f = fixture();
  f.layer.enable();
  await f.settle();
  const before = f.published.length;
  f.move(30.2, 71.5);
  await f.runTimers();
  const after = f.published.slice(before);
  assert.ok(after.every((view) => view.status === 'ok'));
});

test('the sea says so; an error keeps the country and reports it', async () => {
  const f = fixture({ answers: { '0,-30': null, '23,78': new Error('HTTP 502') } });
  f.layer.enable();
  await f.settle();
  f.move(0, -30);
  await f.runTimers();
  assert.equal(f.published.at(-1).status, 'sea');
  f.move(23.2, 77.6);
  await f.runTimers();
  assert.equal(f.published.at(-1).status, 'error');
  assert.match(f.layer.getStats().error, /502/);
});

test('choosing a country by code reads it at once', async () => {
  const f = fixture({ answers: { IN } });
  f.layer.enable();
  await f.settle();
  await f.layer.showCountry('IN');
  assert.deepEqual(f.asked.at(-1), { code: 'IN' });
  assert.equal(f.published.at(-1).country.code, 'IN');
  await f.layer.showCountry('nope');
  assert.deepEqual(f.asked.at(-1), { code: 'IN' }, 'a bad code is not asked');
});

test('disabling stops listening and clears the panel', async () => {
  const f = fixture();
  f.layer.enable();
  await f.settle();
  f.layer.disable();
  assert.equal(f.removed, 1);
  assert.equal(f.published.at(-1), null);
  assert.equal(f.layer.getStats().count, 0);
  f.move(23, 78);
  await f.runTimers();
  assert.equal(f.asked.length, 1);
});

test('TV and news show first; influencers follow when they arrive', async () => {
  const withPeople = {
    ...PK,
    influencers: { status: 'ok', items: [{ name: 'Ayeza Khan', accounts: [] }] },
  };
  const f = fixture({ answers: { '34,73': withPeople } });
  f.layer.enable();
  await f.settle();
  const first = f.published.at(-1);
  assert.equal(first.status, 'ok');
  assert.equal(first.headlines.items.length, 1);
  assert.equal(first.influencers.status, 'loading');
  await f.answerSlow();
  const second = f.published.at(-1);
  assert.equal(second.influencers.status, 'ok');
  assert.equal(second.influencers.items[0].name, 'Ayeza Khan');
  assert.equal(second.headlines.items.length, 1, 'the fast sections are kept');
});

test('a slow answer for a country left behind is dropped', async () => {
  const f = fixture({ answers: { '23,78': IN } });
  f.layer.enable();
  await f.settle();
  f.move(23.2, 77.6);
  await f.runTimers();
  await f.answerSlow();
  assert.equal(f.published.at(-1).country.code, 'IN');
});
