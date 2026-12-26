// One game across several devices. The host's device runs the game; the others send their
// joystick and draw what the host sends back (snapshot.js). net/transport.js does the talking.

import { cleanCode, giveShips, newDeviceId, newRoomCode, packStick, readStick } from './crew.js';
import { COLORS } from './rules.js';
import { createMirror, pack } from './snapshot.js';
import { ONLINE_FIELD } from './sim.js';
import { resolveDbUrl } from './net/config.js';
import { createClientTransport, createHostTransport } from './net/transport.js';

const SEND_MS = 50;
const SMALL = new Set(['tick', 'fire', 'bump']); // too many and too minor to send
const LOBBY_SEND_MS = 500;
const EVENT_MS = 400; // how long an event keeps being repeated
const QUIET_MS = 1500; // a guest not heard from for this long lets go of the joystick...
const GONE_MS = 20000; // ...and for this long has left

/** Plain words for what went wrong. */
export function explain(err) {
  const text = String(err?.message || err);
  if (/HTTP 40[13]/.test(text)) return 'Playing on different devices isn’t switched on yet. A grown-up needs to publish the Firebase rules.';
  if (/was not found/.test(text)) return 'No game with that code. Check the letters on the other screen.';
  return 'Can’t reach the internet right now. Check the Wi-Fi and try again.';
}

/**
 * Both kinds of room have: role, code, seats, seat (this device's ship, or -1 to watch), choose(ship)
 * and leave(). `onChange` is called when the seats change.
 */
export async function openRoom({ search, onChange, onPress }) {
  const id = newDeviceId();
  const code = newRoomCode();
  const heard = new Map(); // guest id -> { at, x, y, held, presses, bombs, bomb }
  const recent = [];
  let guests = [];
  let color = 'pink';
  let phase = 'lobby';
  let seq = 0;
  let sentAt = 0;
  let events = 0;

  const room = {
    role: 'host', code, seats: [id, null, null], seat: 0,
    choose(ship) {
      if (room.seats[ship]) return;
      color = COLORS[ship];
      seatAll();
      publish();
    },
    /** Lobby or playing: guests follow along. */
    setPhase(next) { phase = next; publish(); },
    /** Fill in the other devices' joysticks for this tick. */
    readGuests(inputs) {
      const now = performance.now();
      room.seats.forEach((who, ship) => {
        if (ship === room.seat) { inputs[ship].held = true; return; } // a person has this one
        const last = who && heard.get(who);
        const live = last && last.at > now - QUIET_MS;
        inputs[ship].x = live ? last.x : 0;
        inputs[ship].y = live ? last.y : 0;
        if (last?.bomb) { inputs[ship].bomb = true; last.bomb = false; }
        inputs[ship].held = !!live; // being connected counts as playing, even while holding still
      });
    },
    noteEvents(list) {
      const at = performance.now();
      for (const e of list) if (!SMALL.has(e.type)) recent.push({ ...e, n: events++, at });
    },
    /** Send the game to everyone, if it's time to (or `now`, for a pause). */
    send(game, { number, paused = false, urgent = false } = {}) {
      const now = performance.now();
      if (!urgent && now - sentAt < (phase === 'lobby' || paused ? LOBBY_SEND_MS : SEND_MS)) return;
      sentAt = now;
      while (recent.length && recent[0].at < now - EVENT_MS) recent.shift();
      for (const g of guests) if (now - (heard.get(g.id)?.at ?? now) > GONE_MS) link.kickPlayer(g.id);
      if (guests.length && phase !== 'lobby') link.broadcastState(pack(game, { seq: seq++, game: number, paused, events: recent }));
    },
    leave() {
      link.publishMeta({ phase: 'closed', hostColor: color }).catch(() => {});
      link.close();
    },
  };

  function seatAll() {
    room.seats = giveShips({ id, color }, guests);
    room.seat = room.seats.indexOf(id);
    onChange();
  }
  const publish = () => link.publishMeta({ phase, hostColor: color }).catch(() => {});

  const link = createHostTransport({
    roomCode: code,
    dbUrl: resolveDbUrl(search),
    hostId: id,
    onPlayersChange(list) {
      guests = list;
      for (const g of list) if (!heard.has(g.id)) heard.set(g.id, { at: performance.now(), x: 0, y: 0, held: false, presses: 0, bombs: 0, bomb: false });
      seatAll();
    },
    onPlayerInput(from, msg) {
      const stick = readStick(msg?.j);
      const last = heard.get(from);
      if (!stick || !last) return;
      const pressed = stick.presses > last.presses;
      if (stick.bombs > last.bombs) last.bomb = true;
      Object.assign(last, stick, { at: performance.now() });
      if (pressed) onPress();
    },
  });
  try {
    await link.publishMeta({ phase, hostColor: color });
  } catch (err) {
    link.close();
    throw err;
  }
  return room;
}

export async function joinRoom({ search, code, onChange, onClosed }) {
  const id = newDeviceId();
  const mirror = createMirror(ONLINE_FIELD);
  let guests = [];
  let host = { id: 'host', color: 'pink' };
  let seq = 0;
  let last = '';
  let changedAt = 0;
  let sentAt = 0;
  let presses = 0;
  let bombs = 0;
  let left = false;
  let phase = 'lobby';

  const room = {
    role: 'guest', code: cleanCode(code), seats: [host.id, null, null], seat: -1, mirror,
    choose(ship) {
      if (room.seats[ship]) return;
      link.updateProfile({ color: COLORS[ship] }).catch(() => {});
    },
    press() { presses += 1; },
    /** Is the host's game under way? */
    live: () => phase === 'play' && mirror.started,
    /** Send the joystick when it moves (a few times over, since the direct link can lose one). */
    sendStick(input) {
      const now = performance.now();
      if (input?.bomb) { bombs += 1; input.bomb = false; }
      const j = packStick(input ? input.x : 0, input ? input.y : 0, !!input?.held, presses, bombs);
      if (j !== last) { last = j; changedAt = now; }
      if (now - sentAt < (now - changedAt < 250 ? 45 : 400)) return;
      sentAt = now;
      link.sendInput({ seq: seq++, j });
    },
    leave() { left = true; link.leave(); },
  };

  function seatAll() {
    room.seats = giveShips(host, guests);
    room.seat = room.seats.indexOf(id);
    onChange();
  }
  const closed = (why) => {
    if (left) return;
    room.leave();
    onClosed(why);
  };

  const link = createClientTransport({
    roomCode: room.code,
    dbUrl: resolveDbUrl(search),
    playerId: id,
    // the rules want a name; nobody's real name is asked for or sent
    profile: { name: 'Pilot' },
    onMeta(meta) {
      if (!meta?.hostId) return;
      if (meta.phase === 'closed') { closed('The other device closed the game.'); return; }
      host = { id: meta.hostId, color: meta.hostColor };
      seatAll();
      phase = meta.phase;
    },
    onPlayersChange(list) { guests = list; seatAll(); },
    onState(m) { mirror.push(m, performance.now()); },
    onEvent(e) { if (e.type === 'kicked' && e.targetId === id) closed('You were away for a while. Join again to fly.'); },
  });
  try {
    await link.join();
  } catch (err) {
    left = true;
    link.leave();
    throw err;
  }
  return room;
}
