import assert from 'node:assert/strict';
import test from 'node:test';
import { newsAsked, placeInTitle, searchNews } from './newsSearch.js';

const pack = {
  names: new Map([
    ['karachi', [['Karachi', 24.9, 67, 14_900_000, 'PK', 'Q1']]],
    ['new york city', [['New York City', 40.7, -74, 8_800_000, 'US', 'Q2']]],
    ['nice', [['Nice', 43.7, 7.3, 340_000, 'FR', 'Q3']]],
    ['smallville', [['Smallville', 1, 1, 20_000, 'US', 'Q4']]],
  ]),
  countries: new Map([
    ['pakistan', 'PK'],
    ['chad', 'TD'],
  ]),
};

test('a headline names its first large city, else a country', () => {
  const place = (title) => placeInTitle(title, pack)?.query ?? null;
  assert.equal(place("Rain halts Karachi's port"), 'Karachi, Pakistan');
  assert.equal(place('Pakistan, Karachi agree'), 'Karachi, Pakistan');
  assert.equal(place('Pakistan agrees'), 'Pakistan');
  assert.equal(placeInTitle('Pakistan agrees', pack, 'pakistan'), null);
  assert.equal(place('In New York City, snow'), 'New York City, United States');
  for (const title of [
    'Nice weather',
    'karachi in lower case',
    'Chad Smith wins',
    'Smallville votes',
    '',
  ])
    assert.equal(place(title), null, title);
});

test('a line asks for news in either order; layer commands do not', () => {
  for (const [line, asked] of [
    ['news Karachi', 'Karachi'],
    ['latest news about floods', 'floods'],
    ['Pakistan news', 'Pakistan'],
    ['headlines in Saudi Arabia', 'Saudi Arabia'],
    ['news', ''],
    ['latest news', ''],
    ['show news', ''],
    ['turn off the news', ''],
    ['news layer', ''],
    ['news on', ''],
    ['karachi', ''],
  ])
    assert.equal(newsAsked(line), asked, line);
});

test('unsafe links are dropped and failures are named', async () => {
  const answer = (body, init) => ({
    fetchImpl: async () => Response.json(body, init),
  });
  const { items } = await searchNews(
    { query: 'x y' },
    answer({
      source: 'GDELT',
      items: [
        { title: 'a', url: 'javascript:alert(1)', publishedMs: 1 },
        { title: 'b', url: 'https://b.example/', publishedMs: 1 },
      ],
    }),
  );
  assert.deepEqual(
    items.map(({ title }) => title),
    ['b'],
  );
  await assert.rejects(
    searchNews({ query: 'x y' }, answer({}, { status: 429 })),
    {
      code: 'busy',
    },
  );
  await assert.rejects(
    searchNews({ query: 'x y' }, answer({}, { status: 502 })),
    {
      code: 'down',
    },
  );
});
