// The room, played: taps, labels, choices and the show's running commentary. Rules live in rules.js.
import { createStage } from './stage.js';
import { createSfx } from './sfx.js';
import * as R from './rules.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { installSafeLinkNavigation, registerPageCleanup } from '../../shared/page-nav.js';
import { applyVersionPills } from '../../shared/version.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sfx = createSfx();
let s = R.createRoom(); let busy = true; let target = null; let undo = null; let begun = false;
const stage = createStage($('view'), { sfx, calm, onFrame: place });

// ------------------------------------------------------------------ words
const PROP = { valve: 'Steam valve', rack: 'Shelf', cable: 'Live cable', barrel: 'Fuel barrel' };
const PLAN = { chop: 'Chop', bomb: 'Bomb', charge: 'Charge' };
const LINES = {
  strike: ['A wrench. Traditional. The crowd nods politely.', 'Hit it with a tool. Again.'], wall: ['The wall wins that argument.', 'Same wall. Still a wall.'], steam: ['Lightly poached. Four stars.', 'More steam. The crowd has seen steam.'], crush: ['Shelved!', 'Shelved, twice.'],
  blast: ['THAT is what they tuned in for!', 'Another barrel. We get it.'], zap: ['Bath time! Please do not try this at home.', 'Zapped again. The puddle is tired.'], pit: ['Mind the gap!', 'The pit is filling up.'], friendly: ['They did it to THEMSELVES! The crowd is on its feet!', 'Goblins remain their own worst enemy.'],
};
const say = (text) => { $('line').textContent = text; };
const NO = {
  invent: 'With what? The System sees a wrench, some pipes and a very angry room. Try using those.',
  reach: 'You can’t get to that this turn. Move closer first.', unclear: 'The System squints at you. Try: push the goblin into the pit.',
};

// ------------------------------------------------------------------ labels that follow the figures
const tags = new Map();
function tag(id, make) { let t = tags.get(id); if (!t) { const b = document.createElement('button'); b.type = 'button'; b.addEventListener('click', () => pick(id)); $('tags').append(b); t = { b, html: '' }; tags.set(id, t); } const html = make(); if (html !== t.html) { t.b.innerHTML = html; t.html = html; } return t; }
function labels() {
  const live = new Set(); const opts = busy ? [] : R.options(s);
  for (const f of s.foes) { live.add(f.id); const n = R.FOES[f.kind]; const pips = Array.from({ length: f.maxHp }, (_, i) => `<i class="${i < f.hp ? 'on' : ''}"></i>`).join(''); const plan = f.stunned ? '<b class="dazed">Dazed</b>' : f.intent ? `<b>${PLAN[f.intent.kind]} ${n.damage}</b>` : ''; const t = tag(f.id, () => `${plan}<span class="hp">${pips}</span>`); t.b.className = `foe${target === f.id ? ' sel' : ''}`; t.b.setAttribute('aria-label', `${n.name}, ${f.hp} of ${f.maxHp} health${f.stunned ? ', dazed' : f.intent ? `, about to ${PLAN[f.intent.kind].toLowerCase()} for ${n.damage}` : ''}`); }
  for (const p of s.props) { if (p.used) continue; live.add(p.id); const can = opts.some((o) => o.target === p.id); const t = tag(p.id, () => `${PROP[p.kind]}${p.ready ? ` · ${p.ready} rounds` : ''}`); t.b.className = `prop${can ? ' can' : ''}${target === p.id ? ' sel' : ''}`; }
  for (const [id, t] of tags) if (!live.has(id)) { t.b.remove(); tags.delete(id); }
}
const HIGH = { valve: 1.35, rack: 2.55, cable: 1.95, barrel: 1.0 };
function place() {
  for (const [id, t] of tags) {
    const who = stage.people.get(id); const p = who ? null : s.props.find((q) => q.id === id); if (!who && !p) continue;
    const [x, y] = who ? stage.screen(who.g.position, who.height + 0.18) : stage.screen(stage.at(p.x, p.z), HIGH[p.kind]);
    const k = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; if (k !== t.k) { t.b.style.transform = k; t.k = k; }
  }
}

