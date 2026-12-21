import { MODE } from './mode.js';
import { FIREBASE } from './cloud-config.js';
import { normalizeRoomCode, isValidRoomCode, redeemRoomCode, joinUrlForRole } from './roomcode.js';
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

const codeCard = document.getElementById('homeCodeCard');
const codeForm = document.getElementById('homeCodeForm');
const codeInput = document.getElementById('homeCodeInput');
const codeSubmit = document.getElementById('homeCodeSubmit');
const codeErr = document.getElementById('homeCodeErr');
const codeRoles = document.getElementById('homeCodeRoles');
if (codeCard && MODE === 'cloud') codeCard.hidden = false;
if (codeInput) {
  codeInput.addEventListener('input', () => {
    const clean = normalizeRoomCode(codeInput.value);
    if (codeInput.value !== clean) codeInput.value = clean;
    if (codeErr) codeErr.hidden = true;
  });
}
if (codeForm) {
  codeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = normalizeRoomCode(codeInput?.value || '');
    if (!isValidRoomCode(code)) {
      if (codeErr) { codeErr.textContent = 'Enter a 4-character code (A–Z and 2–9).'; codeErr.hidden = false; }
      return;
    }
    if (codeSubmit) { codeSubmit.disabled = true; codeSubmit.textContent = '…'; }
    try {
      const r = await redeemRoomCode(code, FIREBASE.databaseURL);
      if (r.ok) {
        if (codeErr) codeErr.hidden = true;
        if (r.mode === 'world') {
          location.href = joinUrlForRole('world', r.secret, { basePath: '' });
          return;
        }
        if (codeRoles) codeRoles.hidden = false;
        const setHref = (id, role) => { const el = document.getElementById(id); if (el) el.href = joinUrlForRole(role, r.secret, { basePath: '' }); };
        setHref('homeCodeTv', 'tv');
        setHref('homeCodePlayer', 'player');
        setHref('homeCodeSheet', 'sheet');
        setHref('homeCodePhone', 'phone');
      } else if (codeErr) {
        codeErr.textContent = r.error;
        codeErr.hidden = false;
      }
    } finally {
      if (codeSubmit) { codeSubmit.disabled = false; codeSubmit.textContent = 'Join'; }
    }
  });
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
