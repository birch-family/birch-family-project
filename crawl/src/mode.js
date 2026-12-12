// Which way this copy of the app runs:
//  - 'party': crawl/server.mjs on the GM's Mac serves its own version of this file that says so.
//  - 'cloud': on the website (GitHub Pages). The adventure is sealed (crawl/seal.mjs) and the
//    screens talk through a relay in a room that lasts an hour (cloud.js). Locally, ?cloud=emu runs
//    it against Firebase's emulators, for tests.
//  - 'demo': the made-up sample adventure, every screen in one browser, for local previews and tests
//    (python3 -m http.server, scripts/smoke.mjs).
//
// On the website a page only starts with its key: the GM's from the GM link (crawl/seal.mjs prints
// it), a player's from tonight's QR code. Without one it shows a short note and this module never
// finishes loading, so none of the app's code starts.
import { isCloud, takeKeysFromAddress, gmSealKey, nightSecret } from './cloud-config.js';

export const MODE = isCloud() ? 'cloud' : 'demo';
// How screens hear each other in party mode: 'events' (a live connection) or, through the web
// tunnel, 'poll' (asking; see net.js). The server's copy of this file says which.
export const TRANSPORT = 'events';

if (MODE === 'cloud') {
  takeKeysFromAddress();
  const page = location.pathname.split('/').pop() || 'index.html';
  const gm = page === 'gm.html';
  const home = page === 'index.html';
  const ok = gm ? !!gmSealKey() : home ? !!gmSealKey() : !!nightSecret();
  if (!ok) {
    document.title = 'Crawl Night';
    const main = document.createElement('main');
    main.className = 'card offline-note';
    const title = document.createElement('h1');
    title.textContent = 'Crawl Night';
    const text = document.createElement('p');
    text.textContent = gm
      ? 'This is the Game Master’s screen. Open it with the GM link (crawl/seal.mjs prints it) on the GM’s Mac.'
      : 'This game runs on game night only. To join, scan the QR code on the TV.';
    main.append(title, text);
    document.body.replaceChildren(main);
    document.body.className = 'page-offline';
    await new Promise(() => {}); // hold every page's code here
  }
}
