/**
 * Country media: for the country at the centre of the view, its national TV
 * channels live on YouTube, its top headlines (Google News) and its
 * most-followed public figures on Instagram, X, TikTok and YouTube
 * (Wikidata). Draws nothing on the globe; it follows the camera and hands
 * its view to the Context panel (`CountryMediaPanel.vue`).
 * @module layers/countryMedia
 */
import { msg, t } from '../../i18n/index.js';
import { findCamera } from '../../render/rendererOf.js';
import { groundAtViewCentre } from '../../render/viewCentre.js';
import { viewCentre } from '../streetLevel/view.js';

export const COUNTRY_MEDIA_LAYER_ID = 'country-media';
/** The camera must rest this long in a new cell before the country is read. */
export const COUNTRY_MEDIA_SETTLE_MS = 800;
/** Asked together, shown as each arrives: the fast sections, then the slow one. */
const FAST_PARTS = Object.freeze(['channels', 'headlines']);
const SLOW_PARTS = Object.freeze(['influencers']);
/** Cells are half a degree: a pan inside one reads nothing. */
const CELL_DEG = 0.5;

const cellOf = ({ lat, lon }) =>
  `${Math.floor(lat / CELL_DEG)}:${Math.floor(lon / CELL_DEG)}`;

/**
 * @param {{
 *   source: {getCountryMedia: Function},
 *   publishPanel?: (view: object|null) => void,
 *   camera?: (viewer: object) => ({on: Function}|null),
 *   centreOf?: (viewer: object) => ({lat: number, lon: number}|null),
 *   setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout,
 * }} options
 */
