import { MODE } from './mode.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';

const pill = document.getElementById('modePill');
const note = document.getElementById('modeNote');
if (MODE === 'party') {
  pill.textContent = 'Party mode';
  pill.classList.add('ok');
  note.hidden = true;
  // In party mode the hub isn't served, so the back link would go nowhere.
  document.getElementById('hubLink').hidden = true;
}

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('.roles a, .home-top a:not([hidden])')),
  getInitialItem: (items) => items[0] || null,
});
