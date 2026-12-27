#!/usr/bin/env node
// Writes game-checks/addon/version.json: the addon version plus a sha256 for every file the
// Steam Deck installs. The Deck's sync script downloads whatever differs, checking each checksum,
// so publishing an addon fix is: change the files, run this, merge. A test fails if you forget.
//
//   node game-checks/tools/addon-manifest.mjs          rewrite version.json
//   node game-checks/tools/addon-manifest.mjs --print  print it instead

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Files the Deck keeps in step with the hub, and where each goes ("addon": AddOns folder, "sync": the sync script). */
export const DECK_FILES = [
  { path: 'addon/WarlockSixty/WarlockSixty.toc', to: 'addon' },
  { path: 'addon/WarlockSixty/Data.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Board.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Rules.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/WarlockSixty.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Hunter.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Rares.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Hunt.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Disenchant.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Shopping.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Checklist.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/RaidBuffs.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Stones.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Tools.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Worth.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Places.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Dots.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Recap.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/JB.lua', to: 'addon' },
  { path: 'addon/WarlockSixty/Bindings.xml', to: 'addon' },
  { path: 'addon/sync.sh', to: 'sync' },
  // The family's other addon. Last, so a problem with it never holds up Warlock Sixty. sync.sh puts what comes
  // after "addon/" in the AddOns folder.
  ...['MagePortals.toc', 'Parse.lua', 'Board.lua', 'Log.lua', 'MagePortals.lua', 'Tip.lua', 'Arrows.lua', 'Window.lua', 'Bindings.xml']
    .map((f) => ({ path: `../mage-portals/addon/MagePortals/${f}`, to: 'addon' })),
];

export function addonVersion() {
  const m = /^local VERSION = "([\d.]+)"/m.exec(readFileSync(join(app, 'addon/WarlockSixty/WarlockSixty.lua'), 'utf8'));
  if (!m) throw new Error('VERSION not found in WarlockSixty.lua');
  return m[1];
}

export function buildManifest() {
  return {
    addon: addonVersion(),
    files: DECK_FILES.map((f) => ({
      ...f,
      // GitHub Pages serves LF blobs from git; normalize CRLF so Windows checkouts produce the same hashes.
      sha256: createHash('sha256').update(readFileSync(join(app, f.path), 'utf8').replace(/\r\n/g, '\n')).digest('hex'),
    })),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = `${JSON.stringify(buildManifest(), null, 2)}\n`;
  if (process.argv.includes('--print')) process.stdout.write(text);
  else writeFileSync(join(app, 'addon/version.json'), text);
}
