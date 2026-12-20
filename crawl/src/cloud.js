// Game night from the website: how the screens talk through the relay (relay.js), sealed with the
// night's key (seal.js). See net.js connect(), which hands MODE 'cloud' to cloudConnect().
//
// The room, on the relay:            rooms/<id>/meta   { gm, expires }  (the GM's; the rules read it)
//                                    rooms/<id>/pub/view  the game state, sealed (GM writes, all read)
//                                    rooms/<id>/pub/ev/…  short messages: effects, narration (GM → all)
//                                    rooms/<id>/up/…      players' moves (anyone in → GM only)
//                                    logs/<box>/…          the night's debug log, sealed with a
//                                                          key from the GM key (relaylog.js)
// The room's id and the key that seals its messages both come from the night's secret, which only
// travels in the QR code. When the hour is up the rules lock the room; "End" deletes it, and a room
// that was never ended is deleted at the GM's next Start or reload (cloud-config.js gmRooms).
//
// The free Firebase plan counts every byte downloaded, so writes don't echo their data back
// (relay.js) and messages are gzipped before they're sealed (seal.js).

import { createRelay, relayChanges } from './relay.js';
import { nightKeys, sealMessage, openMessage, newKey } from './seal.js';
import { LIVE_BEACON_ROOM, generateRoomCode, roomCodeKeys, sealRoomCodePayload } from './roomcode.js';
import { relayConfig, nightSecret, forgetNight, gmRooms, setGmRooms, expiredRooms } from './cloud-config.js';
import { loadPictures, SEALED } from './vault.js';
import { log, setLogSink } from './log.js';
import { chunkEntries, oldLogIds } from './relaylog.js';

const HOUR = 3600e3;
const MAX = 6 * HOUR; // the rules' limit
const GM_NIGHT = 'crawl-night-gm';
const EV_KEEP = 40;

/** Players, TV, table: follow the room, open each message, send moves up. */
function joinNight({ role, me, receive, setStatus, noteSend }) {
  const relay = createRelay(relayConfig());
  const secret = nightSecret();
  let keys = null;
  let chain = Promise.resolve();
  const seen = new Set();
  let greeted = false;
  const ready = nightKeys(secret).then((k) => { keys = k; return k; });

  const deliver = (c) => {
    chain = chain.then(async () => {
      let msg;
      try { msg = await openMessage(keys.msgKey, c); } catch { log('net-garbled', { size: c.length }, 'warn'); return; }
      // the pictures come before the first screen that shows them
      if (msg?.type === 'view' && msg.view?.assetBase === SEALED && msg.view.sealKey) {
        await loadPictures(msg.view.sealKey).catch((e) => log('pictures', { error: e.message }, 'warn'));
      }
      receive(msg);
    });
  };
  const send = async (msg) => {
    noteSend(msg);
    const k = keys || (await ready);
    try {
      await relay.post(`rooms/${k.room}/up`, { c: await sealMessage(k.msgKey, msg) });
      return true;
    } catch (e) {
      log('send-failed', { type: msg?.type, action: msg?.action?.type, error: e.message }, 'warn');
      if (e.status === 401 || e.status === 403) nightOver();
      throw e;
    }
  };
  ready.then((k) => {
    // this screen's debug log goes up to the GM console, which keeps the night's log. Never logged
    // itself (that would loop); a failed send keeps the entries for the next try.
    setLogSink(async (entries) => {
      if (over) return;
      for (const part of chunkEntries(entries)) await relay.post(`rooms/${k.room}/up`, { c: await sealMessage(k.msgKey, { type: 'log', entries: part }) });
    });
    relay.listen(`rooms/${k.room}/pub`, {
      onEvent: (kind, { path, data }) => {
        for (const ch of relayChanges(kind, path, data)) {
          if (ch.gone) { nightOver(); return; }
          if (ch.key !== 'view') {
            if (seen.has(ch.key)) continue;
            seen.add(ch.key);
            if (ch.initial) continue; // an old effect from before this screen connected
          }
          deliver(ch.c);
        }
        if (kind === 'put' && path === '/' && !greeted) { greeted = true; send({ type: 'hello', role, dev: me }).catch(() => {}); }
      },
      onState: (s) => { if (s === 'closed') nightOver(); else setStatus(s); },
    });
  });
  return { send, mode: 'cloud' };
}

