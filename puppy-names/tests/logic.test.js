import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LISTS,
  MIN_NAMES,
  MAX_NAMES,
  createEmptyState,
  getAllMembers,
  addGuest,
  removeGuest,
  setReadyOverride,
  cleanName,
  normalizeKey,
  addName,
  removeName,
  toggleFavorite,
  createObscuredHint,
  getListProgress,
  analyzeOverlaps,
  buildShareText,
  createDemoState,
  encodeStoragePayload,
  decodeStoragePayload,
} from '../src/logic.js';

describe('puppy-names list management', () => {
  it('defines the four family lists in order: Dad, Mom, Boy, Girl', () => {
    assert.deepEqual(
      LISTS.map((m) => m.label),
      ['Dad', 'Mom', 'Boy', 'Girl'],
    );
  });

  it('adds cleaned names, blocks case/punctuation duplicates, and caps at 10', () => {
    let s = createEmptyState();
    let r = addName(s, 'dad', '  Honey-Bee  ');
    assert.equal(r.ok, true);
    assert.equal(r.added, 'Honey-Bee');
    s = r.state;

    // Duplicate with different casing/spacing is rejected
    const dup = addName(s, 'dad', 'honey bee');
    assert.equal(dup.ok, false);
    assert.match(dup.error, /already/i);

    // Same name on another person's list IS allowed
    const momDup = addName(s, 'mom', 'Honey Bee');
    assert.equal(momDup.ok, true);

    // Fill dad up to 10 (green ready threshold), and confirm 11+ names are allowed!
    const extras = ['Sunny', 'Maple', 'Daisy', 'Willow', 'Clover', 'Sadie', 'Piper', 'Scout', 'Poppy'];
    for (const n of extras) {
      r = addName(s, 'dad', n);
      assert.equal(r.ok, true);
      s = r.state;
    }
    assert.equal(s.lists.dad.length, MIN_NAMES);
    assert.equal(getListProgress(s).perList.dad.complete, true);

    // 11th name IS allowed (10+ names supported!)
    const eleventh = addName(s, 'dad', 'Luna');
    assert.equal(eleventh.ok, true);
    s = eleventh.state;
    assert.equal(s.lists.dad.length, 11);

    // Removing works cleanly
    s = removeName(s, 'dad', 0);
    assert.equal(s.lists.dad.length, 10);
    assert.ok(MAX_NAMES >= 20);
  });

  it('rejects empty or punctuation-only names', () => {
    const s = createEmptyState();
    assert.equal(addName(s, 'girl', '   ').ok, false);
    assert.equal(addName(s, 'girl', '!!!').ok, false);
    assert.equal(addName(s, 'girl', 'A'.repeat(40)).ok, false);
  });
});

describe('non-reversible obscured blurred hints', () => {
  it('depends ONLY on word lengths and slot index (zero letter leakage)', () => {
    // Two completely different 5-letter names at the same slot MUST yield identical masked output
    const a = createObscuredHint('Daisy', 2);
    const b = createObscuredHint('Bella', 2);
    const c = createObscuredHint('Sunny', 2);
    assert.equal(a.text, b.text);
    assert.equal(b.text, c.text);
    assert.equal(a.widthCh, b.widthCh);
    assert.equal(a.text.length, 5);
  });

  it('hints at relative length and multi-word structure without exposing real text', () => {
    const shortHint = createObscuredHint('Mae', 0);
    const longHint = createObscuredHint('Clementine', 0);
    const twoWord = createObscuredHint('Honey Bee', 1);

    assert.ok(longHint.widthCh > shortHint.widthCh);
    assert.equal(shortHint.text.length, 3);
    assert.equal(longHint.text.length, 10);
    assert.deepEqual(twoWord.wordLengths, [5, 3]);
    assert.equal(twoWord.text.split(' ').length, 2);
    assert.equal(twoWord.text.toLowerCase().includes('honey'), false);
    assert.equal(twoWord.text.toLowerCase().includes('bee'), false);
  });

  it('uses only uniform x-height glyphs (no ascenders/descenders)', () => {
    const forbidden = /[bdfhkltgjpqy]/i;
    for (let i = 0; i < 10; i += 1) {
      const hint = createObscuredHint('Buttercup Goldie', i);
      assert.equal(forbidden.test(hint.text), false);
    }
  });
});