// ------------------------------------------------------------------ the panel
function hud() {
  const due = busy ? 0 : R.forecast(s); const h = s.hero;
  $('hearts').innerHTML = Array.from({ length: h.maxHp }, (_, i) => `<i class="${i < h.hp - due ? 'on' : i < h.hp ? 'due' : ''}"></i>`).join(''); $('hearts').setAttribute('aria-label', `Health ${h.hp} of ${h.maxHp}`);
  $('due').textContent = s.over ? '' : due ? `−${due} if you end now` : busy ? '' : 'Safe if you end now'; $('due').className = due ? 'bad' : '';
  $('acts').innerHTML = [0, 1].map((i) => `<i class="${i < s.actions && !busy ? 'on' : ''}"></i>`).join(''); $('round').textContent = `Round ${s.round}${s.waiting.length ? ` · boss in round ${s.waiting[0].round}` : ''}`;
  const tier = R.tierOf(s.viewers); const next = R.TIERS[R.TIERS.indexOf(tier) + 1]; $('viewers').textContent = s.viewers.toLocaleString('en-US'); $('tier').textContent = next ? `${tier.name} · ${(next.at - s.viewers).toLocaleString('en-US')} to ${next.name}` : 'Gold box'; $('fill').style.width = `${Math.min(100, (s.viewers / R.TIERS[2].at) * 100)}%`;
  $('end').disabled = busy || !!s.over; $('undo').hidden = !undo || busy; $('end').classList.toggle('go', !busy && s.actions === 0); $('say').disabled = busy;
}
const optionsFor = (id) => R.options(s).filter((o) => o.target === id).map((o) => ({ o, d: R.describe(s, o) })).sort((a, b) => b.d.worth - a.d.worth || a.o.cost - b.o.cost);
const ARROW = (d) => (d ? ['→', '←', '↓', '↑'][R.DIRS.findIndex((q) => q.x === d.x && q.z === d.z)] : '');

/** The shortest walk that spares the most, offered when something is about to land on you. */
function dodge() {
  const due = R.forecast(s); if (!due) return [];
  const best = R.options(s).filter((o) => o.kind === 'go').map((o) => ({ o, left: R.forecast(R.apply(s, o).state) })).sort((a, b) => a.left - b.left || a.o.path.length - b.o.path.length)[0];
  return best && best.left < due ? [{ o: best.o, d: { label: 'Walk', result: best.left ? `spares you ${due - best.left}` : 'nothing hits you', sure: true } }] : [];
}

function chips() {
  const box = $('chips'); box.textContent = '';
  if (busy || s.over) return;
  const list = target ? optionsFor(target).slice(0, 4) : dodge();
  if (target && !list.length) { const p = document.createElement('p'); p.textContent = s.actions ? (s.foes.find((f) => f.id === target) ? 'Too far to reach this turn. Walk closer first.' : 'Can’t be used from anywhere you can reach this turn.') : 'No actions left. End your turn.'; box.append(p); }
  if (!target && !list.length) { const p = document.createElement('p'); p.textContent = s.actions ? 'Tap a goblin or something in the room. Tap a dotted tile to walk.' : 'No actions left. End your turn.'; box.append(p); }
  list.forEach(({ o, d }, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `chip${d.sure ? '' : ' dice'}`; const name = document.createElement('strong'); name.textContent = `${d.label}${o.kind === 'shove' || o.kind === 'kick' ? ` ${ARROW(o.dir)}` : ''}`; const res = document.createElement('span'); res.textContent = d.result; if (!target) name.textContent = 'Step out of the way'; const cost = document.createElement('em'); cost.textContent = o.cost === 2 ? 'Walk + act' : '1 action';
    b.append(name, res, cost); b.preview = () => preview(o); b.addEventListener('click', () => act(o)); b.addEventListener('pointerenter', () => preview(o)); b.addEventListener('focus', () => preview(o)); box.append(b); if (!i && target) preview(o);
  });
}
function marksOn() { // red is what is coming; dots are where you can go
  const red = new Map(); if (!s.over) for (const f of s.foes) for (const t of R.threat(s, f)) red.set(t.join(), t); stage.mark('threat', [...red.values()]);
  stage.mark('walk', busy || s.over || target ? [] : R.options(s).filter((o) => o.kind === 'go').map((o) => [o.x, o.z]));
  const u = target && (s.foes.find((f) => f.id === target) || s.props.find((p) => p.id === target)); stage.mark('aim', u ? [[u.x, u.z]] : []); if (!target) stage.mark('push', []);
}
function preview(o) {
  const tiles = new Map(); const add = (x, z) => tiles.set(`${x},${z}`, [x, z]); for (const [x, z] of o.path) add(x, z);
  if (o.kind !== 'strike') for (const e of R.apply(s, o).events) { if (e.t === 'slide' || e.t === 'roll' || e.t === 'bump') { if (e.x >= 0 && e.z >= 0 && e.x < R.W && e.z < R.D) add(e.x, e.z); } if (e.t === 'blast') for (let x = e.x - 1; x <= e.x + 1; x += 1) for (let z = e.z - 1; z <= e.z + 1; z += 1) if (R.inside(x, z)) add(x, z); }
  if (o.kind === 'steam') R.JET.forEach((t) => add(...t)); if (o.kind === 'topple') R.RACK_FALL.forEach((t) => add(...t)); if (o.kind === 'cut') R.WATER.forEach((t) => add(...t)); stage.mark('push', [...tiles.values()]);
}
function draw() { labels(); hud(); marksOn(); chips(); }
function pick(id) { if (busy || s.over) return; sfx('tick'); target = target === id ? null : id; draw(); }

