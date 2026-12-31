import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { firstXmlBlock, xmlBlocks } from '../../../src/sources/xmlBlocks.js';
import { parseNewsRss } from '../../../src/layers/countryMedia/model.js';
import {
  parseCataloniaXml,
  parseHkCameraLocationsXml,
  parseTarkteeDatexImages,
  parseTarkteeDatexLocations,
} from '../cctv/sources.js';
import { parseTaiwanCctvXml } from '../cctv/taiwan.js';
import { parseJtwcFeed, parseJtwcWarning } from '../jtwc.js';
import { parseTitles } from '../news/gdeltEvents.js';
import { createDiskPruner, trimMemoryCache } from './boundedCache.js';

const fill = (text, length) =>
  text.repeat(Math.ceil(length / text.length)).slice(0, length);

test('xmlBlocks reads blocks in order and stops at one that never closes', () => {
  const read = (text) =>
    [...xmlBlocks(text, /<a\b[^<>]*>/gi, /<\/a>/gi)].map(({ body }) => body);
  assert.deepEqual(read('<a>1</a>x<A id="2">2<b/></A><a>3'), ['1', '2<b/>']);
  assert.deepEqual(read('<a><a>1</a></a>'), ['<a>1']);
  assert.deepEqual(read(''), []);
  assert.equal(firstXmlBlock('<a></a>', /<a>/g, /<\/a>/g), '');
  assert.equal(firstXmlBlock('<a>', /<a>/g, /<\/a>/g), undefined);
});

test('tags that never close do not hold the server', () => {
  const LENGTH = 1_000_000;
  // Quadratic before: 160 KB took 0.1 to 8.5 s, so 1 MB took 3 s to minutes.
  const cases = {
    taiwan: () => parseTaiwanCctvXml(fill('<CCTV>', LENGTH)),
    tarkteeLocations: () =>
      parseTarkteeDatexLocations(fill('<predefinedLocation id="a">', LENGTH)),
    tarkteeImages: () => parseTarkteeDatexImages(fill('<trafficView>', LENGTH)),
    openTag: () => parseTarkteeDatexImages(fill('<trafficView ', LENGTH)),
    catalonia: () => parseCataloniaXml(fill('<gml:featureMember>', LENGTH)),
    hongKong: () => parseHkCameraLocationsXml(fill('<image>', LENGTH)),
    jtwc: () =>
      assert.throws(() => parseJtwcWarning('sh0427', `${' '.repeat(LENGTH)}x`)),
    news: () => parseNewsRss(fill('<item>', LENGTH)),
    newsField: () => parseNewsRss(`<item>${fill('<title>', LENGTH)}</item>`),
    gdelt: () =>
      parseTitles(
        `a\tb\tc\td\thttps://example.com/x\t${fill('<PAGE_TITLE>', LENGTH)}`,
        { has: () => true },
      ),
  };
  for (const [name, run] of Object.entries(cases)) {
    const started = performance.now();
    run();
    const ms = performance.now() - started;
    assert.ok(ms < 2000, `${name} took ${Math.round(ms)} ms`);
  }
});

test('a storm feed cannot start an unbounded number of downloads', () => {
  const links = Array.from(
    { length: 99 },
    (_, i) => `/jtwc/products/sh${String(i + 1).padStart(2, '0')}26web.txt`,
  ).join(' ');
  const item = (guid, text) => `<item><guid>${guid}</guid>${text}</item>`;
  const none = 'No Current Tropical Cyclone Warnings';
  const prefixes = parseJtwcFeed(
    `<rss>${item('NWPAC-NIO-WARNINGS', none)}${item('EPAC-CPAC-WARNINGS', none)}${item('SH-WARNINGS', links)}</rss>`,
  );
  assert.equal(prefixes.length, 32);
  assert.equal(prefixes[0], 'sh0126');
});

test('the memory trim holds both the count and the total size', () => {
  const sizeOf = (value) => value.length;
  const map = new Map([
    ['a', 'xxxx'],
    ['b', 'xxxx'],
    ['c', 'xx'],
  ]);
  trimMemoryCache(map, { maxEntries: 9, maxBytes: 6, sizeOf });
  assert.deepEqual([...map.keys()], ['b', 'c']);
  trimMemoryCache(map, { maxEntries: 1, maxBytes: 100, sizeOf });
  assert.deepEqual([...map.keys()], ['c']);
});

test('the disk prune removes the oldest files and leaves other extensions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'gev-prune-'));
  try {
    for (const [index, name] of ['1.pbf', '2.pbf', '3.pbf'].entries()) {
      await writeFile(path.join(dir, name), 'x'.repeat(10));
      await utimes(path.join(dir, name), 1000 + index, 1000 + index);
    }
    await writeFile(path.join(dir, 'budget.json'), '{}');
    await createDiskPruner({
      dir,
      extension: '.pbf',
      maxEntries: 9,
      maxBytes: 20,
    }).prune();
    assert.deepEqual((await readdir(dir)).sort(), [
      '2.pbf',
      '3.pbf',
      'budget.json',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
