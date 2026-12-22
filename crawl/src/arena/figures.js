// The cast, sculpted from simple shapes and posed by hand. Every figure faces +z with its feet at y 0.
import * as THREE from '../../vendor/three.module.min.js';
import { Sculpt, clay, ball, block, pill, tube, cone, ringG, turned, SKIN, CLOTH, METAL, RUST, GLOW } from './clay.js';

const LEATHER = { rough: 0.7, grain: 0.7 };
const FUR = { rough: 1, grain: 0.95 };

function rig(rimColor, build) {
  const mat = clay({ rim: rimColor });
  const root = new THREE.Group(); const lean = new THREE.Group(); root.add(lean);
  const j = {};
  const joint = (name, at, parent = lean) => { const g = new THREE.Group(); g.position.set(...at); parent.add(g); j[name] = g; return g; };
  const skin = (g, fn) => { const s = new Sculpt(); fn(s); g.add(s.mesh(mat)); };
  const extra = build(joint, skin, j) || {};
  root.userData = { j, lean, u: mat.userData.u, phase: Math.random() * 6, base: Object.fromEntries(Object.entries(j).map(([k, g]) => [k, g.position.clone()])), ...extra };
  return root;
}

function goblin({ skin: S1, dark, cloth, bomber }) {
  return rig(0x5fd6a0, (joint, sk) => {
    const body = joint('body', [0, 0.42, 0]);
    sk(body, (s) => {
      s.add(ball(), S1, SKIN, [0, 0.13, 0.02], [0.2, 0, 0], [0.21, 0.24, 0.18]) // belly
        .add(ball(), S1, SKIN, [0, 0.29, -0.03], [0.4, 0, 0], [0.19, 0.15, 0.15]) // hunched shoulders
        .add(turned([[0.0, 0.0], [0.2, 0.0], [0.225, 0.05], [0.215, 0.1], [0.0, 0.1]]), '#4a3020', LEATHER, [0, -0.02, 0.01], [0, 0, 0], [1, 1, 0.88])
        .add(block(0.1, 0.09, 0.03, 0.012), '#c9a24a', METAL, [0, 0.03, 0.2])
        .add(block(0.2, 0.2, 0.025, 0.01), cloth, CLOTH, [0, -0.1, 0.16], [-0.15, 0, 0.04])
        .add(block(0.22, 0.18, 0.025, 0.01), cloth, CLOTH, [0, -0.09, -0.15], [0.15, 0, -0.03]);
      if (bomber) {
        s.add(ringG(0.23, 0.018, Math.PI * 2), '#5b3a22', LEATHER, [0, 0.18, 0], [1.2, 0.75, 0], [1, 1, 1])
          .add(ball(), '#6b4326', LEATHER, [0.23, -0.02, 0.02], [0, 0, 0.2], [0.09, 0.12, 0.12])
          .add(ball(), '#23262b', METAL, [0.24, 0.09, 0.03], [0, 0, 0], 0.06);
      } else {
        s.add(turned([[0, 0.1], [0.07, 0.09], [0.13, 0.04], [0.15, -0.02], [0.13, -0.02]]), '#7f8790', RUST, [0.2, 0.33, -0.02], [0, 0, -0.55])
          .add(cone(0.028, 0.11), '#c8ccd0', METAL, [0.27, 0.43, -0.02], [0, 0, -0.55])
          .add(block(0.05, 0.52, 0.03, 0.012), '#5b3a22', LEATHER, [0, 0.17, 0.155], [-0.25, 0, 0.75]);
      }
    });
    const head = joint('head', [0, 0.4, 0.07], body);
    sk(head, (s) => {
      s.add(ball(1, 22), S1, SKIN, [0, 0.13, 0], [0, 0, 0], [0.215, 0.18, 0.19]) // skull
        .add(ball(), S1, SKIN, [0, 0.03, 0.06], [0, 0, 0], [0.17, 0.09, 0.15]) // jaw
        .add(ball(), S1, SKIN, [0, 0.18, 0.13], [0.3, 0, 0], [0.17, 0.045, 0.07]) // brow
        .add(cone(0.05, 0.19), dark, SKIN, [0, 0.085, 0.24], [1.9, 0, 0]) // nose
        .add(ball(), '#1a0e0c', SKIN, [0, 0.025, 0.185], [0.1, 0, 0], [0.1, 0.022, 0.03]) // mouth
        .pair(cone(0.02, 0.07), '#efe6c8', SKIN, [0.055, 0.045, 0.205], [0, 0, 0.12]) // tusks
        .pair(ball(), '#0f0b08', SKIN, [0.082, 0.128, 0.155], [0, 0, 0], [0.05, 0.042, 0.03])
        .pair(cone(0.085, 0.36), S1, SKIN, [0.31, 0.19, -0.03], [-0.25, 0.25, -1.28], [1, 1, 0.34]) // ears
        .pair(cone(0.05, 0.25), '#c9705e', SKIN, [0.3, 0.185, -0.008], [-0.25, 0.25, -1.28], [1, 1, 0.3]);
      if (bomber) {
        s.pair(tube(0.068, 0.06, 0.06), '#b98a3a', METAL, [0.082, 0.132, 0.175], [1.45, 0, 0])
          .pair(tube(0.048, 0.048, 0.02), '#ffb648', GLOW(1.8), [0.082, 0.13, 0.208], [1.45, 0, 0])
          .add(ringG(0.2, 0.018), '#3a261a', LEATHER, [0, 0.14, 0], [1.45, 0, 0], [1, 0.95, 1])
          .add(ball(), '#6a3c2a', LEATHER, [0, 0.2, -0.03], [0, 0, 0], [0.205, 0.15, 0.175]);
      } else {
        s.pair(ball(), '#ffd23c', GLOW(2.2), [0.082, 0.128, 0.172], [0, 0, 0], [0.032, 0.026, 0.02]).pair(ball(0.009, 8), '#200c00', SKIN, [0.08, 0.128, 0.19]);
        s.add(block(0.24, 0.05, 0.03, 0.012), '#8e2f22', CLOTH, [0, 0.235, 0.12], [-0.45, 0, 0]).add(ringG(0.2, 0.03), '#8e2f22', CLOTH, [0, 0.215, -0.01], [1.45, 0, 0], [1, 0.93, 1])
          .add(block(0.07, 0.16, 0.02, 0.008), '#8e2f22', CLOTH, [0.05, 0.13, -0.22], [0.3, 0, 0.3]);
      }
    });
    const arm = (side) => (s) => {
      s.add(pill(0.052, 0.14), S1, SKIN, [side * 0.02, -0.1, 0], [0, 0, side * 0.12]).add(pill(0.047, 0.13), S1, SKIN, [side * 0.04, -0.27, 0.05], [-0.55, 0, 0])
        .add(tube(0.058, 0.062, 0.07), '#4a3020', LEATHER, [side * 0.04, -0.3, 0.07], [-0.55, 0, 0]).add(ball(), dark, SKIN, [side * 0.04, -0.37, 0.12], [0, 0, 0], [0.06, 0.065, 0.06]);
    };
    const r = joint('armR', [-0.2, 0.31, -0.01], body); sk(r, arm(-1));
    const l = joint('armL', [0.2, 0.31, -0.01], body); sk(l, arm(1));
    const hold = joint('hold', [-0.04, -0.37, 0.13], r);
    if (bomber) sk(hold, (s) => s.add(ball(1, 20), '#22262c', { rough: 0.35, metal: 0.8, grain: 0.3 }, [0, 0.06, 0.06], [0, 0, 0], 0.105).add(tube(0.03, 0.035, 0.05), '#5b6068', METAL, [0, 0.17, 0.06]).add(pill(0.008, 0.06, 6), '#c9b083', CLOTH, [0.01, 0.22, 0.06], [0, 0, 0.4]));
    else sk(hold, (s) => s.add(tube(0.02, 0.024, 0.24), '#5b3a22', LEATHER, [0, 0, 0.08], [1.57, 0, 0]).add(block(0.024, 0.2, 0.3, 0.01), '#a9b2ba', RUST, [0, 0.055, 0.33]).add(block(0.012, 0.04, 0.3, 0.005), '#eef3f6', METAL, [0, -0.055, 0.33]).add(tube(0.02, 0.02, 0.03), '#14100e', METAL, [0, 0.11, 0.42], [0, 0, 1.57]));
    for (const [n, x] of [['legR', -0.1], ['legL', 0.1]]) {
      const g = joint(n, [x, 0.42, 0]);
      sk(g, (s) => s.add(pill(0.066, 0.12), S1, SKIN, [0, -0.12, 0.01], [0.15, 0, 0]).add(pill(0.05, 0.1), S1, SKIN, [0, -0.27, 0]).add(ball(), dark, SKIN, [0, -0.385, 0.05], [0, 0, 0], [0.068, 0.04, 0.12]).add(tube(0.056, 0.062, 0.1), '#6b5a48', CLOTH, [0, -0.3, 0]));
    }
    return { fuse: bomber ? hold : null, height: 1.15 };
  });
}