// ------------------------------------------------------------------ what pops up while it plays out
const pop = (text, cls, x, y, ms = 1100) => { const n = document.createElement('div'); n.className = `pop ${cls}`; n.textContent = text; n.style.left = `${Math.max(70, Math.min(innerWidth - 70, x))}px`; n.style.top = `${y}px`; $('pops').append(n); setTimeout(() => n.remove(), ms); };
const ui = {
  number(e, p) { const [x, y] = stage.screen(p.g.position, p.height); pop(`−${e.amount}`, e.id === 'hero' ? 'you' : 'dmg', x, y); if (e.id === 'hero') { $('hearts').classList.remove('hit'); void $('hearts').offsetWidth; $('hearts').classList.add('hit'); $('hearts').querySelectorAll('i').forEach((i, n) => { i.className = n < e.hp ? 'on' : ''; }); say({ chop: 'The cleaver got you.', bomb: 'Caught in the bomb.', charge: 'Flattened by the Foreman.', blast: 'Too close to your own barrel.', zap: 'You are standing in it.', wall: 'You hit the wall.', pit: 'You caught the edge of the pit, barely.', steam: 'That steam was hot.' }[e.how] || 'That hurt.'); } else { const t = tags.get(e.id); t?.b.querySelectorAll('.hp i').forEach((i, n) => { i.className = n < e.hp ? 'on' : ''; }); } },
  die(e) { sfx('die'); const b = $('die'); b.className = 'roll'; const n = b.querySelector('b'); const sm = b.querySelector('span'); sm.textContent = `need ${e.need}`; let i = 0; const id = setInterval(() => { n.textContent = 1 + Math.floor(Math.random() * 20); if ((i += 1) > 6) { clearInterval(id); n.textContent = e.die; b.className = e.hit ? 'hit' : 'miss'; sm.textContent = e.crit ? 'Critical hit' : e.hit ? 'Hit' : `Missed, needed ${e.need}`; setTimeout(() => { b.className = ''; }, 1000); } }, 55); },
  down(e, p) { const t = tags.get(e.id); if (t) t.b.style.visibility = 'hidden'; const [x, y] = stage.screen(p.g.position, p.height + 0.2); pop(`${e.combo > 1 ? `${e.combo} at once! ` : ''}${R.STYLE[e.trick].name}`, 'style', x, y - 26, 1700); pop(`+${e.gain.toLocaleString('en-US')} viewers`, 'gain', x, y + 4, 1700); say(LINES[e.trick][Math.min(1, e.repeat)]); s.viewers = Math.min(s.viewers + e.gain, 99999); $('viewers').textContent = s.viewers.toLocaleString('en-US'); sfx('crowd'); },
  event(e) { if (e.t === 'enter') { say('The Foreman clocks in. He charges in straight lines and can’t stop.'); banner('The Foreman'); } if (e.t === 'crash') say('He hit the wall! He’s dazed: shove him now.'); if (e.t === 'intent' || e.t === 'dazed') labels(); },
};
const banner = (t) => { const b = $('banner'); b.textContent = t; b.className = ''; void b.offsetWidth; b.className = 'show'; };

// ------------------------------------------------------------------ turns
async function run(r) { busy = true; target = null; stage.mark('walk', []); stage.mark('aim', []); stage.mark('push', []); hud(); chips(); await stage.play(r.events, ui); s = r.state; stage.sync(s); busy = false; draw(); if (s.over) finish(); }
async function act(o) { if (busy || s.over) return; const from = s; const r = R.apply(s, o); if (!r.ok) return; undo = null; s = JSON.parse(JSON.stringify(s)); await run(r); if (o.kind === 'go' && !s.over) { undo = from; hud(); } }
async function end() { if (busy || s.over) return; undo = null; const r = R.endTurn(s); s = JSON.parse(JSON.stringify(s)); stage.mark('walk', []); await run(r); }
function takeBack() { if (!undo || busy) return; s = undo; undo = null; target = null; stage.sync(s); draw(); }
function finish() {
  const won = s.over === 'won'; const tier = R.tierOf(s.viewers); $('endTitle').textContent = won ? 'Tunnel cleared' : 'You went down'; $('endText').textContent = won ? `${s.viewers.toLocaleString('en-US')} viewers. You earned a ${tier.name} box.` : `You made it to round ${s.round}. Red tiles are what’s coming next: be somewhere else, or put a goblin there instead.`;
  $('tricks').innerHTML = Object.entries(R.STYLE).map(([k, t]) => `<li class="${s.tricks[k] ? 'got' : ''}">${t.name}</li>`).join(''); setTimeout(() => { $('over').hidden = false; document.body.classList.add('sheeted'); $('again').focus(); }, calm ? 200 : 1300);
}
function restart() { s = R.createRoom(); undo = null; target = null; busy = false; $('over').hidden = true; document.body.classList.remove('sheeted'); stage.sync(s); say('Red tiles get hit next. Move, or move the goblin.'); draw(); }

