// Sealing (src/seal.js, seal.mjs) and reading the relay's live events (src/relay.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { seal, open, sealJson, openJson, sealedName, newKey, looksLikeKey, nightKeys, sealMessage, openMessage, b64u, unb64u } from '../src/seal.js';
import { relayChanges, createRelay } from '../src/relay.js';
import { sealContent } from '../seal.mjs';

const bytes = (s) => new TextEncoder().encode(s);

test('sealed bytes open with their key, and only with it; a changed byte is caught', async () => {
  const key = newKey();
  assert.ok(looksLikeKey(key) && !looksLikeKey('short') && !looksLikeKey('has spaces in it'));
  const sealed = await seal(key, bytes('the secret room is behind the shelf'));
  assert.equal(sealed.length, 12 + 35 + 16);
  assert.equal(new TextDecoder().decode(await open(key, sealed)), 'the secret room is behind the shelf');
  await assert.rejects(open(newKey(), sealed));
  const bent = sealed.slice();
  bent[20] ^= 1;
  await assert.rejects(open(key, bent));
  assert.notDeepEqual(await seal(key, bytes('same')), await seal(key, bytes('same')), 'a fresh IV each time');
  assert.deepEqual(await openJson(key, await sealJson(key, { a: [1, 2] })), { a: [1, 2] });
  const odd = new Uint8Array([0, 255, 62, 63, 250]);
  assert.deepEqual(unb64u(b64u(odd)), odd);
});

test('sealed file names say nothing, and stay put while the file does', async () => {
  const key = newKey();
  const a = await sealedName(key, 'img/boss.png', bytes('pixels'));
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, await sealedName(key, 'img/boss.png', bytes('pixels')));
  assert.notEqual(a, await sealedName(key, 'img/boss.png', bytes('pixels!')));
  assert.notEqual(a, await sealedName(key, 'img/hero.png', bytes('pixels')));
  assert.notEqual(a, await sealedName(newKey(), 'img/boss.png', bytes('pixels')));
});

test('a night’s secret gives the same room and message key everywhere; another secret, others', async () => {
  const s = newKey(16);
  const one = await nightKeys(s);
  assert.deepEqual(one, await nightKeys(s));
  assert.ok(one.room.length >= 20 && one.room.length <= 64 && /^[\w-]+$/.test(one.room), 'fits the rules’ room id');
  assert.ok(looksLikeKey(one.msgKey));
  const other = await nightKeys(newKey(16));
  assert.notEqual(one.room, other.room);
  assert.notEqual(one.msgKey, other.msgKey);
});

test('messages: small ones plain, big ones zipped, all sealed; a stranger’s key opens none', async () => {
  const { msgKey } = await nightKeys(newKey(16));
  const small = await sealMessage(msgKey, { type: 'hello', dev: 'dev-1' });
  assert.match(small, /^p\.[\w-]+$/);
  assert.deepEqual(await openMessage(msgKey, small), { type: 'hello', dev: 'dev-1' });
  const view = { type: 'view', view: { crawlers: Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, name: 'Crawler', hp: 10 })) } };
  const big = await sealMessage(msgKey, view);
  assert.match(big, /^z\./);
  assert.ok(big.length < JSON.stringify(view).length / 2, 'zipped');
  assert.deepEqual(await openMessage(msgKey, big), view);
  assert.ok(!big.includes('Crawler'));
  await assert.rejects(openMessage((await nightKeys(newKey(16))).msgKey, big));
  await assert.rejects(openMessage(msgKey, 'junk'));
});

