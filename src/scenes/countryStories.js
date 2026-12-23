/**
 * The country stories, written as data in countryStories.json: one entry per
 * story, so a new one needs no code. Each has a title, a description, a
 * region, ISO country codes, topics (src/scenes/storyTags.js), the layers to
 * turn on, sources, and its shots: a place and its lat/lon, a caption, and the
 * camera's height, tilt and heading over it. A story about dated events has
 * `from` and `to`; one without shows live data.
 * `npm run i18n` reads their texts for translation.
 */
import stories from './countryStories.json' with { type: 'json' };

export const COUNTRY_STORIES = stories;

const DEFAULT_FLIGHT_S = 5;
const DEFAULT_HOLD_S = 6;
/** Slow enough for the voice-over, which starts as the flight does. */
const CAPTION_CHARS_PER_S = 11;
const holdFor = ({ caption }) =>
  Math.max(
    DEFAULT_HOLD_S,
    Math.ceil(caption.length / CAPTION_CHARS_PER_S) + 1 - DEFAULT_FLIGHT_S,
  );

const METERS_PER_DEGREE = 111320;

/**
 * The camera that looks at a shot's place: `alt` metres up and, when tilted,
 * back from it, so the place is in the middle of the view.
 */
function cameraOver({ lat, lon, alt, heading = 0, pitch = -90 }) {
  const rad = Math.PI / 180;
  const back = alt / Math.tan(-pitch * rad) / METERS_PER_DEGREE;
  return {
    lat: lat - back * Math.cos(heading * rad),
    lon: lon - (back * Math.sin(heading * rad)) / Math.cos(lat * rad),
    alt,
    heading,
    pitch,
    roll: 0,
  };
}

/** A country story as a scene recipe (src/scenes/recipes.js). */
function recipeOf(story) {
  return {
    id: story.id,
    title: story.title,
    // Joins projects saved before the story shipped.
    installAlongsideSceneId: 'flights-radar',
    installAlongsideFallbackSceneId: 'orbital-watch',
    style: 'normal',
    ui: { hidePanels: true, hudMode: 'minimal', safeFrame: '16:9' },
    layers: Object.fromEntries(story.layers.map((id) => [id, true])),
    post: { bloom: 0, sharpen: true, detectionMode: 'OFF' },
    cameraPath: story.shots.map((shot) => ({
      ...cameraOver(shot),
      duration: shot.duration ?? DEFAULT_FLIGHT_S,
      hold: shot.hold ?? holdFor(shot),
    })),
  };
}

export const COUNTRY_STORY_RECIPES = COUNTRY_STORIES.map(recipeOf);
