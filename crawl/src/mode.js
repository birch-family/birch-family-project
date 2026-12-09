// Which way this copy of the app runs. crawl/server.mjs (on the GM's Mac) serves its own version of
// this file that says 'party'. This copy says 'demo': the made-up sample adventure, every screen in
// one browser, for local previews and tests (python3 -m http.server, scripts/smoke.mjs).
//
// The game isn't offered on the public website: on GitHub Pages every page shows a short note
// instead, and this module never finishes loading, so none of the app's code starts there.
export const MODE = 'demo';
// How screens hear each other in party mode: 'events' (a live connection) or, through the web
// tunnel, 'poll' (asking; see net.js). The server's copy of this file says which.
export const TRANSPORT = 'events';

if (/\.github\.io$/i.test(location.hostname)) {
  document.title = 'Crawl Night';
  const main = document.createElement('main');
  main.className = 'card offline-note';
  const title = document.createElement('h1');
  title.textContent = 'Crawl Night';
  const text = document.createElement('p');
  text.textContent = "This app runs from the Game Master's Mac on game night, not from this website.";
  main.append(title, text);
  document.body.replaceChildren(main);
  document.body.className = 'page-offline';
  await new Promise(() => {}); // hold every page's code here
}