function foreman() {
  const F = '#5d544a'; const F2 = '#8b7d69'; const face = '#c23a34';
  const fig = rig(0xff8a3c, (joint, sk) => {
    const body = joint('body', [0, 0.52, -0.05]);
    sk(body, (s) => {
      s.add(ball(), F, FUR, [0, 0.1, -0.08], [0, 0, 0], [0.27, 0.28, 0.26]).add(ball(1, 22), F, FUR, [0, 0.4, 0.04], [0.5, 0, 0], [0.42, 0.34, 0.3]);
      for (let i = 0; i < 46; i += 1) { const a = i * 2.4; const h = (i % 5) / 5; s.add(cone(0.07, 0.24, 7), i % 3 ? F2 : '#b3a286', FUR, [Math.cos(a) * (0.36 - h * 0.12), 0.42 + h * 0.24, Math.sin(a) * (0.27 - h * 0.08) - 0.02], [Math.sin(a) * 1.9, 0, -Math.cos(a) * 1.9]); }
      s.add(turned([[0.31, 0], [0.37, 0.12], [0.39, 0.26], [0.36, 0.38], [0.34, 0.38], [0.36, 0.26], [0.34, 0.12], [0.29, 0]]), '#ff6a13', { rough: 0.85, grain: 0.35, glow: 0.12 }, [0, 0.04, 0.0], [0.2, 0, 0], [1, 1, 0.8]);
      for (const y of [0.13, 0.27]) s.add(ringG(y < 0.2 ? 0.37 : 0.4, 0.022), '#f4f7d2', { rough: 0.3, glow: 0.35 }, [0, 0.04 + y, -0.02 + y * 0.18], [1.77, 0, 0], [1, 0.8, 1.6]);
    });
    const head = joint('head', [0, 0.62, 0.3], body);
    sk(head, (s) => {
      s.add(ball(1, 20), F2, FUR, [0, 0.05, -0.02], [0, 0, 0], [0.21, 0.2, 0.2]).add(ball(), face, SKIN, [0, -0.04, 0.2], [0.25, 0, 0], [0.105, 0.085, 0.19])
        .pair(ball(), '#3f73c9', SKIN, [0.075, -0.015, 0.2], [0.25, 0.1, 0], [0.045, 0.055, 0.15]).add(ball(), '#2a1412', SKIN, [0, -0.02, 0.385], [0, 0, 0], [0.06, 0.04, 0.03])
        .add(ball(), '#160908', SKIN, [0, -0.115, 0.25], [0.2, 0, 0], [0.09, 0.03, 0.13]).pair(cone(0.024, 0.13), '#f3ead0', SKIN, [0.06, -0.1, 0.33], [Math.PI, 0, 0.1])
        .add(ball(), F, FUR, [0, 0.085, 0.15], [0, 0, 0], [0.16, 0.04, 0.07]).pair(ball(), '#ff5a1c', GLOW(3), [0.07, 0.045, 0.168], [0, 0, 0], [0.03, 0.024, 0.02]).pair(ball(), '#c98d7c', SKIN, [0.22, 0.04, -0.02], [0, 0, 0], [0.03, 0.07, 0.05])
        .add(turned([[0, 0.17], [0.1, 0.16], [0.18, 0.1], [0.215, 0], [0.28, -0.01], [0.28, -0.03], [0.2, -0.03]]), '#ffc51f', { rough: 0.35, grain: 0.35 }, [0, 0.15, -0.01], [-0.12, 0, 0]).add(block(0.05, 0.03, 0.34, 0.012), '#e0a80c', { rough: 0.35, grain: 0.3 }, [0, 0.32, -0.02], [-0.12, 0, 0]);
    });
    const arm = (d) => (s) => s.add(pill(0.12, 0.26, 14), F, FUR, [d * 0.05, -0.2, 0.02], [0, 0, d * 0.12]).add(pill(0.105, 0.26, 14), F2, FUR, [d * 0.08, -0.52, 0.09], [-0.3, 0, 0]).add(ball(), '#3a2a26', SKIN, [d * 0.08, -0.76, 0.17], [0, 0, 0], [0.12, 0.11, 0.13])
      .add(tube(0.12, 0.125, 0.09), '#2b2f36', RUST, [d * 0.08, -0.63, 0.12], [-0.3, 0, 0]);
    sk(joint('armR', [-0.38, 0.5, 0.06], body), arm(-1)); sk(joint('armL', [0.38, 0.5, 0.06], body), arm(1));
    for (const [n, x] of [['legR', -0.16], ['legL', 0.16]]) sk(joint(n, [x, 0.5, -0.1]), (s) => s.add(pill(0.11, 0.16), F, FUR, [0, -0.14, 0.02], [0.3, 0, 0]).add(pill(0.08, 0.14), F, FUR, [0, -0.33, 0.02], [-0.2, 0, 0]).add(ball(), '#3a2a26', SKIN, [0, -0.45, 0.08], [0, 0, 0], [0.1, 0.055, 0.17]));
    return { height: 1.75, heavy: true };
  });
  return fig;
}

