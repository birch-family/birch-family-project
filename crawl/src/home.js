import { MODE } from './mode.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();

const pill = document.getElementById('modePill');
const note = document.getElementById('modeNote');
if (MODE === 'party') {
  pill.textContent = 'Party mode';
  pill.classList.add('ok');
  note.hidden = true;
}
if (MODE === 'cloud') {
  pill.textContent = 'Website';
  pill.classList.add('ok');
  note.hidden = true;
}

// the campaign this browser hosted last time (gm.js keeps it), marked so it's easy to pick again
let last = null;
try { last = localStorage.getItem('crawl-campaign'); } catch { /* private mode */ }
for (const a of document.querySelectorAll('.campaign')) {
  const on = a.dataset.campaign === (last || '');
  a.classList.toggle('was', on);
  a.querySelector('.last').hidden = !on;
}

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('.join, .campaigns a, .roles a, .home-top a:not([hidden])')),
  getInitialItem: (items) => items[0] || null,
});
