// Playing on different devices: room codes and who flies which ship. Pure, covered by tests.

import { COLORS } from './rules.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no O/0 or I/1 to mix up

export function newRoomCode(rand = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(rand() * ALPHABET.length)];
  return code;
}

export const cleanCode = (raw) => String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

export function newDeviceId(rand = Math.random) {
  let id = 's_';
  for (let i = 0; i < 12; i++) id += Math.floor(rand() * 36).toString(36);
  return id;
}

/** The link in the QR code. Keeps ?demo and ?db, which are for testing. */
export function joinUrl(href, code) {
  const from = new URL(href);
  const url = new URL(from.pathname.replace(/[^/]*$/, ''), from.origin);
  url.searchParams.set('room', cleanCode(code));
  for (const key of ['demo', 'db']) if (from.searchParams.get(key)) url.searchParams.set(key, from.searchParams.get(key));
  return url.toString();
}

/**
 * Who has which ship: [pink, blue, yellow] as device ids, null where the computer flies.
 * The host chooses first, then the others in the order they joined. Everyone gets the colour they
 * asked for if it's free; after that, the first free one. A fourth device gets none and watches.
 */
export function giveShips(host, guests) {
  const seats = [null, null, null];
  const crew = [host, ...[...guests].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0) || (a.id < b.id ? -1 : 1))];
  const waiting = [];
  for (const who of crew) {
    const want = COLORS.indexOf(who.color);
    if (want >= 0 && seats[want] === null) seats[want] = who.id;
    else waiting.push(who);
  }
  for (const who of waiting) {
    const free = seats.indexOf(null);
    if (free < 0) break;
    seats[free] = who.id;
  }
  return seats;
}

/** A guest's joystick, and how many times it has pressed the big button (Play, Try again) and its bomb button. */
export const packStick = (x, y, held, presses, bombs = 0) => JSON.stringify([Math.round(x * 100), Math.round(y * 100), held ? 1 : 0, presses, bombs]);

export function readStick(text) {
  try {
    const [x, y, held, presses, bombs = 0] = JSON.parse(text);
    if (![x, y, presses, bombs].every(Number.isFinite)) return null;
    const unit = (v) => Math.max(-1, Math.min(1, v / 100));
    return { x: unit(x), y: unit(y), held: held === 1, presses, bombs };
  } catch {
    return null;
  }
}
