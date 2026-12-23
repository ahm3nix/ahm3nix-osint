import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogForSurface, composeCatalog, coreTools } from '../index.js';

const places = {
  resolve: async (name) =>
    name === 'Pakistan'
      ? { name: 'Pakistan', point: { lat: 30, lon: 70 } }
      : null,
};

const answer = {
  country: { code: 'PK', name: 'Pakistan' },
  channels: {
    status: 'ok',
    items: [
      {
        name: 'ARY News',
        youtubeChannelId: 'UCMmpLL2ucRHAXbNHiCPyIyg',
        news: true,
        url: 'https://www.youtube.com/channel/UCMmpLL2ucRHAXbNHiCPyIyg/live',
      },
    ],
  },
  headlines: {
    status: 'ok',
    items: [
      {
        title: 'Budget passed',
        url: 'https://example.com/a',
        source: 'Dawn',
        publishedMs: Date.UTC(2026, 11, 6, 9),
      },
    ],
  },
  influencers: {
    status: 'error',
    items: [],
  },
};

function mediaService(result = answer) {
  return {
    calls: [],
    async getCountryMedia(where) {
      this.calls.push(where);
      return result;
    },
  };
}

test('country media answers TV, headlines and influencers for a named country', async () => {
  const countryMedia = mediaService();
  const catalog = composeCatalog({
    tools: coreTools,
    services: { places, countryMedia },
  });
  const result = await catalog.call('get_country_media', {
    location: { place: 'Pakistan' },
  });
  assert.deepEqual(countryMedia.calls, [{ lat: 30, lon: 70 }]);
  assert.equal(
    result.summary,
    'Pakistan: 1 TV channel, 1 headline, influencers unavailable right now.',
  );
  assert.deepEqual(result.data.country, { code: 'PK', name: 'Pakistan' });
  assert.equal(result.data.tv_channels[0].name, 'ARY News');
  assert.equal(result.data.headlines[0].source, 'Dawn');
  assert.equal(
    result.data.headlines[0].published_at,
    '2026-12-06T09:00:00.000Z',
  );
  assert.equal(result.data.influencers, null);
  assert.deepEqual(result.data.view.layers, ['country-media']);
  assert.equal(result.data.view.camera.lat, 30);
});

test('country media at sea says no country', async () => {
  const catalog = composeCatalog({
    tools: coreTools,
    services: { places, countryMedia: mediaService(null) },
  });
  await assert.rejects(
    catalog.call('get_country_media', { location: { lat: 0, lon: -30 } }),
    /No country/,
  );
});

test('MCP offers country media and weather; voice does not offer country media', () => {
  const catalog = composeCatalog({
    tools: coreTools,
    services: { places, countryMedia: mediaService(), weather: {} },
  });
  const mcp = catalogForSurface(catalog, 'mcp');
  const voice = catalogForSurface(catalog, 'voice');
  const names = (catalog) => catalog.list().map((tool) => tool.name);
  assert.ok(names(mcp).includes('get_country_media'));
  assert.ok(names(mcp).includes('get_weather'));
  assert.ok(!names(voice).includes('get_country_media'));
});