test('relay events: the first snapshot, a new view, new messages, a trim, the room deleted', () => {
  assert.deepEqual(relayChanges('put', '/', { view: { c: 'V0' }, ev: { b: { c: 'E2' }, a: { c: 'E1' } } }), [
    { key: 'view', c: 'V0', initial: true }, { key: 'ev/a', c: 'E1', initial: true }, { key: 'ev/b', c: 'E2', initial: true }]);
  assert.deepEqual(relayChanges('put', '/view', { c: 'V1' }), [{ key: 'view', c: 'V1' }]);
  assert.deepEqual(relayChanges('put', '/view/c', 'V2'), [{ key: 'view', c: 'V2' }]);
  assert.deepEqual(relayChanges('put', '/ev/x9', { c: 'E3' }), [{ key: 'ev/x9', c: 'E3' }]);
  assert.deepEqual(relayChanges('patch', '/ev', { a: null, b: null }), [], 'trimming old messages delivers nothing');
  assert.deepEqual(relayChanges('patch', '/', { 'ev/z1': { c: 'E4' }, view: { c: 'V3' } }), [{ key: 'ev/z1', c: 'E4' }, { key: 'view', c: 'V3' }]);
  assert.deepEqual(relayChanges('put', '/', null), [{ gone: true }]);
  assert.deepEqual(relayChanges('put', '/junk', { c: 'x' }), []);
  // the GM's inbox: children are the moves themselves
  assert.deepEqual(relayChanges('put', '/', { m2: { c: 'B' }, m1: { c: 'A' } }, { flat: true }), [{ key: 'm1', c: 'A', initial: true }, { key: 'm2', c: 'B', initial: true }]);
  assert.deepEqual(relayChanges('put', '/m3', { c: 'C' }, { flat: true }), [{ key: 'm3', c: 'C' }]);
  assert.deepEqual(relayChanges('put', '/m3', null, { flat: true }), [], 'a cleared move');
});

test('the relay: players go in without an account; the GM signs in once and is remembered', async () => {
  const calls = [];
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const fetch = async (url, init = {}) => {
    calls.push(`${init.method || 'GET'} ${url}`);
    const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
    if (url.includes('accounts:signUp')) return json({ localId: 'gm-uid', idToken: 'tok1', refreshToken: 'ref1', expiresIn: '3600' });
    if (url.includes('/token?')) return json({ user_id: 'gm-uid', id_token: 'tok2', refresh_token: 'ref2', expires_in: '3600' });
    return json({ name: 'id1' });
  };
  const player = createRelay({ databaseURL: 'https://db.example/' }, { fetch, storage });
  await player.post('rooms/r/up', { c: 'x' });
  assert.equal(calls.at(-1), 'POST https://db.example/rooms/r/up.json');
  const gm = createRelay({ databaseURL: 'https://db.example', apiKey: 'k' }, { fetch, storage });
  await gm.signIn();
  assert.equal(gm.uid, 'gm-uid');
  await gm.put('rooms/r/meta', { gm: gm.uid, expires: 1 });
  assert.equal(calls.at(-1), 'PUT https://db.example/rooms/r/meta.json?auth=tok1&print=silent');
  // a reload: the same GM id, no new account
  const again = createRelay({ databaseURL: 'https://db.example', apiKey: 'k' }, { fetch, storage });
  await again.get('gms/gm-uid');
  assert.equal(again.uid, 'gm-uid');
  assert.equal(calls.filter((c) => c.includes('signUp')).length, 1);
});

test('the relay: writes whose reply is unused ask Firebase not to echo the data back', async () => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push(`${init.method || 'GET'} ${url}`);
    const m = init.method || 'GET';
    if (m === 'POST') return { ok: true, status: 200, json: async () => ({ name: 'id1' }) };
    if (m === 'GET') return { ok: true, status: 200, json: async () => ({ a: true, b: true }) };
    return { ok: true, status: 204, json: async () => { throw new Error('204: no body'); } };
  };
  const relay = createRelay({ databaseURL: 'https://db.example' }, { fetch, storage: null });
  assert.equal(await relay.put('rooms/r/pub/view', { c: 'x' }), null);
  await relay.patch('rooms/r/up', { m1: null });
  await relay.remove('rooms/r');
  assert.deepEqual((await relay.post('rooms/r/pub/ev', { c: 'x' })), { name: 'id1' }, 'POST keeps its reply: the new key');
  assert.deepEqual(await relay.keys('logs/box'), ['a', 'b']);
  assert.deepEqual(calls, [
    'PUT https://db.example/rooms/r/pub/view.json?print=silent',
    'PATCH https://db.example/rooms/r/up.json?print=silent',
    'DELETE https://db.example/rooms/r.json?print=silent',
    'POST https://db.example/rooms/r/pub/ev.json',
    'GET https://db.example/logs/box.json?shallow=true',
  ]);
});

