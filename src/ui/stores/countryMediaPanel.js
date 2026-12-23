import { defineStore } from 'pinia';
import { presented } from './presented.js';

/**
 * The Country media layer's view as the Context panel renders it
 * (src/layers/countryMedia): `{owner, status, country, channels, headlines,
 * influencers}`, or null while the layer is off. `status` is `loading`, `ok`,
 * `sea` (the view centre is not in a country) or `error`.
 */
export const useCountryMediaPanelStore = defineStore(
  'gev-country-media-panel',
  () => {
    const [panel, publish] = presented();
    return { panel, publish };
  },
);
