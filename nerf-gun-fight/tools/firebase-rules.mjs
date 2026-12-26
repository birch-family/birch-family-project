#!/usr/bin/env node
// Print the family database's complete rules: Crawl Night's (crawl/firebase-rules.json) with Foam
// Blitz's "nerf" block (nerf-gun-fight/firebase-rules.json), Open Roadster's "roadster" block
// (open-roadster/firebase-rules.json), Pinball's "pinball" block (pinball/firebase-rules.json),
// Space Trio's "spacetrio" block (space-trio/firebase-rules.json) and the game checklist's "gamechecks" block (game-checks/firebase-rules.json) added. The apps share one Firebase Realtime Database, and the console holds a single rules document, so paste this whole output into
// Firebase console -> Realtime Database -> Rules and press Publish.
//
//   node nerf-gun-fight/tools/firebase-rules.mjs            print to the terminal
//   node nerf-gun-fight/tools/firebase-rules.mjs <file>     write to a file (for the emulator)

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

export function combinedRules() {
  const crawl = read('crawl/firebase-rules.json');
  const nerf = read('nerf-gun-fight/firebase-rules.json');
  const roadster = read('open-roadster/firebase-rules.json');
  const pinball = read('pinball/firebase-rules.json');
  const gamechecks = read('game-checks/firebase-rules.json');
  const spacetrio = read('space-trio/firebase-rules.json');
  for (const key of ['nerf', 'roadster', 'pinball', 'gamechecks', 'spacetrio']) {
    if (crawl.rules[key]) throw new Error(`crawl/firebase-rules.json already has a "${key}" block`);
  }
  return { rules: { ...crawl.rules, nerf: nerf.rules.nerf, roadster: roadster.rules.roadster, pinball: pinball.rules.pinball, gamechecks: gamechecks.rules.gamechecks, spacetrio: spacetrio.rules.spacetrio } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = `${JSON.stringify(combinedRules(), null, 2)}\n`;
  if (process.argv[2]) writeFileSync(process.argv[2], text);
  else process.stdout.write(text);
}