function hero() {
  return rig(0xffc27a, (joint, sk) => {
    const J = '#e2572b'; const J2 = '#f0ede2';
    const body = joint('body', [0, 0.56, 0]);
    sk(body, (s) => s.add(turned([[0, 0], [0.165, 0], [0.18, 0.08], [0.2, 0.24], [0.185, 0.36], [0.09, 0.42], [0, 0.42]]), J, CLOTH, [0, 0, 0], [0, 0, 0], [1, 1, 0.76])
      .add(tube(0.172, 0.168, 0.05), '#2b3140', CLOTH, [0, 0.01, 0], [0, 0, 0], [1, 1, 0.78]).add(ringG(0.105, 0.05), J, CLOTH, [0, 0.41, -0.02], [1.35, 0, 0], [1.1, 0.95, 1]) // hood
      .add(block(0.02, 0.34, 0.012, 0.004), '#f3d36a', METAL, [0, 0.2, 0.148], [-0.07, 0, 0]).add(ringG(0.19, 0.022), J2, { rough: 0.4, glow: 0.25 }, [0, 0.2, 0], [1.57, 0, 0], [1, 0.76, 1])
      .add(block(0.28, 0.32, 0.15, 0.05), '#2f4858', LEATHER, [0, 0.21, -0.2]).add(block(0.2, 0.13, 0.06, 0.025), '#3d6076', LEATHER, [0, 0.15, -0.29]).add(tube(0.055, 0.055, 0.34), '#c9b083', CLOTH, [0, 0.42, -0.2], [0, 0, 1.57])
      .pair(block(0.035, 0.32, 0.02, 0.008), '#24363f', LEATHER, [0.11, 0.22, 0.135], [-0.1, 0, 0.08]));
    const head = joint('head', [0, 0.46, 0.01], body);
    sk(head, (s) => s.add(tube(0.05, 0.055, 0.08), '#d9a07a', SKIN, [0, 0, 0]).add(ball(1, 22), '#d9a07a', SKIN, [0, 0.14, 0], [0, 0, 0], [0.132, 0.15, 0.138]).add(ball(), '#d9a07a', SKIN, [0, 0.12, 0.135], [0, 0, 0], [0.02, 0.028, 0.026])
      .add(ball(1, 20), '#3b2417', { rough: 0.8, grain: 0.9 }, [0, 0.185, -0.025], [0, 0, 0], [0.15, 0.13, 0.15]).add(ball(), '#3b2417', { rough: 0.8, grain: 0.9 }, [0.05, 0.255, 0.07], [0.3, 0, -0.5], [0.09, 0.035, 0.06])
      .pair(ball(0.017, 10), '#1c130e', { rough: 0.2 }, [0.05, 0.145, 0.124]).pair(block(0.045, 0.012, 0.012, 0.004), '#2c1a10', CLOTH, [0.05, 0.18, 0.13], [0, 0, 0.1]).add(ball(), '#7a3d32', SKIN, [0.004, 0.066, 0.122], [0, 0, 0.1], [0.032, 0.008, 0.012]).pair(ball(), '#d9a07a', SKIN, [0.132, 0.13, 0], [0, 0, 0], [0.018, 0.034, 0.026])
      .add(ringG(0.145, 0.014), '#22262c', CLOTH, [0, 0.215, -0.005], [1.4, 0, 0], [1, 1, 1]).add(tube(0.04, 0.046, 0.05), '#30353c', METAL, [0, 0.225, 0.155], [1.45, 0, 0]).add(tube(0.032, 0.032, 0.02), '#fff3d0', GLOW(5), [0, 0.228, 0.182], [1.45, 0, 0]));
    const arm = (d) => (s) => s.add(pill(0.055, 0.15), J, CLOTH, [d * 0.02, -0.11, 0], [0, 0, d * 0.1]).add(pill(0.047, 0.14), J, CLOTH, [d * 0.035, -0.3, 0.04], [-0.4, 0, 0]).add(ball(), '#30353c', LEATHER, [d * 0.035, -0.42, 0.09], [0, 0, 0], [0.056, 0.06, 0.056]);
    const r = joint('armR', [-0.2, 0.35, 0], body); sk(r, arm(-1)); sk(joint('armL', [0.2, 0.35, 0], body), arm(1));
    sk(joint('hold', [-0.035, -0.42, 0.09], r), (s) => s.add(block(0.045, 0.03, 0.46, 0.012), '#b9c2ca', METAL, [0, 0, 0.17]).add(block(0.05, 0.05, 0.16, 0.02), '#c2281e', { rough: 0.5, grain: 0.2 }, [0, 0, 0.0]).add(block(0.05, 0.13, 0.08, 0.018), '#b9c2ca', METAL, [0, 0.01, 0.42]).add(block(0.05, 0.035, 0.12, 0.012), '#dfe6ea', METAL, [0, 0.075, 0.48]).add(block(0.05, 0.035, 0.1, 0.012), '#8a949d', METAL, [0, -0.035, 0.48]));
    for (const [n, x] of [['legR', -0.088], ['legL', 0.088]]) sk(joint(n, [x, 0.57, 0]), (s) => s.add(pill(0.075, 0.17), '#33415c', CLOTH, [0, -0.13, 0]).add(pill(0.06, 0.17), '#33415c', CLOTH, [0, -0.35, -0.005]).add(block(0.115, 0.09, 0.22, 0.035), '#e9e4d6', LEATHER, [0, -0.52, 0.04]).add(block(0.12, 0.03, 0.23, 0.012), '#c2281e', LEATHER, [0, -0.555, 0.04]));
    return { height: 1.4 };
  });
}

