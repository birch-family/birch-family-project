// Bonus tutorial: walks through the road to the table's LEVEL UP mode on the live 3D table,
// with pulsing pointers on the real targets and the matching lamps blinking, then ends on a
// blurred "classified" sneak peek of the bonus level (rendered by main.js).

import * as THREE from '../../vendor/three.module.min.js';
import { toWorld } from '../render/scene.js';
import { MISSION_TIME } from '../engine/game.js';

const mid = (s) => ({ x: (s.a[0] + s.b[0]) / 2, y: (s.a[1] + s.b[1]) / 2 });

const TEASERS = {
  wings: ['Your table won’t be alone for long…', 'More flippers. More balls. 3× everything.', 'How big does it get? Only one way to find out.'],
  broadside: ['Something surfaces beyond your table…', 'Every ramp is a cannon shot. Plunder multiplies.', 'Who’s out there? Only one way to find out.'],
  summit: ['Your table sinks. Something rises in its place…', 'Climb higher, score bigger: up to 4×.', 'What’s at the top? Only one way to find out.'],
};

/** The ordered steps for a theme, with table-space pointer targets and lamps to blink. */
export function tutorialSteps(theme, table) {
  const lamp = (id) => table.lamps.find((l) => l.id === id);
  const at = (o, label) => (o ? { x: o.x, y: o.y, label } : null);
  const targets = table.standups.map((s, i) => at(mid(s), i === 1 ? 'hit all 3' : ''));
  const opener = table.movers.length
    ? [{ x: table.movers[0].x0, y: table.movers[0].y, label: `hit it 3×` }]
    : table.drops.map((d, i) => at(mid(d), i === 1 ? 'knock all 3 down' : ''));
  const vaultHole = table.holes.find((h) => h.id === 'vault');
  const vault = [{ x: vaultHole.x, y: vaultHole.y, label: theme.vault }];
  const ramps = [at(lamp('arrow-leftramp'), 'ramp'), at(lamp('arrow-rightramp'), 'ramp')];
  const bumpers = table.bumpers.map((b, i) => ({ x: b.x, y: b.y, label: i === 0 ? 'pop bumpers' : '' }));
  const orbit = [at(lamp('arrow-orbit'), 'left orbit')];
  const missionLamps = [0, 1, 2].map((i) => at(lamp(`mission-${i}`), ''));
  const star = at(lamp('wizard'), theme.wizard);
  const openHow = table.movers.length
    ? 'Hit the ghost galleon 3 times as it sails across the vault mouth.'
    : 'Knock down all 3 drop targets guarding it.';
  const m = theme.missions;
  return [
    {
      title: 'Light a mission',
      body: 'Hit all 3 targets on the right side. The display shows <b>MISSION LIT</b>.',
      points: targets,
      lamps: ['arrow-targets'],
    },
    {
      title: `Open the ${theme.vault}`,
      body: `${openHow} The display shows <b>${theme.vault} OPEN</b>.`,
      points: opener,
      lamps: ['arrow-vault'],
    },
    {
      title: `Shoot the ${theme.vault}`,
      body: 'Get the ball into the open vault to start the mission. A lit mission always starts before a ball lock.',
      points: vault,
      lamps: ['arrow-vault'],
    },
    {
      title: `Beat the mission in ${MISSION_TIME} seconds`,
      body: 'The missions always come in this order:',
      list: m.map((x) => `<b>${x.name}</b> — ${x.desc}`),
      cycle: [
        { points: ramps, lamps: ['arrow-leftramp', 'arrow-rightramp'] },
        { points: bumpers, lamps: [] },
        { points: orbit, lamps: ['arrow-orbit'] },
      ],
    },
    {
      title: 'Do it 3 times',
      body: `Each finished mission lights a diamond, and it stays lit even if you lose the ball. Light all 3 and the star flashes: <b>${theme.wizard} LIT</b>.`,
      points: [...missionLamps, star],
      lamps: ['mission-0', 'mission-1', 'mission-2', 'wizard'],
    },
    {
      title: `Shoot the ${theme.vault} one last time`,
      body: `Open it again and shoot it to start <b>${theme.wizard}</b>. If a multiball is running, finish it first.`,
      points: [...vault, star],
      lamps: ['arrow-vault', 'wizard'],
    },
    {
      title: 'What\u2019s waiting for you',
      peek: true,
      body: '',
      teaser: TEASERS[theme.levelUp] || TEASERS.wings,
    },
  ];
}

