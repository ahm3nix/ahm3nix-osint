// The stories written as data: complete, playable, and found by country.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_STORIES } from '../scenes/countryStories.js';
import { SCENE_RECIPES } from '../scenes/recipes.js';
import { STORY_TAGS } from '../scenes/storyTags.js';
import { LAYER_FACTS, shippedStory } from './catalog.js';
import {
  countriesOf,
  metaFor,
  storyDistance,
  windowText,
} from './storyMeta.js';
import { flagEmoji } from '../data/aircraftCountry.js';

const stories = SCENE_RECIPES.map((recipe) => shippedStory(recipe));
const story = (id) => stories.find((s) => s.sceneId === id);

test('every country story is complete', () => {
  const regions = [
    'Europe',
    'Middle East',
    'South Asia',
    'North America',
    'East Asia',
    'Global',
  ];
  for (const s of COUNTRY_STORIES) {
    assert.ok(s.id && s.title && s.description && s.sources.length, s.id);
    assert.ok(regions.includes(s.region), s.id);
    assert.ok(
      s.topics.length && s.topics.every((x) => STORY_TAGS.includes(x)),
      s.id,
    );
    assert.ok(
      s.countries.length && s.countries.every((c) => flagEmoji(c)),
      s.id,
    );
    assert.ok(
      s.layers.every((id) => LAYER_FACTS[id]),
      s.id,
    );
    for (const [, , url] of s.sources) assert.match(url, /^https:\/\//);
    for (const shot of s.shots) {
      assert.ok(shot.place && shot.caption, s.id);
      assert.ok(
        Math.abs(shot.lat) <= 85 && Math.abs(shot.lon) <= 180 && shot.alt > 0,
        s.id,
      );
    }
    if (s.from) assert.ok(Date.parse(s.from) <= Date.parse(s.to), s.id);
  }
});

test('a country story plays its shots with their places and captions', () => {
  for (const source of COUNTRY_STORIES) {
    const s = story(source.id);
    assert.deepEqual(
      s.chapters.map((c) => [c.title, c.caption]),
      source.shots.map((shot) => [shot.place, shot.caption]),
    );
  }
});

test('stories are found by country and by how near they are', () => {
  const countries = countriesOf(stories);
  for (const code of ['PK', 'SA', 'US']) assert.ok(countries.includes(code));
  assert.deepEqual(metaFor({ id: 'gev:flights-radar' }).countries, []);
  const lahore = { lat: 31.5, lon: 74.3 };
  const far = storyDistance(story('hurricane-helene'), lahore);
  assert.ok(storyDistance(story('pakistan-floods-2022'), lahore) < far);
  assert.equal(storyDistance(story('flights-radar'), lahore), Infinity);
  assert.equal(storyDistance(story('karachi-port'), null), Infinity);
});

test('a card shows the dates of a past event, and Live for live data', () => {
  assert.match(windowText(story('pakistan-floods-2022')), /Jun.*Oct 2022/);
  assert.match(windowText(story('hurricane-helene')), /26.*2024/);
  assert.equal(windowText(story('karachi-port')), 'Live');
});

test('a tilted camera stands back from its place, to look at it', () => {
  const recipe = SCENE_RECIPES.find((r) => r.id === 'karachi-port');
  const source = COUNTRY_STORIES.find((s) => s.id === 'karachi-port');
  const [camera, place] = [recipe.cameraPath[1], source.shots[1]];
  const backM = (place.lat - camera.lat) * 111320;
  assert.ok(Math.abs(Math.atan2(camera.alt, backM) * (180 / Math.PI) + camera.pitch) < 0.1);
  assert.equal(camera.lon, place.lon);
});