// ------------------------------------------------------------------ hands
$('view').addEventListener('pointerdown', (e) => {
  if (busy || s.over) return; const b = $('view').getBoundingClientRect(); const px = e.clientX - b.left; const py = e.clientY - b.top; const reach = Math.max(26, innerWidth / 34); let best = null; let near = reach;
  for (const f of s.foes) { const p = stage.people.get(f.id); if (!p) continue; const [x, y] = stage.screen(p.g.position, p.height * 0.5); const d = Math.hypot(px - x, (py - y) * 0.7); if (d < near) { near = d; best = f.id; } }
  for (const q of s.props) { if (q.used) continue; const [x, y] = stage.screen(stage.at(q.x, q.z), HIGH[q.kind] * 0.45); const d = Math.hypot(px - x, (py - y) * 0.7); if (d < near) { near = d; best = q.id; } }
  if (best) { pick(best); return; }
  const t = stage.pick(px, py); const go = t && R.options(s).find((o) => o.kind === 'go' && o.x === t.x && o.z === t.z); if (go) act(go); else if (target) { target = null; draw(); }
});
addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') stage.lean(e.clientX / innerWidth - 0.5, 0.5 - e.clientY / innerHeight); });
$('end').addEventListener('click', end); $('undo').addEventListener('click', takeBack); $('again').addEventListener('click', restart);
$('sound').addEventListener('click', () => { $('sound').textContent = sfx.toggle() ? 'Sound on' : 'Sound off'; });
let gfx = 0; $('gfx').addEventListener('click', () => { gfx = (gfx + 1) % 4; const v = [null, 3, 2, 1][gfx]; stage.setLevel(v); gfxText(); });
const gfxText = () => { $('gfx').textContent = `${['Auto', 'High', 'Medium', 'Low'][gfx]} · ${stage.fps} fps`; }; setInterval(gfxText, 1500);
$('form').addEventListener('submit', (e) => { e.preventDefault(); const text = $('say').value.trim(); if (!text || busy || s.over) return; const r = R.interpret(s, text); if (!r.ok) { say(NO[r.reason]); sfx('tick'); return; } $('say').value = ''; $('say').blur(); say(`${r.trimmed ? 'Not that. But this you can do: ' : ''}${r.said.label.toLowerCase()} (${r.said.result}).`); act(r.option); });
addEventListener('keydown', (e) => { if (!begun || e.target.matches('input')) return; if (/^[1-4]$/.test(e.key)) $('chips').querySelectorAll('button')[e.key - 1]?.click(); if (e.key === 'e') end(); if (e.key === 'z') takeBack(); if (e.key === 'Escape') { target = null; draw(); } });

function measure() { const wide = innerWidth > innerHeight && innerWidth > 760; const p = $('panel').getBoundingClientRect(); stage.setSafe(wide ? { l: 12, r: 12, t: 26, b: innerHeight - p.top + 6 } : { l: 4, r: 4, t: $('top').getBoundingClientRect().bottom + 30, b: innerHeight - p.top + 6 }); }
const seen = new ResizeObserver(measure); seen.observe($('panel')); addEventListener('resize', measure);
$('start').addEventListener('click', () => { sfx.start(); begun = true; $('intro').hidden = true; document.body.classList.remove('sheeted'); busy = false; say('Red tiles get hit next. Move, or move the goblin.'); draw(); });
stage.sync(s); draw(); measure();
// Players can't open the Crawl menu on the website, so go back to where they came from.
if (new URLSearchParams(location.search).get('from') === 'world') for (const id of ['back', 'back2']) { $(id).href = '../world.html'; $(id).textContent = 'Back to Crawl World'; }
applyVersionPills(); createGamepadMenuNav({
  getItems: () => document.querySelectorAll('.sheet button, .sheet a, #tags button, #chips button, #bar button, #opts button'),
  getInitialItem: () => $('start').offsetParent && $('start') || $('chips').querySelector('button'),
  onBack: () => { target = null; draw(); },
  onFocusChange: (el) => el?.preview?.(),
}); installSafeLinkNavigation(); registerPageCleanup(() => sfx.stop());
globalThis.lab = { get s() { return s; }, set s(v) { s = v; stage.sync(s); draw(); }, stage, R, act, end, get busy() { return busy; } };
document.body.classList.add('ready');