export class BonusTutorial {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root   overlay root (positioned over the stage)
   * @param {THREE.Camera} o.camera
   * @param {() => object} o.game  current Game
   * @param {(on: boolean) => void} o.onPeek  start/stop the sneak peek render
   * @param {(play: boolean) => void} o.onClose
   */
  constructor({ root, camera, game, onPeek, onClose }) {
    this.root = root;
    this.camera = camera;
    this.getGame = game;
    this.onPeek = onPeek;
    this.onClose = onClose;
    this.active = false;
    this.v = new THREE.Vector3();
    this.pins = [];
    root.innerHTML = `
      <div class="tut-pins"></div>
      <div class="tut-peek" hidden><div class="tut-stamp">CLASSIFIED</div><p class="tut-tease"></p></div>
      <div class="tut-card" role="dialog" aria-live="polite" aria-label="Bonus tutorial">
        <p class="tut-step"></p>
        <h3 class="tut-title"></h3>
        <p class="tut-body"></p>
        <ol class="tut-list"></ol>
        <div class="tut-dots"></div>
        <div class="tut-row">
          <button type="button" class="secondary tut-skip">Skip</button>
          <button type="button" class="secondary tut-back">Back</button>
          <button type="button" class="primary tut-next">Next</button>
        </div>
      </div>`;
    this.pinLayer = root.querySelector('.tut-pins');
    this.card = root.querySelector('.tut-card');
    root.querySelector('.tut-skip').addEventListener('click', () => this.close(true));
    root.querySelector('.tut-back').addEventListener('click', () => this.go(this.i - 1));
    root.querySelector('.tut-next').addEventListener('click', () => (this.i >= this.steps.length - 1 ? this.close(true) : this.go(this.i + 1)));
    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') this.go(Math.min(this.steps.length - 1, this.i + 1));
      else if (e.key === 'ArrowLeft') this.go(Math.max(0, this.i - 1));
      else if (e.key === 'Escape') this.close(false);
      e.stopPropagation();
    });
  }

  open() {
    const g = this.getGame();
    this.steps = tutorialSteps(g.theme, g.table);
    this.active = true;
    this.root.hidden = false;
    this.root.querySelector('.tut-dots').innerHTML = this.steps.map(() => '<i></i>').join('');
    this.go(0);
    this.root.querySelector('.tut-next').focus({ preventScroll: true });
  }

  close(play) {
    if (!this.active) return;
    this.active = false;
    this.root.hidden = true;
    this.setPins([]);
    this.getGame().tutorialLamps = null;
    if (this.peeking) {
      this.peeking = false;
      this.onPeek(false);
    }
    this.onClose(play);
  }

  go(i) {
    if (i < 0 || i >= this.steps.length) return;
    this.i = i;
    this.t = 0;
    const s = this.steps[i];
    const q = (c) => this.root.querySelector(c);
    const last = i === this.steps.length - 1;
    q('.tut-step').textContent = s.peek ? `${this.getGame().theme.wizard} · sneak peek` : `Step ${i + 1} of ${this.steps.length - 1}`;
    q('.tut-title').textContent = s.title;
    q('.tut-body').innerHTML = s.body;
    q('.tut-body').hidden = !s.body;
    q('.tut-list').innerHTML = (s.list || []).map((x) => `<li>${x}</li>`).join('');
    q('.tut-list').hidden = !s.list;
    q('.tut-back').hidden = i === 0;
    q('.tut-skip').hidden = last;
    q('.tut-next').textContent = last ? 'Play!' : 'Next';
    [...q('.tut-dots').children].forEach((d, k) => d.classList.toggle('on', k === i));
    this.card.classList.toggle('peek', !!s.peek);
    q('.tut-peek').hidden = !s.peek;
    if (!!s.peek !== !!this.peeking) {
      this.peeking = !!s.peek;
      this.onPeek(this.peeking);
    }
    this.cycleIdx = -1;
    this.applyStep(s.cycle ? s.cycle[0] : s);
    if (s.cycle) this.cycleIdx = 0;
    this.teaseIdx = -1;
  }

  applyStep(part) {
    this.setPins(part.points || []);
    this.getGame().tutorialLamps = part.lamps || null;
    const list = this.root.querySelector('.tut-list');
    if (this.steps[this.i].cycle) [...list.children].forEach((li, k) => li.classList.toggle('on', k === this.cycleIdx));
  }

  setPins(points) {
    this.pinLayer.innerHTML = '';
    this.pins = points.filter(Boolean).map((p) => {
      const el = document.createElement('div');
      el.className = 'tut-pin';
      el.innerHTML = `<i></i>${p.label ? `<span>${p.label}</span>` : ''}`;
      this.pinLayer.appendChild(el);
      return { p, el };
    });
  }

  /** Per frame, after the camera has moved. */
  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const s = this.steps[this.i];
    if (s.cycle) {
      const idx = Math.floor(this.t / 2.2) % s.cycle.length;
      if (idx !== this.cycleIdx) {
        this.cycleIdx = idx;
        this.applyStep(s.cycle[idx]);
      }
    }
    if (s.peek) {
      const k = Math.min(s.teaser.length - 1, Math.floor(this.t / 2.6));
      if (k !== this.teaseIdx) {
        this.teaseIdx = k;
        const el = this.root.querySelector('.tut-tease');
        el.textContent = s.teaser[k];
        el.classList.remove('in');
        void el.offsetWidth;
        el.classList.add('in');
      }
    }
    const w = this.root.clientWidth, h = this.root.clientHeight;
    for (const { p, el } of this.pins) {
      toWorld(p.x, p.y, 12, this.v).project(this.camera);
      const x = (this.v.x + 1) * 0.5 * w;
      const y = (1 - this.v.y) * 0.5 * h;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.hidden = this.v.z > 1;
    }
  }
}
