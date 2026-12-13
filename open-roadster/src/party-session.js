// Online party, the live part: the lobby screen, the network link (net/transport.js, the same one
// Foam Blitz uses) and keeping the other players' cars and the city in step while you drive.
// The rules of what is sent are in party.js (pure, tested); this file only wires them up.
//
// One device hosts: it opens a room with a 4-letter code and shows a QR code. Others scan it (or
// type the code) and land in the same lobby, pick a name and a Roadster colour and say they're
// ready. When everyone is, the host starts and every device drops its own driver into the city.

import { createHostTransport, createClientTransport } from './net/transport.js';
import { resolveDbUrl } from './net/config.js';
import { buildQrSvg } from './net/qr.js';
import {
  CAR_COLORS, BIG_POINTS, MAX_PARTY, colorById, cssColor, generateRoomCode, normalizeRoomCode, sanitizeName,
  generateClientId, buildJoinUrl, lobbyList, canStart, freeColor, slotsFromOrder, packPose, unpackPose,
  followPose, createOutbox, createRelay, applyRelayed, createFeats, newFeats,
} from './party.js';
import { addRemoteCar, applyRemoteBreak, setPlayers, resetCar } from './sim.js';

const SEND_MS = 50; // poses 20 times a second
const LOST_MS = 20000; // no word from the host for this long (while this page is awake): the party is over

/**
 * @param o.sim, o.view           the game
 * @param o.settings, o.save      saved name and colour
 * @param o.onPlay()              drop this device's driver into the city
 * @param o.onExit(message)       back to the title screen
 * @param o.toast(text, secs)
 */