let over = false;
/** The room is gone or locked: say so (and forget its secret) instead of a screen that never updates. */
export function nightOver() {
  if (over) return;
  over = true;
  forgetNight();
  log('night-over', {});
  const main = document.createElement('main');
  main.className = 'card offline-note';
  const title = document.createElement('h1');
  title.textContent = 'Game night is over';
  const text = document.createElement('p');
  text.textContent = 'This crawl has ended or its time ran out. For a new one, scan the new QR code on the TV.';
  main.append(title, text);
  document.body.replaceChildren(main);
  document.body.className = 'page-offline';
}

/**
 * The GM: opens, extends and ends the night's room; sends the game state and messages sealed;
 * hears players' moves. Before a night is started, sends go nowhere (the console still works).
 */
function hostNight({ receive, setStatus }) {
  const relay = createRelay(relayConfig());
  let night = null; // { secret, room, msgKey, expires }
  let stopUp = null;
  let endTimer = null;
  const listeners = new Set();
  const changed = () => { for (const f of listeners) f(api.status()); };
  const evIds = [];
  let viewWanted = null; // the newest view not yet sent (older ones are skipped)
  let line = Promise.resolve(); // sends go one at a time, in order

  const save = () => { try { if (night) localStorage.setItem(GM_NIGHT, JSON.stringify({ secret: night.secret, expires: night.expires, code: night.code || '', codeRoom: night.codeRoom || '' })); else localStorage.removeItem(GM_NIGHT); } catch { /* */ } };
  const path = (p) => `rooms/${night.room}/${p}`;

  function queue(job) {
    const run = line.then(job);
    line = run.catch(() => {});
    return run;
  }

  async function send(msg) {
    if (!night || night.expires <= Date.now()) return false;
    if (msg?.type === 'view') {
      const first = !viewWanted;
      viewWanted = msg;
      if (!first) return true;
      return queue(async () => {
        const m = viewWanted;
        viewWanted = null;
        if (!night) return false;
        await relay.put(path('pub/view'), { c: await sealMessage(night.msgKey, m) });
        return true;
      });
    }
    return queue(async () => {
      if (!night) return false;
      const r = await relay.post(path('pub/ev'), { c: await sealMessage(night.msgKey, msg) });
      if (r?.name) evIds.push(r.name);
      if (evIds.length > EV_KEEP) {
        const old = evIds.splice(0, evIds.length - EV_KEEP);
        await relay.patch(path('pub/ev'), Object.fromEntries(old.map((id) => [id, null]))).catch(() => {});
      }
      return true;
    });
  }

  function hearMoves() {
    stopUp?.();
    const done = new Set();
    let chain = Promise.resolve();
    const msgKey = night.msgKey;
    stopUp = relay.listen(path('up'), {
      onEvent: (kind, { path: p, data }) => {
        const fresh = relayChanges(kind, p, data, { flat: true }).filter((ch) => !ch.gone && !done.has(ch.key));
        for (const ch of fresh) done.add(ch.key);
        if (!fresh.length) return;
        chain = chain.then(async () => {
          for (const ch of fresh) {
            try { receive(await openMessage(msgKey, ch.c)); } catch { log('net-garbled', { size: ch.c.length }, 'warn'); }
          }
          // handled: clear them off the relay
          if (night) await relay.patch(path('up'), Object.fromEntries(fresh.map((ch) => [ch.key, null]))).catch(() => {});
        });
      },
      onState: (s) => { setStatus(s === 'closed' ? 'offline' : s); if (s === 'closed') changed(); },
    });
  }

  const remember = (room, expires) => setGmRooms([{ room, expires }, ...gmRooms().filter((r) => r.room !== room)]);
  const forget = (room) => setGmRooms(gmRooms().filter((r) => r.room !== room));

  /** Delete the rooms this browser opened whose time is up (never ended). Never throws. */
  async function clearOldRooms() {
    const { drop, live } = expiredRooms(gmRooms());
    if (!drop.length) return;
    const retry = [];
    for (const r of drop) {
      try {
        await relay.remove(`rooms/${r.room}`);
        log('old-room', { cleared: true });
      } catch {
        // Not signed in yet, offline, or already gone (the rules say no to all three alike): try
        // again next time, for a week.
        if (Date.now() - r.expires < 7 * 86400e3) retry.push(r);
      }
    }
    setGmRooms([...live, ...retry]);
  }

  function armTimer() {
    clearTimeout(endTimer);
    if (!night) return;
    endTimer = setTimeout(() => { stopUp?.(); stopUp = null; setStatus('offline'); changed(); }, Math.max(0, night.expires - Date.now()) + 500);
  }

  async function publishCodeAndBeacon({ secret, expires, code }) {
    let codeRoom = '';
    if (code) {
      try {
        const ck = await roomCodeKeys(code);
        codeRoom = ck.room;
        await relay.put(`rooms/${codeRoom}/meta`, { gm: relay.uid, expires });
        await relay.put(`rooms/${codeRoom}/pub/view`, { c: await sealRoomCodePayload(ck.msgKey, { secret, expires }) });
        remember(codeRoom, expires);
      } catch (e) {
        log('room-code', { error: e?.message || String(e) }, 'warn');
        codeRoom = '';
      }
    }
    try {
      await relay.put(`rooms/${LIVE_BEACON_ROOM}/meta`, { gm: relay.uid, expires });
      await relay.put(`rooms/${LIVE_BEACON_ROOM}/pub/view`, { c: JSON.stringify({ live: true, expires }) });
      remember(LIVE_BEACON_ROOM, expires);
    } catch (e) {
      log('live-beacon', { error: e?.message || String(e) }, 'warn');
    }
    return codeRoom;
  }

  async function use(secret, expires, { code = '', codeRoom = '' } = {}) {
    const k = await nightKeys(secret);
    night = { secret, room: k.room, msgKey: k.msgKey, expires, code, codeRoom };
    save();
    hearMoves();
    armTimer();
    changed();
  }

  const api = {
    /** Clear log pieces left at logs/<box> longer than LOG_KEEP_DAYS. Returns how many. */
    async pruneLogs(box) {
      const old = oldLogIds(await relay.keys(`logs/${box}`));
      if (old.length) {
        await relay.patch(`logs/${box}`, Object.fromEntries(old.map((id) => [id, null])));
        log('old-logs', { cleared: old.length });
      }
      return old.length;
    },
    /** Leave a sealed piece of the night's log on the relay, at logs/<box> (nightlog.js). */
    async keepLog(box, c) {
      await relay.signIn();
      return relay.post(`logs/${box}`, { c });
    },
    /** Tell the relay the GM's Firebase web key (from the sealed GM list). */
    setApiKey: (k) => relay.setApiKey(k),
    onChange: (f) => { listeners.add(f); return () => listeners.delete(f); },
    status: () => ({
      live: !!night && night.expires > Date.now(),
      expires: night?.expires || 0,
      uid: relay.uid,
      code: night?.code || '',
      joinUrl: night ? linkFor('play.html', night.secret) : '',
      tvUrl: night ? linkFor('tv.html', night.secret) : '',
    }),
    /** Open tonight's room for an hour. Throws { code: 'not-gm', uid } until this browser is on the GM list. */
    async start() {
      await relay.signIn();
      const listed = await relay.get(`gms/${relay.uid}`).catch(() => null);
      if (listed !== true) throw Object.assign(new Error('This browser isn’t on the GM list yet.'), { code: 'not-gm', uid: relay.uid });
      if (night) await api.end().catch(() => {});
      await clearOldRooms();
      const secret = newKey(16);
      const code = generateRoomCode();
      const { room } = await nightKeys(secret);
      const expires = Date.now() + HOUR;
      await relay.put(`rooms/${room}/meta`, { gm: relay.uid, expires });
      remember(room, expires);
      const codeRoom = await publishCodeAndBeacon({ secret, expires, code });
      evIds.length = 0;
      await use(secret, expires, { code, codeRoom });
      setStatus('online');
      log('night', { started: true, hasCode: !!codeRoom });
    },
    /** One more hour (never more than six hours from now: the rules' limit). */
    async extend() {
      if (!night) return;
      const expires = Math.min(Math.max(night.expires, Date.now()) + HOUR, Date.now() + MAX - 60e3);
      await relay.put(path('meta/expires'), expires);
      night.expires = expires;
      remember(night.room, expires);
      if (night.codeRoom && night.code) {
        try {
          const ck = await roomCodeKeys(night.code);
          await relay.put(`rooms/${night.codeRoom}/meta/expires`, expires);
          await relay.put(`rooms/${night.codeRoom}/pub/view`, { c: await sealRoomCodePayload(ck.msgKey, { secret: night.secret, expires }) });
          remember(night.codeRoom, expires);
        } catch (e) { log('room-code-extend', { error: e?.message || String(e) }, 'warn'); }
      }
      try {
        await relay.put(`rooms/${LIVE_BEACON_ROOM}/meta/expires`, expires);
        await relay.put(`rooms/${LIVE_BEACON_ROOM}/pub/view`, { c: JSON.stringify({ live: true, expires }) });
        remember(LIVE_BEACON_ROOM, expires);
      } catch (e) { log('live-beacon-extend', { error: e?.message || String(e) }, 'warn'); }
      save();
      if (!stopUp) hearMoves();
      armTimer();
      setStatus('online');
      changed();
    },
    /** Lock the room now and delete it: every screen shows "game night is over". */
    async end() {
      if (!night) return;
      const n = night;
      const past = Date.now() - 1000;
      try {
        await relay.put(`rooms/${n.room}/meta/expires`, past);
        await relay.remove(`rooms/${n.room}`);
        forget(n.room);
        if (n.codeRoom) {
          await relay.put(`rooms/${n.codeRoom}/meta/expires`, past).catch(() => {});
          await relay.remove(`rooms/${n.codeRoom}`).catch(() => {});
          forget(n.codeRoom);
        }
        await relay.put(`rooms/${LIVE_BEACON_ROOM}/meta/expires`, past).catch(() => {});
        await relay.remove(`rooms/${LIVE_BEACON_ROOM}`).catch(() => {});
        forget(LIVE_BEACON_ROOM);
      } finally {
        stopUp?.();
        stopUp = null;
        night = null;
        save();
        clearTimeout(endTimer);
        setStatus('offline');
        changed();
        log('night', { ended: true });
      }
    },
    /** After a reload: carry on with tonight's room if its time isn't up. */
    async resume() {
      let s = null;
      try { s = JSON.parse(localStorage.getItem(GM_NIGHT) || 'null'); } catch { s = null; }
      if (!s?.secret || !(s.expires > Date.now())) {
        save();
        relay.signIn().then(clearOldRooms).catch(() => {});
        return false;
      }
      await relay.signIn();
      clearOldRooms().catch(() => {});
      const code = s.code || generateRoomCode();
      const codeRoom = s.codeRoom || await publishCodeAndBeacon({ secret: s.secret, expires: s.expires, code });
      await use(s.secret, s.expires, { code, codeRoom });
      setStatus('online');
      return true;
    },
  };
  return { send, mode: 'cloud', night: api };
}

/** A link to one of the screens for tonight: the secret after the "#", which browsers never send. */
function linkFor(page, secret) {
  const u = new URL(page, location.href);
  u.search = location.search; // ?cloud=emu in local tests
  u.hash = `s=${secret}`;
  return u.href;
}

export function cloudConnect(opts) {
  return opts.role === 'gm' ? hostNight(opts) : joinNight(opts);
}
