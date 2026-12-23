import { createCountryMediaLayer } from '../../layers/countryMedia/index.js';
import { useCountryMediaPanelStore } from '../../ui/stores/countryMediaPanel.js';
import { applicationPinia } from '../../ui/vueRuntime.js';

/** Wire the Country media layer into the application catalog and its Context panel. */
export function createApplicationCountryMedia(options) {
  return createCountryMediaLayer({
    publishPanel: (view) =>
      useCountryMediaPanelStore(applicationPinia()).publish(view),
    ...options,
  });
}
