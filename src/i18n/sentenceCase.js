/**
 * @module i18n/sentenceCase
 * @description Shows Core's all-capitals English labels in sentence case
 * ("DATA LAYERS" as "Data layers"). The source text stays as written: it is
 * the key every catalog translates, so only what an English page shows
 * changes. Text that already has a lowercase letter is left alone.
 */

/** Codes, units and names that keep their own capitals. */
const KEEP = new Map(
  (
    'ADS AHM3NIX AI AIS ALPR API B C CC CCTV COM COSPAR CRS CRT D E ECMWF ENE ESC ESE FIRMS FLIR FM ' +
    'FOV FPM FT GFS GS H HDG HTTP HUD ICAO ICAO24 ID IFS ISS K KM KT KTS L M M4 M5 MGRS MHZ MM ' +
    'MMSI MSL MW N NADIR NASA NE NM NNE NNW NORAD NVG NW OSM R RTLS S S2 SAR SDR SE SSE SSW ' +
    'SW T TLE TV UI USGS UTC V W WNW WSW WX X Z'
  )
    .split(' ')
    .map((word) => [word, word]),
);
for (const [word, shown] of [
  ['BHOTE', 'Bhote'],
  ['CHATGPT', 'ChatGPT'],
  ['FACEBOOK', 'Facebook'],
  ['GOOGLE', 'Google'],
  ['KOSHI', 'Koshi'],
  ['KM', 'km'],
  ['KT', 'kt'],
  ['KTS', 'kts'],
  ['FT', 'ft'],
  ['MHZ', 'MHz'],
  ['NADIR', 'nadir'],
  ['NEPAL', 'Nepal'],
  ['NM', 'NM'],
  ['OAUTH', 'OAuth'],
  ['STARLINK', 'Starlink'],
  ['YOUTUBE', 'YouTube'],
])
  KEEP.set(word, shown);

const cache = new Map();

/**
 * @param {string} text An English message, its `{placeholders}` included.
 * @returns {string}
 */
export function sentenceCase(text) {
  let shown = cache.get(text);
  if (shown !== undefined) return shown;
  const parts = text.split(/(\{[^}]*\})/);
  const own = parts.filter((_, i) => i % 2 === 0).join(' ');
  if (!/[A-Z]{2}/.test(own) || /[a-z]/.test(own)) shown = text;
  else {
    let first = !text.startsWith('{');
    shown = parts
      .map((part, i) =>
        i % 2
          ? part
          : part.replace(/[A-Z][A-Z0-9]*/g, (word) => {
              const lower = KEEP.get(word) ?? word.toLowerCase();
              const out =
                first && !KEEP.has(word)
                  ? lower[0].toUpperCase() + lower.slice(1)
                  : lower;
              first = false;
              return out;
            }),
      )
      .join('');
  }
  cache.set(text, shown);
  return shown;
}