test('seal.mjs: seals a content folder, keeps keys beside it, adds only what changed, opens back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'crawl-seal-'));
  try {
    const content = join(dir, 'content');
    const out = join(dir, 'sealed');
    mkdirSync(join(content, 'img', 'maps'), { recursive: true });
    mkdirSync(join(content, 'audio'));
    writeFileSync(join(content, 'pack.json'), JSON.stringify({ id: 't', title: 'Secret Title' }));
    writeFileSync(join(content, 'img', 'hero.png'), 'png-bytes');
    writeFileSync(join(content, 'img', 'maps', 'cave.webp'), 'webp-bytes');
    writeFileSync(join(content, 'img', '.gitkeep'), '');
    writeFileSync(join(content, 'audio', 'scene-0.wav'), 'wav-bytes');
    const first = await sealContent({ content, out, site: 'https://x/crawl/', quiet: true, firebaseKey: 'web-key' });
    assert.deepEqual([first.pictures, first.clips, first.added], [2, 1, 6]);
    const keys = JSON.parse(readFileSync(join(content, 'crawl-keys.json'), 'utf8'));
    assert.equal(first.link, `https://x/crawl/gm.html#gm=${keys.gm}`);
    const files = readdirSync(out);
    assert.ok(files.every((f) => /^([0-9a-f]{32}|gm|players)\.bin$/.test(f)), files.join());
    for (const f of files) assert.ok(!readFileSync(join(out, f)).includes('Secret'), 'nothing readable');
    const gm = await openJson(keys.gm, readFileSync(join(out, 'gm.bin')));
    assert.equal(gm.players, keys.players);
    assert.deepEqual(gm.firebase, { apiKey: 'web-key' });
    assert.deepEqual(await openJson(keys.gm, readFileSync(join(out, `${gm.pack.f}.bin`))), { id: 't', title: 'Secret Title' });
    assert.deepEqual(Object.keys(gm.audio), ['scene-0.wav']);
    const pl = await openJson(keys.players, readFileSync(join(out, 'players.bin')));
    assert.deepEqual(Object.keys(pl.img), ['img/hero.png', 'img/maps/cave.webp']);
    assert.equal(new TextDecoder().decode(await open(keys.players, readFileSync(join(out, `${pl.img['img/hero.png'].f}.bin`)))), 'png-bytes');
    await assert.rejects(openJson(keys.players, readFileSync(join(out, 'gm.bin'))), 'the players’ key doesn’t open the GM’s list');
    // nothing changed: nothing rewritten
    assert.equal((await sealContent({ content, out, quiet: true })).added, 0);
    // one picture changed: its old copy goes, one new one and the list come in
    writeFileSync(join(content, 'img', 'hero.png'), 'new-png');
    const third = await sealContent({ content, out, quiet: true });
    assert.deepEqual([third.added, third.removed], [2, 1]);
    // new keys: every old file goes
    const fourth = await sealContent({ content, out, quiet: true, newKeys: true });
    assert.equal(fourth.removed, 4); // the four files; the two lists are re-sealed in place
    assert.ok(existsSync(join(out, 'gm.bin')));
    assert.deepEqual(JSON.parse(readFileSync(join(content, 'crawl-keys.json'), 'utf8')).firebase, { apiKey: 'web-key' }, 'new keys keep the web key');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('crawl/sealed/ (published) holds only sealed files: no readable content, no keys', () => {
  const dir = new URL('../sealed/', import.meta.url);
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    assert.match(f, /^([0-9a-f]{32}|gm|players)\.bin$/, `crawl/sealed/${f} isn't a sealed file`);
    const body = readFileSync(new URL(f, dir));
    // a sealed file starts with a random IV, so look for whole signatures, not one byte
    const head = body.subarray(0, 64).toString('latin1');
    let json = false;
    try { JSON.parse(body.toString('utf8')); json = true; } catch { /* not JSON: good */ }
    assert.ok(!json && !/^RIFF|^\x89PNG|^GIF8|^ID3|^\xff\xd8\xff|^\s*<(svg|\?xml|!doctype|html)|^RIFF....WEBP/i.test(head), `crawl/sealed/${f} looks unsealed`);
  }
});
