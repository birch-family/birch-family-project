import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPronunciations, pronunciationStyleHint, mergedPronunciations } from '../src/pronounce.js';

test('applyPronunciations rewrites Prepotente cleanly including possessives and case variants', () => {
  assert.equal(
    applyPronunciations('Welcome, Prepotente! Prepotente’s goat scream shakes the hall.'),
    'Welcome, Prep-oh-ten-tay! Prep-oh-ten-tay’s goat scream shakes the hall.',
  );
  assert.equal(
    applyPronunciations("prepotente's hooves tap the bookcase."),
    "Prep-oh-ten-tay's hooves tap the bookcase.",
  );
  assert.equal(
    applyPronunciations('Carl and Donut walk down the hall.'),
    'Carl and Donut walk down the hall.',
  );
});

test('per-pack pronunciation overrides merge cleanly and match whole words only', () => {
  const map = mergedPronunciations({ Shaellian: 'Shay-lee-an', Prepotente: 'Preh-poh-TEN-tay' });
  assert.equal(map.Prepotente, 'Preh-poh-TEN-tay');
  assert.equal(map.Shaellian, 'Shay-lee-an');
  assert.equal(
    applyPronunciations('Shaellian greets Prepotente.', { Shaellian: 'Shay-lee-an' }),
    'Shay-lee-an greets Prep-oh-ten-tay.',
  );
});

test('pronunciationStyleHint triggers only when a lexicon name appears in the line', () => {
  assert.match(pronunciationStyleHint('Prepotente searches the bookcase.'), /PREH-poh-TEN-tay/);
  assert.equal(pronunciationStyleHint('Carl searches the bookcase.'), '');
});
