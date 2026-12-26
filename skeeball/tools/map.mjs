#!/usr/bin/env node
// Prints what every aim and power scores, so the feel can be tuned with numbers.
// Usage: node skeeball/tools/map.mjs [aimSteps] [powerSteps]
import { createAlley, rollBall, stepAlley, PHYS } from '../src/engine/physics.js';

const A = Number(process.argv[2]) || 19, N = Number(process.argv[3]) || 41;
const totals = {};
let longest = 0;
console.log(`power | aim -${(PHYS.MAX_ANGLE * 180 / Math.PI).toFixed(0)}° … +${(PHYS.MAX_ANGLE * 180 / Math.PI).toFixed(0)}°`);
for (let i = N - 1; i >= 0; i -= 1) {
  const power = i / (N - 1);
  let row = '';
  for (let k = 0; k < A; k += 1) {
    const alley = createAlley({ rng: () => 0.7 });
    const b = rollBall(alley, { power, angle: PHYS.MAX_ANGLE * ((2 * k) / (A - 1) - 1) });
    while (b.mode === 'free') stepAlley(alley);
    longest = Math.max(longest, b.age);
    const e = alley.events.at(-1);
    const r = b.mode === 'back' ? 'back' : String(e.points);
    totals[r] = (totals[r] || 0) + 1;
    row += r.padStart(5);
  }
  console.log(`${power.toFixed(3)} |${row}`);
}
console.log(totals, `longest ball ${longest.toFixed(1)} s`);
