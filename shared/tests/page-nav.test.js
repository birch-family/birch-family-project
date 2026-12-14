import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_NAV_DELAY_MS,
  _resetForTests,
  disposeWebGLRenderer,
  installSafeLinkNavigation,
  isPageNavLink,
  navigateSafely,
  registerPageCleanup,
  runPageCleanup,
  stopAllRumble,
} from '../page-nav.js';

function makeLink(href, { download = false, target = '', resolvedHref = null } = {}) {
  const link = {
    tagName: 'A',
    href: resolvedHref ?? href,
    getAttribute: (k) => {
      if (k === 'href') return href;
      if (k === 'target') return target;
      return null;
    },
    hasAttribute: (k) => k === 'download' && download,
    closest: (sel) => (sel === 'a[href]' ? link : null),
  };
  return link;
}

test('isPageNavLink distinguishes page transitions from hashes, downloads, and new tabs', () => {
  assert.equal(isPageNavLink(makeLink('../')), true);
  assert.equal(isPageNavLink(makeLink('pinball/')), true);
  assert.equal(isPageNavLink(makeLink('../index.html', { target: '_self' })), true);
  assert.equal(isPageNavLink(makeLink('#daily')), false);
  assert.equal(isPageNavLink(makeLink('javascript:void(0)')), false);
  assert.equal(isPageNavLink(makeLink('art/steam-tall.jpg', { download: true })), false);
  assert.equal(isPageNavLink(makeLink('https://example.com', { target: '_blank' })), false);
  assert.equal(
    isPageNavLink(
      makeLink('https://example.com/app/#sec', { resolvedHref: 'https://example.com/app/#sec' }),
      'https://example.com/app/',
    ),
    false,
  );
  assert.equal(
    isPageNavLink(
      makeLink('?demo', { resolvedHref: 'https://example.com/app/?demo' }),
      'https://example.com/app/',
    ),
    true,
  );
});

test('navigateSafely runs all cleanups once, settles for delayMs, then navigates', () => {
  _resetForTests();
  const events = [];
  registerPageCleanup(() => events.push('cleanup-1'));
  registerPageCleanup(() => { throw new Error('ignore me'); });
  registerPageCleanup(() => events.push('cleanup-2'));

  const scheduled = [];
  const loc = {
    assigned: null,
    replaced: null,
    assign: (u) => { events.push(`assign:${u}`); loc.assigned = u; },
    replace: (u) => { events.push(`replace:${u}`); loc.replaced = u; },
  };

  const started = navigateSafely('../', {
    loc,
    delayMs: DEFAULT_NAV_DELAY_MS,
    schedule: (fn, ms) => scheduled.push({ fn, ms }),
  });
  assert.equal(started, true);
  assert.deepEqual(events, ['cleanup-1', 'cleanup-2']);
  assert.equal(loc.assigned, null, 'must settle before calling location.assign');
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, DEFAULT_NAV_DELAY_MS);

  // Double click / duplicate trigger while navigating is ignored
  assert.equal(navigateSafely('../other', { loc, schedule: (fn, ms) => scheduled.push({ fn, ms }) }), false);
  assert.equal(scheduled.length, 1);

  scheduled[0].fn();
  assert.equal(loc.assigned, '../');
  _resetForTests();
});

test('installSafeLinkNavigation intercepts same-tab links in capture phase and resets on pageshow', () => {
  _resetForTests();
  const docListeners = [];
  const winListeners = new Map();
  const loc = {
    href: 'https://example.com/pinball/',
    assigned: [],
    assign(u) { this.assigned.push(u); },
  };
  const doc = { addEventListener: (t, fn, cap) => docListeners.push({ t, fn, cap }) };
  const win = {
    location: loc,
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
  };

  let tornDown = 0;
  registerPageCleanup(() => { tornDown += 1; });
  installSafeLinkNavigation({ doc, win, delayMs: 0 });

  assert.equal(docListeners.length, 1);
  assert.equal(docListeners[0].t, 'click');
  assert.equal(docListeners[0].cap, true, 'must capture clicks before app handlers or default navigation');

  // Hash link is left alone
  let prevented = false;
  docListeners[0].fn({
    defaultPrevented: false,
    button: 0,
    target: makeLink('#section'),
    preventDefault: () => { prevented = true; },
  });
  assert.equal(prevented, false);
  assert.equal(tornDown, 0);

  // Real page link is prevented, cleaned up, and navigated safely
  const hubLink = makeLink('../', { resolvedHref: 'https://example.com/' });
  docListeners[0].fn({
    defaultPrevented: false,
    button: 0,
    target: hubLink,
    preventDefault: () => { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.equal(tornDown, 1);
  assert.deepEqual(loc.assigned, ['https://example.com/']);

  // bfcache pageshow resets guard so a subsequent navigation works again
  for (const fn of winListeners.get('pageshow') || []) fn({ persisted: true });
  prevented = false;
  docListeners[0].fn({
    defaultPrevented: false,
    button: 0,
    target: hubLink,
    preventDefault: () => { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.equal(tornDown, 2);
  _resetForTests();
});

test('disposeWebGLRenderer disposes renderer and loses WebGL context safely', () => {
  let disposed = 0;
  let lost = 0;
  const renderer = {
    dispose: () => { disposed += 1; },
    getContext: () => ({
      getExtension: (name) => (name === 'WEBGL_lose_context' ? { loseContext: () => { lost += 1; } } : null),
    }),
  };
  disposeWebGLRenderer(renderer);
  assert.equal(disposed, 1);
  assert.equal(lost, 1);
  // Safe on null or throwing contexts
  disposeWebGLRenderer(null);
  disposeWebGLRenderer({ dispose: () => { throw new Error('boom'); } });
});

test('stopAllRumble resets active gamepad vibration actuators without throwing', () => {
  let resets = 0;
  let zeroEffects = 0;
  const nav = {
    getGamepads: () => [
      { vibrationActuator: { reset: () => { resets += 1; return Promise.resolve(); } } },
      { vibrationActuator: { playEffect: (_, opt) => { if (opt.duration === 0) zeroEffects += 1; return Promise.resolve(); } } },
      null,
    ],
  };
  stopAllRumble(nav);
  assert.equal(resets, 1);
  assert.equal(zeroEffects, 1);
  runPageCleanup(); // safe idempotent call
  _resetForTests();
});
