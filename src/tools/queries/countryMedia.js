/**
 * get_country_media: a country's TV channels on YouTube, its top headlines
 * (Google News) and its most-followed public figures (Wikidata), from the
 * Country media layer's local route.
 */

import { POINT_SCHEMA, resolvePoint } from '../area.js';
import { defineTool, ToolError } from '../catalog.js';
import { countNoun, isoTime } from '../results.js';
import { suggestView } from '../views.js';

/** High enough to see a whole country. */
const COUNTRY_ALTITUDE_M = 3_000_000;

const part = (section, noun) =>
  section?.status === 'ok'
    ? countNoun(section.items.length, noun)
    : `${noun}s unavailable right now`;

export const getCountryMedia = defineTool({
  name: 'get_country_media',
  title: 'Country media',
  description:
    "A country's live TV channels on YouTube, its top news headlines " +
    '(Google News) and its most-followed public figures on Instagram, X, ' +
    'TikTok and YouTube with follower counts (Wikidata; counts can be ' +
    'years old, X counts stop in 2023). Give the country by name or any ' +
    'point inside it.',
  inputSchema: {
    type: 'object',
    properties: { location: POINT_SCHEMA },
    required: ['location'],
    additionalProperties: false,
  },
  requires: ['countryMedia'],
  async run(args, { services, signal }) {
    const point = await resolvePoint(args.location, { services, signal });
    const media = await services.countryMedia.getCountryMedia(
      { lat: point.lat, lon: point.lon },
      { signal },
    );
    if (!media)
      throw new ToolError('invalid_arguments', `No country at ${point.label}`);
    const ok = (section) => section?.status === 'ok';
    return {
      summary:
        `${media.country.name}: ${part(media.channels, 'TV channel')}, ` +
        `${part(media.headlines, 'headline')}, ` +
        `${part(media.influencers, 'influencer')}.`,
      data: {
        country: media.country,
        tv_channels: ok(media.channels)
          ? media.channels.items.map((c) => ({
              name: c.name,
              news: c.news,
              live_url: c.url,
            }))
          : null,
        headlines: ok(media.headlines)
          ? media.headlines.items.map((h) => ({
              title: h.title,
              source: h.source,
              published_at: isoTime(h.publishedMs),
              url: h.url,
            }))
          : null,
        influencers: ok(media.influencers)
          ? media.influencers.items.map((p) => ({
              name: p.name,
              accounts: p.accounts.map((a) => ({
                platform: a.platform,
                handle: a.handle,
                followers: a.followers,
                as_of: a.asOf,
                url: a.url,
              })),
            }))
          : null,
        view: suggestView(services, {
          point: { lat: point.lat, lon: point.lon },
          altitudeM: COUNTRY_ALTITUDE_M,
          layers: ['country-media'],
        }),
      },
    };
  },
});
