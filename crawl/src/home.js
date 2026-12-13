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

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('.roles a, .home-top a:not([hidden])')),
  getInitialItem: (items) => items[0] || null,
});