export function createCountryMediaLayer({
  source,
  publishPanel = () => {},
  camera = (viewer) => findCamera(viewer),
  // The ground under the screen's middle, as the weather layer reads it. The
  // middle of the visible box is no stand-in on a zoomed-out globe: framing
  // Japan, it lay 650 km south, at sea.
  centreOf = (viewer) => groundAtViewCentre(viewer) ?? viewCentre(viewer),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  if (typeof source?.getCountryMedia !== 'function')
    throw new TypeError('Country media requires a source');
  let _viewer = null;
  let _panel = null;
  let _enabled = false;
  let _removeCamera = null;
  let _settle = null;
  let _request = null;
  let _cell = null;
  /** The newest answer: `{status, country, channels, headlines, influencers}`. */
  let _view = null;
  let _error = null;
  let _lastUpdate = null;

  const notifyRow = () => _panel?.invalidate?.();
  const empty = () => ({ status: 'ok', items: [] });

  function publish(view) {
    _view = view;
    publishPanel(view ? { owner: COUNTRY_MEDIA_LAYER_ID, ...view } : null);
    notifyRow();
  }

  // TV and news answer in a few seconds; the most-followed people can take
  // a minute when Wikidata has to answer. Both are asked at once, and the
  // fast part is shown without waiting for the slow one.
  async function read(where, { showLoading }) {
    _request?.abort();
    const request = new AbortController();
    _request = request;
    const current = () =>
      !request.signal.aborted && _request === request && _enabled;
    if (showLoading)
      publish({
        status: 'loading',
        country: _view?.country ?? null,
        channels: empty(),
        headlines: empty(),
        influencers: empty(),
      });
    const ask = (parts) =>
      source.getCountryMedia(where, { signal: request.signal, parts });
    const fast = ask(FAST_PARTS);
    const slow = ask(SLOW_PARTS);
    // Read by fillInfluencers only after the fast part; never left unhandled.
    slow.catch(() => {});
    try {
      const answer = await fast;
      if (!current()) return;
      _error = null;
      _lastUpdate = Date.now();
      if (!answer) {
        publish({
          status: 'sea',
          country: null,
          channels: empty(),
          headlines: empty(),
          influencers: empty(),
        });
        return;
      }
      publish({ status: 'ok', ...answer });
    } catch (error) {
      if (!current()) return;
      console.warn('[Data:CountryMedia] Fetch error:', error);
      _error = error?.message || msg('Country media unavailable');
      publish({
        status: 'error',
        country: _view?.country ?? null,
        channels: empty(),
        headlines: empty(),
        influencers: empty(),
      });
      return;
    }
    // The read is done once TV and news are shown; the people follow.
    void fillInfluencers(slow, current);
  }

  /** Put the slow section into the view it belongs to, if still current. */
  async function fillInfluencers(slow, current) {
    let influencers;
    try {
      const more = await slow;
      if (!current()) return;
      if (more?.country?.code !== _view?.country?.code) return;
      influencers = more.influencers;
    } catch {
      if (!current()) return;
      influencers = { status: 'error', items: [] };
    }
    _lastUpdate = Date.now();
    publish({ ..._view, influencers });
  }

  /** Read the country at the view centre when it lies in a new cell. */
  function readCentre({ showLoading = false } = {}) {
    if (!_enabled || !_viewer) return;
    const centre = centreOf(_viewer);
    if (!centre || !Number.isFinite(centre.lat) || !Number.isFinite(centre.lon))
      return;
    const cell = cellOf(centre);
    if (cell === _cell) return;
    _cell = cell;
    return read({ lat: centre.lat, lon: centre.lon }, { showLoading });
  }

  function onMoveEnd() {
    if (!_enabled) return;
    if (_settle !== null) clearTimer(_settle);
    _settle = setTimer(() => {
      _settle = null;
      void readCentre();
    }, COUNTRY_MEDIA_SETTLE_MS);
  }

  const layer = {
    id: COUNTRY_MEDIA_LAYER_ID,
    name: 'Country media',
    icon: '📺',
    source: 'YouTube · Google News · Wikidata',
    // Camera-driven: it reads when the view settles, not on a timer.
    updateInterval: 0,

    init(viewer, { panel = null } = {}) {
      if (_viewer)
        throw new Error('Country media layer is already initialized');
      _viewer = viewer;
      _panel = panel;
    },

    enable() {
      if (_enabled) return;
      _enabled = true;
      _cell = null;
      _removeCamera =
        (_viewer && camera(_viewer)?.on('moveEnd', onMoveEnd)) || null;
      void readCentre({ showLoading: true });
    },

    disable() {
      _enabled = false;
      if (_settle !== null) clearTimer(_settle);
      _settle = null;
      _request?.abort();
      _request = null;
      _removeCamera?.();
      _removeCamera = null;
      _cell = null;
      _error = null;
      publish(null);
    },

    async update() {
      return _enabled;
    },

    destroy() {
      layer.disable();
      _viewer = null;
      _panel = null;
    },

    /**
     * Show a country chosen by its ISO code, wherever the camera is.
     * @param {string} code ISO 3166-1 alpha-2.
     */
    async showCountry(code) {
      if (!_enabled || typeof code !== 'string' || !/^[A-Z]{2}$/.test(code))
        return false;
      await read({ code }, { showLoading: true });
      return true;
    },

    getRowControls() {
      const name = _view?.country?.name;
      return {
        chips: [],
        info: name
          ? t('Country at the map centre: {name}', { name })
          : t('Move the map over a country'),
        infoTitle: t(
          'Live TV news channels on YouTube, top headlines from Google News and the most-followed public figures on Instagram, X, TikTok and YouTube (Wikidata), for the country at the centre of the map. Open the Context panel to see them.',
        ),
      };
    },

    getStats() {
      const count = _view
        ? _view.channels.items.length +
          _view.headlines.items.length +
          _view.influencers.items.length
        : 0;
      return { count, lastUpdate: _lastUpdate, stale: false, error: _error };
    },

    /** The newest view, as plain JSON, for tools and QA. */
    getAnalystRecords() {
      if (!_view?.country) return [];
      return [
        {
          id: `country-media:${_view.country.code}`,
          name: _view.country.name,
          channels: _view.channels.items.map((c) => c.name),
          headlines: _view.headlines.items.map((h) => h.title),
          influencers: _view.influencers.items.map((p) => p.name),
        },
      ];
    },
  };
  return layer;
}