export const FIGURES = {
  hero,
  chopper: () => goblin({ skin: '#6f9a3c', dark: '#4d7029', cloth: '#6d4a35' }),
  tosser: () => goblin({ skin: '#a3a043', dark: '#7a7429', cloth: '#3f4d63', bomber: true }),
  foreman,
};

/** Put a figure in its pose for this moment. `a` holds how far through each action it is, 0 to 1. */
export function pose(fig, t, a) {
  const { j, lean, phase, base, heavy } = fig.userData;
  const w = a.walk; const sw = Math.sin(a.step * Math.PI * 2);
  const breathe = Math.sin(t * (heavy ? 1.7 : 2.3) + phase);
  j.body.position.y = base.body.y + breathe * 0.008 + Math.abs(Math.cos(a.step * Math.PI * 2)) * 0.05 * w - a.crouch * 0.1;
  j.body.rotation.set(0.05 * breathe * 0.3 + w * 0.12 + a.crouch * 0.35 - a.hurt * 0.55, sw * 0.1 * w - a.swing * 0.5 + a.wind * 0.55, Math.sin(t * 5) * 0.14 * a.daze);
  j.head.rotation.set(-a.crouch * 0.3 + a.hurt * 0.4 + a.daze * 0.35, Math.sin(t * 0.7 + phase * 3) * 0.28 * (1 - w) * (1 - a.wind) * (1 - a.daze), Math.sin(t * 5 + 1) * 0.3 * a.daze);
  j.legR.rotation.x = sw * 0.75 * w; j.legL.rotation.x = -sw * 0.75 * w;
  const guard = heavy ? 0 : 0.35;
  j.armL.rotation.set(sw * 0.7 * w - guard * 0.4 - a.push * 1.5 + a.hurt * 0.8, 0, 0.1 + a.hurt * 0.7);
  j.armR.rotation.set(-sw * 0.6 * w - guard - a.wind * 2.5 + a.swing * 1.1 - a.push * 1.5 + a.hurt * 0.6, 0, -0.1 - a.hurt * 0.6);
  if (heavy) { j.armL.rotation.x += -a.wind * 1.8; j.armR.rotation.x += a.wind * 0.7; }
  lean.rotation.x = a.fall * -1.5; lean.position.y = a.fall * 0.12 + a.hop * 0.4;
  lean.scale.set(1 + a.squash * 0.18, 1 - a.squash * 0.3, 1 + a.squash * 0.18);
}
export const REST = () => ({ walk: 0, step: 0, swing: 0, wind: 0, push: 0, hurt: 0, daze: 0, crouch: 0, fall: 0, hop: 0, squash: 0 });