describe('overlap and sound-alike analysis', () => {
  it('ranks 4-way, 3-way, and 2-way matches and normalizes casing/punctuation', () => {
    const lists = {
      dad: ['Sunny', 'Honey-Bee', 'Maple'],
      mom: ['sunny', 'Honey Bee', 'Rosie'],
      boy: ['SUNNY', 'Maple', 'Bella'],
      girl: ['Sunny', 'Rose', 'Belle'],
    };
    const res = analyzeOverlaps(lists);
    assert.equal(res.unanimousCount, 1);
    assert.deepEqual(
      res.exact.map((e) => [e.display.toLowerCase(), e.count]),
      [
        ['sunny', 4],
        ['honey-bee', 2],
        ['maple', 2],
      ],
    );
    const closePairs = res.closeMatches.map((p) => [p.a.key, p.b.key].sort().join(':'));
    assert.ok(closePairs.includes('rose:rosie'));
    assert.ok(closePairs.includes('bella:belle'));
  });

  it('tracks progress and demo state cleanly', () => {
    const demo = createDemoState();
    const prog = getListProgress(demo);
    assert.equal(prog.allComplete, true);
    assert.equal(prog.totalEntered, 40);
    const analysis = analyzeOverlaps(demo.lists);
    assert.ok(analysis.exact.length >= 4);
    assert.equal(analysis.exact[0].count, 4);
  });
});

describe('favorites, share text, and obfuscated storage round-trip', () => {
  it('round-trips state without storing plaintext names in the raw payload', () => {
    let demo = createDemoState();
    demo = toggleFavorite(demo, 'Sunny');
    assert.deepEqual(demo.favorites, ['sunny']);

    const encoded = encodeStoragePayload(demo);
    assert.equal(encoded.includes('Sunny'), false);
    assert.equal(encoded.includes('Clementine'), false);

    const decoded = decodeStoragePayload(encoded);
    assert.deepEqual(decoded, demo);

    const share = buildShareText(demo);
    assert.match(share, /Sunny \(4\/4: Dad, Mom, Boy, Girl\)/);
    assert.match(share, /Family Shortlist: Sunny/);
  });

  it('normalizes tricky whitespace and diacritics cleanly', () => {
    assert.equal(cleanName('  Chloé   Mae  '), 'Chloé Mae');
    assert.equal(normalizeKey('  Chloé   Mae! '), 'chloe mae');
  });
});

describe('special guests and per-list Ready Early override', () => {
  it('adds and removes special guests, persists them, and scales overlap counts to 5 lists', () => {
    let s = createDemoState();
    assert.equal(addGuest(s, 'Dad').ok, false);
    const added = addGuest(s, 'Grandma');
    assert.equal(added.ok, true);
    s = added.state;
    assert.equal(getAllMembers(s).length, 5);
    assert.equal(getListProgress(s).allComplete, false);

    // Add 2 names for Grandma, including Sunny so it's unanimous across all 5 lists
    s = addName(s, added.guest.id, 'Sunny').state;
    s = addName(s, added.guest.id, 'Biscuit').state;

    // Grandma calls her list ready early with 2 names -> all 5 lights turn green!
    const ov = setReadyOverride(s, added.guest.id, true);
    assert.equal(ov.ok, true);
    s = ov.state;
    const prog = getListProgress(s);
    assert.equal(prog.perList[added.guest.id].complete, true);
    assert.equal(prog.perList[added.guest.id].overridden, true);
    assert.equal(prog.allComplete, true);

    // Overlap analysis recognizes 5 total lists and Sunny unanimous 5/5
    const analysis = analyzeOverlaps(s);
    assert.equal(analysis.totalLists, 5);
    assert.equal(analysis.unanimousCount, 1);
    assert.equal(analysis.exact[0].count, 5);

    // Storage round-trip preserves guest & ready override
    const roundTrip = decodeStoragePayload(encodeStoragePayload(s));
    assert.equal(getAllMembers(roundTrip).length, 5);
    assert.equal(roundTrip.readyOverrides[added.guest.id], true);

    // Cannot remove core list, CAN remove guest
    assert.equal(getAllMembers(removeGuest(s, 'dad')).length, 5);
    s = removeGuest(s, added.guest.id);
    assert.equal(getAllMembers(s).length, 4);
  });

  it('requires at least 1 name to mark ready early and clears override if emptied', () => {
    let s = createEmptyState();
    assert.equal(setReadyOverride(s, 'dad', true).ok, false);
    s = addName(s, 'dad', 'Maple').state;
    const ov = setReadyOverride(s, 'dad', true);
    assert.equal(ov.ok, true);
    s = ov.state;
    assert.equal(getListProgress(s).perList.dad.complete, true);

    // Deleting the last name clears the ready override automatically
    s = removeName(s, 'dad', 0);
    assert.equal(getListProgress(s).perList.dad.complete, false);
    assert.equal(Boolean(s.readyOverrides.dad), false);
  });
});
