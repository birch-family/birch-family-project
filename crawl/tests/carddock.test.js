// On the big map a card sits at the top, or docks at the bottom, whichever covers fewer of the
// party. It used to dock only when the party's average row was in the top half, so a party strung
// out up the middle of the map (a chase's last leg) had a crawler under the card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardDock } from '../src/tvstage.js';

const board = (cells) => ({ grid: { cols: 30, rows: 19 }, tokens: cells.map(([col, row], i) => ({ id: `c:${i}`, kind: 'crawler', col, row })) });

test('a party along the bottom keeps the card at the top', () => {
  assert.equal(cardDock(board([[2, 16], [3, 16], [4, 15]])), 'top');
});

test('a party at the top sends the card to the bottom', () => {
  assert.equal(cardDock(board([[20, 2], [21, 3], [22, 3]])), 'low');
});

test('a party strung out up the middle: the card goes where it covers fewer of them', () => {
  // two crawlers up top under the card's span, three low on the map's edge columns (clear either way)
  // and one in the lower half: the average row is in the bottom half, but the top covers two
  assert.equal(cardDock(board([[18, 6], [17, 7], [2, 14], [1, 15], [28, 13], [21, 12]])), 'low');
});

test('the side edges are clear either way; no party, no move', () => {
  assert.equal(cardDock(board([[0, 2], [29, 3]])), 'low', 'a tie: most of the party is up top');
  assert.equal(cardDock(board([])), 'top');
  assert.equal(cardDock(null), 'top');
});