export function createPartySession(o) {
  const { sim, view, settings, save } = o;
  const $ = (id) => document.getElementById(id);
  const el = {
    panel: $('party'), title: $('partyTitle'), joinForm: $('partyJoinForm'), codeInput: $('partyCodeInput'), joinBtn: $('partyJoinBtn'),
    lobby: $('partyLobby'), code: $('partyCode'), qr: $('partyQr'), link: $('partyLink'), list: $('partyList'), name: $('partyName'),
    colors: $('partyColors'), ready: $('partyReady'), start: $('partyStart'), status: $('partyStatus'), leave: $('partyLeave'),
    board: $('board'),
  };

  // a new id each time the page loads: two tabs of one browser are two players (demo mode)
  const me = { id: generateClientId(), name: sanitizeName(settings.partyName, ''), color: settings.partyColor || 'red', ready: false };

  let role = null; // 'host' | 'guest' | null
  let transport = null;
  let roomCode = '';
  let roster = []; // other players as the host sees them: [{ id, name, color, ready, joinedAt, link }]
  let hostProfile = null; // the host as a guest sees it
  let phase = 'off'; // 'off' | 'lobby' | 'play'
  let order = []; // player ids in slot order (host first)
  let slots = new Map(); // id -> slot
  let mySlot = 0;
  const carOfSlot = new Map(); // slot -> sim car (index 0 is always this device's own)
  const targets = new Map(); // slot -> { pose, age, score, feats seen, name, color }
  let lastSend = 0;
  let lastHeard = 0;
  let seq = 0;
  const outbox = createOutbox();
  const relay = createRelay();
  let lastG = 0;
  const feats = createFeats();
  const boardRows = new Map(); // slot -> { li, score, shown, flashText }

  // ---------------------------------------------------------------- lobby screen
  function show(on) {
    el.panel.hidden = !on;
    document.body.classList.toggle('in-party', on);
  }

  function paintColors(takenIds) {
    el.colors.textContent = '';
    for (const c of CAR_COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.setProperty('--swatch', cssColor(c.hex));
      b.setAttribute('aria-label', c.name);
      b.title = c.name;
      const taken = takenIds.includes(c.id);
      b.setAttribute('aria-pressed', String(c.id === me.color));
      if (taken) { b.disabled = true; b.title = `${c.name} (taken)`; }
      b.addEventListener('click', () => pickColor(c.id));
      el.colors.appendChild(b);
    }
  }

  function everyone() {
    if (role === 'host') return lobbyList({ ...me }, roster);
    // a guest: the host (from meta), then the roster
    const host = hostProfile || { id: 'host', name: 'Host', color: 'red', ready: false };
    return lobbyList(host, roster);
  }

  function renderLobby() {
    const list = everyone();
    el.list.textContent = '';
    for (const p of list) {
      const li = document.createElement('li');
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = cssColor(colorById(p.color).hex);
      const name = document.createElement('span');
      name.className = 'pname';
      name.textContent = `${p.name || 'Driver'}${p.id === me.id ? ' (you)' : ''}${p.host ? ' · host' : ''}`;
      const ready = document.createElement('span');
      ready.className = `pready${p.ready ? ' on' : ''}`;
      ready.textContent = p.ready ? 'Ready' : 'Not ready';
      li.append(dot, name, ready);
      el.list.appendChild(li);
    }
    // colours other players already have are greyed out; if two picked the same, the later one moves
    const others = list.filter((p) => p.id !== me.id);
    const taken = others.map((p) => p.color);
    const mine = list.findIndex((p) => p.id === me.id);
    const earlier = list.slice(0, Math.max(0, mine)).map((p) => p.color);
    if (earlier.includes(me.color)) pickColor(freeColor(me.color, taken), false);
    paintColors(taken);
    el.ready.setAttribute('aria-pressed', String(me.ready));
    el.ready.textContent = me.ready ? "Ready! (tap if you're not)" : "I'm ready";
    el.start.hidden = role !== 'host' || phase === 'play';
    el.start.disabled = !canStart(list);
    if (role === 'host' && phase !== 'play') {
      el.status.textContent = list.length < 2 ? 'Waiting for someone to join…' : canStart(list) ? 'Everyone is ready!' : 'Waiting for everyone to be ready…';
    } else if (role === 'guest' && phase === 'lobby') {
      el.status.textContent = me.ready ? 'Waiting for the host to start…' : 'Pick a colour, then say you\'re ready.';
    }
  }

  function pickColor(id, send = true) {
    me.color = id;
    settings.partyColor = id;
    save();
    if (!send) return;
    publishMe();
    renderLobby();
  }

  function publishMe() {
    if (role === 'host') publishMeta();
    else if (role === 'guest') transport?.updateProfile({ name: me.name || 'Driver', color: me.color, ready: me.ready }).catch(() => {});
  }

  el.name.addEventListener('change', () => {
    me.name = sanitizeName(el.name.value, '');
    el.name.value = me.name;
    settings.partyName = me.name;
    save();
    publishMe();
    renderLobby();
  });
  el.ready.addEventListener('click', () => {
    if (!me.name) { me.name = sanitizeName(el.name.value, role === 'host' ? 'Host' : 'Driver'); el.name.value = me.name; }
    me.ready = !me.ready;
    publishMe();
    renderLobby();
  });
  el.start.addEventListener('click', () => { if (role === 'host') startParty(); });
  el.leave.addEventListener('click', () => {
    if (role) end('You left the party.');
    else { show(false); o.onExit('', false); } // just the join form: back to the title screen
  });
  el.joinBtn.addEventListener('click', () => {
    const code = normalizeRoomCode(el.codeInput.value);
    if (code.length === 4) join(code);
    else el.status.textContent = 'The code has 4 letters and numbers.';
  });
  el.codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.joinBtn.click(); });

  // ---------------------------------------------------------------- hosting
  function publishMeta() {
    if (!transport) return Promise.resolve();
    return transport.publishMeta({
      phase, order: order.join(','), hostName: me.name || 'Host', hostColor: me.color, hostReady: me.ready,
    });
  }

  async function host() {
    if (role) return;
    role = 'host';
    phase = 'lobby';
    roomCode = generateRoomCode();
    const dbUrl = resolveDbUrl(location.search);
    openLobby();
    el.status.textContent = 'Opening a room…';
    transport = createHostTransport({
      roomCode, dbUrl, hostId: me.id,
      onPlayersChange: (list) => { roster = list; onRoster(); },
      onPlayerInput: (id, input) => onGuestUpdate(id, input),
    });
    try {
      await publishMeta();
    } catch (err) {
      failed(err);
      return;
    }
    const url = buildJoinUrl({ origin: location.origin, pathname: location.pathname, roomCode, demo: transport.mode === 'demo' });
    el.code.textContent = roomCode;
    el.qr.textContent = '';
    el.qr.appendChild(buildQrSvg(url));
    el.qr.hidden = false;
    el.link.textContent = url.replace(/^https?:\/\//, '');
    renderLobby();
  }

  function onRoster() {
    // a player who joins once the party is going drops straight in
    if (role === 'host' && phase === 'play') {
      let changed = false;
      for (const p of roster) {
        if (!slots.has(p.id) && order.length < MAX_PARTY) { order.push(p.id); changed = true; }
      }
      if (changed) { slots = slotsFromOrder(order.join(',')); publishMeta(); }
      syncCars();
    }
    if (phase === 'lobby') renderLobby();
  }

  function startParty() {
    const list = everyone();
    if (!canStart(list)) return;
    order = list.map((p) => p.id);
    slots = slotsFromOrder(order.join(','));
    phase = 'play';
    publishMeta();
    beginPlay();
  }

  function onGuestUpdate(id, input) {
    if (phase !== 'play' || !input || typeof input.j !== 'string') return;
    const slot = slots.get(id);
    if (slot === undefined) return;
    let m;
    try { m = JSON.parse(input.j); } catch { return; }
    heardFrom(slot, m);
    // their new breaks: knock the blocks out here too, and pass them on to everyone else
    const added = relay.receive(id, slot, Array.isArray(m.b) ? m.b : []);
    for (const e of added) applyRemoteBreak(sim, e[1], e[2], e[3], e[4]);
    relay.confirm(id, Number(m.a));
  }

  function hostSend() {
    const ps = [[0, packPose(sim.cars[0]), sim.cars[0].score, feats.list]];
    for (const [slot, t] of targets) if (slot !== 0 && t.pose) ps.push([slot, t.raw, t.score, t.featList]);
    const ids = order.slice(1).filter((id) => roster.some((p) => p.id === id));
    const k = {};
    for (const id of ids) k[id] = relay.gotFrom.get(id) || 0;
    seq += 1;
    transport.broadcastState({ seq, ps, b: relay.pending(ids), k });
  }

  // ---------------------------------------------------------------- joining
  async function join(code) {
    if (role) return;
    role = 'guest';
    phase = 'lobby';
    roomCode = code;
    openLobby();
    el.code.textContent = code;
    el.qr.hidden = true;
    el.link.textContent = '';
    el.status.textContent = 'Joining…';
    if (!me.name) me.name = '';
    transport = createClientTransport({
      roomCode: code, dbUrl: resolveDbUrl(location.search), playerId: me.id,
      profile: { name: me.name || 'Driver', color: me.color, ready: me.ready },
      onMeta: (meta) => onMeta(meta),
      onPlayersChange: (list) => { roster = list; if (phase === 'lobby') renderLobby(); else syncCars(); },
      onState: (st) => onHostState(st),
    });
    try {
      await transport.join();
    } catch (err) {
      failed(err);
      return;
    }
    lastHeard = performance.now();
    renderLobby();
  }

  function onMeta(meta) {
    if (!meta) return;
    lastHeard = performance.now();
    hostProfile = { id: meta.hostId, name: meta.hostName || 'Host', color: meta.hostColor || 'red', ready: !!meta.hostReady };
    if (meta.phase === 'closed') { end('The host ended the party.'); return; }
    order = String(meta.order || '').split(',').filter(Boolean);
    slots = slotsFromOrder(meta.order);
    if (meta.phase === 'play' && phase !== 'play' && slots.has(me.id)) {
      phase = 'play';
      beginPlay();
      return;
    }
    if (phase === 'play') syncCars();
    else renderLobby();
  }

  function onHostState(st) {
    if (phase !== 'play' || !st) return;
    lastHeard = performance.now();
    for (const row of Array.isArray(st.ps) ? st.ps : []) {
      if (!Array.isArray(row) || row[0] === mySlot) continue;
      heardFrom(row[0], { p: row[1], s: row[2], f: row[3] });
    }
    lastG = applyRelayed(Array.isArray(st.b) ? st.b : [], lastG, mySlot, (i, vx, vy, vz) => applyRemoteBreak(sim, i, vx, vy, vz));
    if (st.k && typeof st.k === 'object') outbox.ack(Number(st.k[me.id]));
  }

  function guestSend() {
    seq += 1;
    const msg = { p: packPose(sim.cars[0]), s: sim.cars[0].score, b: outbox.unacked(), a: lastG, f: feats.list };
    // (each message carries everything not yet confirmed, so one that's lost costs nothing)
    transport.sendInput({ seq, j: JSON.stringify(msg) });
  }

  // ---------------------------------------------------------------- playing
  function heardFrom(slot, m) {
    let t = targets.get(slot);
    if (!t) { t = { pose: null, raw: null, age: 0, score: 0, seen: 0, featList: [] }; targets.set(slot, t); }
    const pose = unpackPose(m.p, t.pose || {});
    if (pose) { t.pose = pose; t.raw = m.p; t.age = 0; }
    // the first word from a player only sets the scene; after that, feats (or else a big jump
    // in score) flash their row
    const { feats: fresh, seen } = newFeats(m.f, t.seen);
    if (t.known) for (const f of fresh) flash(slot, f[2] ? `${f[1]} +${f[2]}` : f[1]);
    if (Number.isFinite(m.s)) {
      if (t.known && !fresh.length && m.s - t.score >= BIG_POINTS) flash(slot, `+${m.s - t.score}`);
      t.score = m.s;
    }
    t.seen = seen;
    t.known = true;
    t.featList = Array.isArray(m.f) ? m.f.slice(-4) : [];
    t.lastHeard = performance.now();
  }

  function beginPlay() {
    mySlot = slots.get(me.id) ?? 0;
    sim.breakLog = [];
    setPlayers(sim, 1);
    sim.cars[0].slot = mySlot;
    resetCar(sim, 0);
    carOfSlot.clear();
    carOfSlot.set(mySlot, sim.cars[0]);
    view.setLocalCount(1);
    view.setCarColor(0, colorById(me.color).hex);
    syncCars();
    show(false);
    document.body.classList.add('party');
    lastHeard = performance.now();
    o.onPlay();
    o.toast(role === 'host' ? 'GO! Everyone is in the city' : 'GO! Find the others in the city', 2.5);
  }

  /** One car per other player in the line-up, painted their colour; cars of players who left go away. */
  function syncCars() {
    if (phase !== 'play') return;
    const people = everyone();
    for (const [id, slot] of slots) {
      if (slot === mySlot) continue;
      let car = carOfSlot.get(slot);
      if (!car) {
        car = addRemoteCar(sim);
        car.slot = slot;
        carOfSlot.set(slot, car);
      }
      const p = people.find((q) => q.id === id);
      car.away = !p;
      if (car.away) { car.x = car.z = 1e5; car.y = -100; }
      car.name = p ? p.name : '';
      view.setCarColor(sim.cars.indexOf(car), colorById(p ? p.color : 'red').hex);
    }
    renderBoard();
  }

  /** Called every frame while driving (after the physics steps). */
  let lastTick = 0;
  function tick(dt, now) {
    if (phase !== 'play' || !transport) return;
    // back from a locked screen or a hidden tab: give the host a moment to be heard again
    if (now - lastTick > 2000) lastHeard = now;
    lastTick = now;
    // this device's own new breaks
    if (sim.breakLog.length) {
      if (role === 'host') {
        for (let i = 0; i + 3 < sim.breakLog.length; i += 4) relay.push(sim.breakLog[i], sim.breakLog[i + 1], sim.breakLog[i + 2], sim.breakLog[i + 3], mySlot);
      } else outbox.add(sim.breakLog);
      sim.breakLog.length = 0;
    }
    // other players' cars glide to where they were last seen
    for (const [slot, t] of targets) {
      const car = carOfSlot.get(slot);
      if (!car || car.away || !t.pose) continue;
      t.age += dt;
      t.pose.age = t.age;
      followPose(car, t.pose, dt);
    }
    if (now - lastSend >= SEND_MS) {
      lastSend = now;
      if (role === 'host') hostSend(); else guestSend();
    }
    if (role === 'guest' && now - lastHeard > LOST_MS) end('Lost touch with the host.');
  }

  // ---------------------------------------------------------------- scoreboard (top left)
  function renderBoard() {
    el.board.textContent = '';
    boardRows.clear();
    const people = everyone();
    for (const [id, slot] of [...slots].sort((a, b) => a[1] - b[1])) {
      const p = people.find((q) => q.id === id);
      if (!p) continue;
      const li = document.createElement('li');
      li.style.setProperty('--car', cssColor(colorById(p.color).hex));
      const name = document.createElement('span');
      name.className = 'bname';
      name.textContent = id === me.id ? `${p.name || 'You'} (you)` : p.name || 'Driver';
      const score = document.createElement('b');
      score.textContent = '0';
      const note = document.createElement('small');
      li.append(name, score, note);
      el.board.appendChild(li);
      boardRows.set(slot, { li, score, note, shown: -1 });
    }
  }

  /** 10 times a second, from the HUD update: scores (writes only when they change). */
  function updateBoard() {
    if (phase !== 'play') return;
    for (const [slot, row] of boardRows) {
      const s = slot === mySlot ? sim.cars[0].score : targets.get(slot)?.score || 0;
      if (s !== row.shown) { row.shown = s; row.score.textContent = s; }
    }
  }

  function flash(slot, text) {
    const row = boardRows.get(slot);
    if (!row) return;
    row.note.textContent = text;
    row.li.animate(
      [{ boxShadow: '0 0 0 0 var(--car)', background: 'rgba(255,255,255,0.32)' }, { boxShadow: '0 0 14px 2px var(--car)', offset: 0.25 }, { boxShadow: '0 0 0 0 transparent', background: 'rgba(0,0,0,0)' }],
      { duration: 1400, easing: 'ease-out' },
    );
    row.note.animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none', offset: 0.15 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: 2600, fill: 'forwards' });
  }

  /** A big moment for this device's driver: shown on everyone's scoreboard. */
  function feat(text, points = 0) {
    if (phase !== 'play') return;
    feats.add(text, points);
    flash(mySlot, text);
  }

  // ---------------------------------------------------------------- open, fail, end
  function openLobby() {
    show(true);
    el.joinForm.hidden = true;
    el.lobby.hidden = false;
    el.name.value = me.name;
    el.title.textContent = role === 'host' ? 'Online party' : 'Join the party';
    el.leave.textContent = 'Leave the party';
    me.ready = false;
    renderLobby();
  }

  function failed(err) {
    const msg = String(err?.message || err);
    const denied = /401|403|permission/i.test(msg);
    el.status.textContent = denied
      ? 'This game\'s online rooms aren\'t switched on in Firebase yet (see the README). Add ?demo=1 to the address to try it in two tabs.'
      : /not found/i.test(msg) ? `No party with code ${roomCode}. Check the code on the host's screen.` : `Couldn't connect: ${msg.slice(0, 120)}`;
    transport?.close?.();
    transport?.leave?.();
    transport = null;
    role = null;
    phase = 'off';
    el.joinForm.hidden = false;
    el.lobby.hidden = true;
    el.leave.textContent = 'Back';
  }

  function end(message = '') {
    const wasPlaying = phase === 'play';
    const t = transport;
    if (t) {
      if (role === 'host') {
        // tell the others first, then delete the room
        phase = 'closed';
        publishMeta().catch(() => {}).finally(() => t.close());
      } else t.leave();
    }
    transport = null;
    role = null;
    phase = 'off';
    roster = [];
    order = [];
    slots = new Map();
    targets.clear();
    carOfSlot.clear();
    sim.breakLog = null;
    setPlayers(sim, 1);
    delete sim.cars[0].slot;
    view.setLocalCount(2);
    view.setCarColor(0, 0xc8141e);
    document.body.classList.remove('party');
    show(false);
    el.board.textContent = '';
    o.onExit(message, wasPlaying);
  }

  /** The title screen's "Online party" button: host one, or type a code to join one. */
  function openChooser() {
    show(true);
    el.title.textContent = 'Online party';
    el.joinForm.hidden = false;
    el.lobby.hidden = true;
    el.leave.textContent = 'Back';
    el.status.textContent = '';
    el.codeInput.value = '';
  }

  window.addEventListener('pagehide', (e) => { if (!e.persisted && transport) end(); });

  return {
    host, join, openChooser, end, tick, feat, updateBoard,
    close: () => { show(false); },
    get active() { return phase !== 'off'; },
    get playing() { return phase === 'play'; },
    get role() { return role; },
    get code() { return roomCode; },
  };
}
