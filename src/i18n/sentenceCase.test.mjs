import assert from 'node:assert/strict';
import test from 'node:test';
import { setEnglishDisplay, t, tn, translateKnown } from './index.js';
import { sentenceCase } from './sentenceCase.js';

test('all-capitals labels show in sentence case, codes and values untouched', () => {
  for (const [text, shown] of [
    ['DATA LAYERS', 'Data layers'],
    ['CCTV', 'CCTV'],
    ['EXIT CLEAN VIEW', 'Exit clean view'],
    ['+ CAPTURE SHOT', '+ Capture shot'],
    ['GROUND SPEED · KTS', 'Ground speed · kts'],
    ['POWER UP · {COUNT} KEYS', 'Power up · {COUNT} keys'],
    ['{count} LIVE', '{count} live'],
    ['N', 'N'],
    ['Data layers', 'Data layers'],
    ['Live AIS Vessels', 'Live AIS Vessels'],
  ])
    assert.equal(sentenceCase(text), shown);
});

test('the English page shows it only once the page asks for it', () => {
  assert.equal(t('DATA LAYERS'), 'DATA LAYERS');
  setEnglishDisplay(sentenceCase);
  try {
    assert.equal(t('DATA LAYERS'), 'Data layers');
    assert.equal(tn(2, '{count} KEY', '{count} KEYS'), '2 keys');
    assert.equal(translateKnown('PROVIDER TEXT'), 'PROVIDER TEXT');
  } finally {
    setEnglishDisplay(null);
  }
  assert.equal(t('DATA LAYERS'), 'DATA LAYERS');
});
