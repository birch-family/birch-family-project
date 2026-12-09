// Game night from the website (MODE 'cloud', see mode.js): where the relay is, and where this
// browser keeps its keys. Nothing here is secret: the database's rules (crawl/firebase-rules.json)
// decide who may do what, and everything that passes through it is sealed (seal.js). The Firebase
// web key is the GM's alone: it's sealed into the GM's copy of the adventure, not written here.

/** The family's Firebase Realtime Database (the address from the Firebase console). */
export const FIREBASE = { databaseURL: 'https://rpg-gamemaster-default-rtdb.firebaseio.com' };

/** For local tests only (?cloud=emu, on this computer): Firebase's emulators. */
export const EMULATOR = { databaseURL: 'http://127.0.0.1:9411', ns: 'demo-crawl-default-rtdb', authHost: 'http://127.0.0.1:9099', apiKey: 'demo-key' };

const onThisComputer = () => /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

/** True when this copy runs game night through the relay: on the website, or ?cloud locally. */
export const isCloud = () => /\.github\.io$/i.test(location.hostname) || (onThisComputer() && new URLSearchParams(location.search).has('cloud'));

export const relayConfig = () => (onThisComputer() && new URLSearchParams(location.search).get('cloud') === 'emu' ? EMULATOR : FIREBASE);

const GM_KEY = 'crawl-seal-gm';
const NIGHT = 'crawl-night';
const fromHash = (name) => new RegExp(`[#&]${name}=([\\w-]+)`).exec(location.hash)?.[1] || '';
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private browsing */ } };
const kept = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };

/**
 * Take the key out of the address (gm.html#gm=… or play.html#s=…) into this browser's storage, and
 * off the address bar, so it isn't in a screenshot or the history list.
 */
export function takeKeysFromAddress() {
  const gm = fromHash('gm');
  const s = fromHash('s');
  if (gm) keep(GM_KEY, gm);
  if (s) keep(NIGHT, s);
  if (gm || s) history.replaceState(null, '', location.pathname + location.search);
}

/** The GM's key to the sealed adventure (from the GM link), or ''. */
export const gmSealKey = () => kept(GM_KEY);
export const forgetGmSealKey = () => { try { localStorage.removeItem(GM_KEY); } catch { /* */ } };
/** Tonight's secret (from the QR code), or ''. */
export const nightSecret = () => kept(NIGHT);
export const forgetNight = () => { try { localStorage.removeItem(NIGHT); } catch { /* */ } };
