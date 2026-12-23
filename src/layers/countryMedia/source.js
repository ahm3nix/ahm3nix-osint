import { readResponseJsonCapped } from '../../sources/httpBody.js';

/** A country media answer is small: a few dozen rows. */
const MAX_BYTES = 2 * 1024 * 1024;
const PLATFORMS = new Set(['instagram', 'x', 'tiktok', 'youtube']);
const YOUTUBE_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;

const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const orNull = (value) => (isText(value) ? value : null);
const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);

function httpsUrl(value) {
  if (!isText(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function section(raw, item) {
  // A section the request did not ask for (`parts`) is still to come.
  if (raw === undefined) return { status: 'loading', items: [] };
  const status = raw?.status === 'ok' ? 'ok' : 'error';
  const items = Array.isArray(raw?.items)
    ? raw.items.map(item).filter(Boolean)
    : [];
  return { status, items };
}

const channel = (raw) => {
  if (!isText(raw?.name) || !YOUTUBE_CHANNEL.test(raw?.youtubeChannelId ?? ''))
    return null;
  return {
    name: raw.name,
    youtubeChannelId: raw.youtubeChannelId,
    news: raw.news === true,
    url: `https://www.youtube.com/channel/${raw.youtubeChannelId}/live`,
  };
};

const headline = (raw) => {
  const url = httpsUrl(raw?.url);
  if (!isText(raw?.title) || !url) return null;
  return {
    title: raw.title,
    url,
    source: orNull(raw.source),
    publishedMs: finiteOrNull(raw.publishedMs),
  };
};

const account = (raw) => {
  const url = httpsUrl(raw?.url);
  if (!PLATFORMS.has(raw?.platform) || !isText(raw?.handle) || !url)
    return null;
  if (!Number.isFinite(raw.followers) || raw.followers < 0) return null;
  return {
    platform: raw.platform,
    handle: raw.handle,
    url,
    followers: raw.followers,
    asOf: /^\d{4}-\d{2}$/.test(raw.asOf ?? '') ? raw.asOf : null,
  };
};

const person = (raw) => {
  if (!isText(raw?.name)) return null;
  const accounts = Array.isArray(raw.accounts)
    ? raw.accounts.map(account).filter(Boolean)
    : [];
  if (!accounts.length) return null;
  return { name: raw.name, accounts };
};

/**
 * Same-origin client for the local server's `/api/country-media` route.
 * @param {{fetchImpl?: typeof fetch}} [options]
 */
export function createCountryMediaSource({
  fetchImpl = (...args) => globalThis.fetch(...args),
} = {}) {
  return {
    /**
     * TV channels, headlines and influencers for a country, by point or code.
     * Resolves null when the point is not in any country (the sea).
     * `parts` asks for only those sections; the others come back 'loading'.
     * @param {{lat: number, lon: number}|{code: string}} where
     * @param {{signal?: AbortSignal, parts?: string[]}} [options]
     */
    async getCountryMedia(where, { signal, parts } = {}) {
      signal?.throwIfAborted();
      const params =
        'code' in where
          ? new URLSearchParams({ country: where.code })
          : new URLSearchParams({
              lat: where.lat.toFixed(3),
              lon: where.lon.toFixed(3),
            });
      if (parts) params.set('parts', parts.join(','));
      const response = await fetchImpl(`/api/country-media?${params}`, {
        signal,
      });
      if (response.status === 404) {
        await response.body?.cancel?.();
        return null;
      }
      if (!response.ok)
        throw new Error(`Country media unavailable (HTTP ${response.status})`);
      const payload = await readResponseJsonCapped(response, MAX_BYTES, signal);
      signal?.throwIfAborted();
      const country = payload?.country;
      if (!/^[A-Z]{2}$/.test(country?.code ?? '') || !isText(country?.name))
        throw new Error('Malformed country media response');
      return {
        country: { code: country.code, name: country.name },
        channels: section(payload.channels, channel),
        headlines: section(payload.headlines, headline),
        influencers: section(payload.influencers, person),
        fetchedAt: finiteOrNull(payload.fetchedAt),
      };
    },
  };
}
