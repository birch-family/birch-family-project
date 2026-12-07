import { createGamepadMenuNav } from './shared/gamepad-nav.js';

const padBadge = document.getElementById('hubPadBadge');

createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('main .card-link')),
  wrapRow: true,
  wrapColumn: true,
  onConnectionChange: (info) => {
    if (!padBadge) return;
    if (info) {
      const btnHint = info.isDualSense ? '✕' : 'A';
      padBadge.textContent = `🎮 ${info.isDualSense ? 'PS5' : 'Controller'} · Move & ${btnHint} Open`;
      padBadge.classList.remove('hidden');
    } else {
      padBadge.classList.add('hidden');
    }
  },
});
