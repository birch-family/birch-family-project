// The weight behind big moments: a freeze on impact, slow motion, camera shake, a flash, colour
// fringing. The same recipe and fade speeds as pinball's camera director (pinball/src/render/
// director.js), without its cinematics. Pure, so it can be tested.

const HITS = {
  //         freeze  slow  shake flash fringe
  hurt:     [0.05, 0, 0.45, 0.14, 0.012],
  down:     [0.12, 0, 0.7, 0.28, 0.02],
  rescue:   [0, 0, 0.12, 0.18, 0],
  trio:     [0.14, 0.35, 0.8, 0.55, 0.03],
  boom:     [0.05, 0, 0.75, 0.3, 0.02],
  bossPop:  [0.18, 1.1, 1, 0.7, 0.03],
  intro:    [0, 0, 0, 0.5, 0],
};
const COLORS = { hurt: [1, 0.25, 0.25], down: [1, 0.25, 0.25], rescue: [0.6, 1, 0.8], trio: [1, 0.95, 1], boom: [1, 0.85, 0.6], bossPop: [1, 0.95, 0.85], intro: [0.7, 0.85, 1] };

export function createFeel() {
  const f = {
    freeze: 0, slow: 0, trauma: 0, flash: 0, fringe: 0, color: [1, 1, 1], calm: false,
    hit(type) {
      const h = HITS[type];
      if (!h) return;
      f.freeze = Math.max(f.freeze, h[0]);
      f.slow = Math.max(f.slow, h[1]);
      if (h[3] >= f.flash) f.color = COLORS[type];
      f.flash = Math.max(f.flash, f.calm ? h[3] * 0.4 : h[3]);
      if (f.calm) return; // "reduce motion": no shaking or fringing
      f.trauma = Math.min(1, f.trauma + h[2]);
      f.fringe = Math.max(f.fringe, h[4]);
    },
    /** Advance real time. Returns how fast the game should run right now (0 to 1). */
    tick(dt) {
      let speed = 1;
      if (f.freeze > 0) { f.freeze -= dt; speed = 0; }
      else if (f.slow > 0) { f.slow -= dt; speed = 0.3; }
      f.trauma = Math.max(0, f.trauma - dt * 1.8);
      f.flash = Math.max(0, f.flash - dt * 2.4);
      f.fringe = Math.max(0, f.fringe - dt * 0.05);
      return speed;
    },
    clear() { f.freeze = f.slow = f.trauma = f.flash = f.fringe = 0; },
  };
  return f;
}
