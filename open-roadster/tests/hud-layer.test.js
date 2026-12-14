import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The menus (.overlay) cover the whole screen. If the HUD sits under them, "‹ Hub" and the other
// HUD buttons can't be tapped or clicked on the title or pause screens (Steam Deck touchscreen,
// phones, mouse), even though the controller reaches them.
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const rule = (sel) => {
  const m = css.match(new RegExp(`(?:^|\\n)${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `no ${sel} rule`);
  return m[1];
};
const z = (body) => Number((body.match(/z-index:\s*(\d+)/) || [])[1]);

test('the HUD is layered above the menus, so its buttons take taps there', () => {
  assert.ok(z(rule('.hud')) > z(rule('.overlay')), `.hud z-index ${z(rule('.hud'))} must be above .overlay ${z(rule('.overlay'))}`);
});

test('menus leave room for the HUD row so it never covers a panel', () => {
  const pad = (rule('.overlay').match(/padding:\s*([^;]+);/) || [])[1] || '';
  const extra = Number((pad.match(/^calc\([^;]*?\+\s*(\d+)px\)/) || [])[1] || 0);
  assert.ok(extra >= 48, `overlay top padding should add the HUD height (got "${pad}")`);
});
