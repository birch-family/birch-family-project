#!/usr/bin/env node
// Checks crawl/firebase-rules.json against Firebase's own emulator: who may read and write what,
// and that a room locks for everyone (but its GM) when its time is up. Not part of check.mjs (it
// needs Java and firebase-tools); run it after changing the rules:
//
//   npx firebase-tools emulators:start --only database --project demo-crawl   (with firebase.json
//   pointing "database.rules" at crawl/firebase-rules.json), then:
//   node crawl/tools/test-firebase-rules.mjs [http://127.0.0.1:9000]

const base = process.argv[2] || 'http://127.0.0.1:9000';
const ns = 'demo-crawl-default-rtdb';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
// the emulator accepts unsigned tokens: { sub } is who's asking
const token = (uid) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, aud: 'demo-crawl', iss: 'https://securetoken.google.com/demo-crawl', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: 'anonymous', identities: {} } })}.`;
async function call(who, method, path, body) {
  // a user's token goes in ?auth= (as the app sends it); "Authorization: Bearer" is the admin's way in
  const admin = who === 'admin' ? { authorization: 'Bearer owner' } : {};
  const q = who && who !== 'admin' ? `&auth=${token(who)}` : '';
  const r = await fetch(`${base}/${path}.json?ns=${ns}${q}`, { method, headers: { 'content-type': 'application/json', ...admin }, body: body === undefined ? undefined : JSON.stringify(body) });
  return r.status;
}
let fails = 0;
const expect = async (what, want, p) => {
  const got = await p;
  const ok = want === 'ok' ? got === 200 : got === 401 || got === 403;
  if (!ok) fails += 1;
  console.log(`${ok ? '✓' : '✗'} ${what}: ${got}`);
};
const room = 'r'.repeat(22);
const hour = Date.now() + 3600e3;
await call('admin', 'DELETE', '');
await call('admin', 'PUT', 'gms/gm1', true);
await call('admin', 'PUT', 'gms/gm2', true);

await expect('nobody reads the room list', 'no', call(null, 'GET', 'rooms'));
await expect('nobody reads the GM list', 'no', call('p1', 'GET', 'gms'));
await expect('a stranger can’t open a room', 'no', call('stranger', 'PUT', `rooms/${room}/meta`, { gm: 'stranger', expires: hour }));
await expect('the GM can’t open a room for more than 6 hours', 'no', call('gm1', 'PUT', `rooms/${room}/meta`, { gm: 'gm1', expires: Date.now() + 7 * 3600e3 }));
await expect('a short room id is refused', 'no', call('gm1', 'PUT', 'rooms/short/meta', { gm: 'gm1', expires: hour }));
await expect('the GM opens a room for an hour', 'ok', call('gm1', 'PUT', `rooms/${room}/meta`, { gm: 'gm1', expires: hour }));
await expect('another GM can’t take it over', 'no', call('gm2', 'PUT', `rooms/${room}/meta`, { gm: 'gm2', expires: hour }));
await expect('the GM sends the game state', 'ok', call('gm1', 'PUT', `rooms/${room}/pub/view`, { c: 'sealed' }));
await expect('the GM sends a message', 'ok', call('gm1', 'POST', `rooms/${room}/pub/ev`, { c: 'sealed' }));
await expect('nothing else goes in pub', 'no', call('gm1', 'PUT', `rooms/${room}/pub/junk`, { c: 'x' }));
await expect('nothing else goes in the room', 'no', call('gm1', 'PUT', `rooms/${room}/junk`, { c: 'x' }));
await expect('a player (no account needed) reads the game', 'ok', call(null, 'GET', `rooms/${room}/pub`));
await expect('a player can’t read who the GM is', 'no', call(null, 'GET', `rooms/${room}/meta`));
await expect('the GM reads the room', 'ok', call('gm1', 'GET', `rooms/${room}/meta`));
await expect('a player can’t send game state', 'no', call('p1', 'PUT', `rooms/${room}/pub/view`, { c: 'forged' }));
await expect('a player sends a move', 'ok', call(null, 'PUT', `rooms/${room}/up/m1`, { c: 'sealed' }));
await expect('a player sends a move (the app’s way)', 'ok', call(null, 'POST', `rooms/${room}/up`, { c: 'sealed' }));
await expect('a player can’t overwrite a move', 'no', call(null, 'PUT', `rooms/${room}/up/m1`, { c: 'forged' }));
await expect('a player can’t read others’ moves', 'no', call(null, 'GET', `rooms/${room}/up`));
await expect('a move can’t be huge', 'no', call('p1', 'PUT', `rooms/${room}/up/m2`, { c: 'x'.repeat(30000) }));
await expect('the GM reads the moves', 'ok', call('gm1', 'GET', `rooms/${room}/up`));
await expect('the GM clears old moves', 'ok', call('gm1', 'DELETE', `rooms/${room}/up/m1`));
await expect('a player can’t delete the room', 'no', call(null, 'DELETE', `rooms/${room}`));
// time's up
await expect('the GM ends the hour', 'ok', call('gm1', 'PUT', `rooms/${room}/meta/expires`, Date.now() - 1000));
await expect('after the hour a player can’t read the game', 'no', call(null, 'GET', `rooms/${room}/pub`));
await expect('after the hour a player can’t send a move', 'no', call(null, 'POST', `rooms/${room}/up`, { c: 'sealed' }));
await expect('after the hour the room can’t carry new state', 'no', call('gm2', 'PUT', `rooms/${room}/pub/view`, { c: 'x' }));
await expect('the GM deletes the room', 'ok', call('gm1', 'DELETE', `rooms/${room}`));
// the night's debug log: sealed pieces under a box named from the GM key (relaylog.js)
const box = 'b'.repeat(24);
await expect('nobody lists the log boxes', 'no', call(null, 'GET', 'logs'));
await expect('a stranger can’t leave a log', 'no', call('stranger', 'POST', `logs/${box}`, { c: 'sealed' }));
await expect('nobody without an account can leave a log', 'no', call(null, 'POST', `logs/${box}`, { c: 'sealed' }));
await expect('a short box name is refused', 'no', call('gm1', 'POST', 'logs/short', { c: 'sealed' }));
await expect('the GM leaves a piece of the log', 'ok', call('gm1', 'PUT', `logs/${box}/p1`, { c: 'sealed' }));
await expect('the GM leaves another (the app’s way)', 'ok', call('gm1', 'POST', `logs/${box}`, { c: 'sealed' }));
await expect('a log piece needs its text', 'no', call('gm1', 'PUT', `logs/${box}/p2`, { other: 1 }));
await expect('a log piece can’t be overwritten', 'no', call('gm1', 'PUT', `logs/${box}/p1`, { c: 'forged' }));
await expect('a stranger can’t overwrite a piece', 'no', call('stranger', 'PUT', `logs/${box}/p1`, { c: 'forged' }));
await expect('whoever knows the box reads it (it’s sealed)', 'ok', call(null, 'GET', `logs/${box}`));
await expect('nobody replaces the whole box', 'no', call(null, 'PUT', `logs/${box}`, { x: { c: 'junk' } }));
await expect('whoever knows the box clears a piece', 'ok', call(null, 'DELETE', `logs/${box}/p1`));
await expect('the GM leaves a third', 'ok', call('gm1', 'PUT', `logs/${box}/p3`, { c: 'sealed' }));
await expect('fetch clears what it took (the app’s way, even one already gone)', 'ok', call(null, 'PATCH', `logs/${box}`, { p3: null, p1: null }));
await expect('clearing can’t sneak a piece in', 'no', call(null, 'PATCH', `logs/${box}`, { p9: { c: 'junk' } }));
console.log(fails ? `\n${fails} rule check(s) failed` : '\nAll rule checks passed');
process.exit(fails ? 1 : 0);
