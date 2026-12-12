// Exposes pure ES module Zone Control helpers to classic scripts (game.js, ai.js).
import * as ZONES from './zones-core.js';

window.NERF = window.NERF || {};
window.NERF.ZONES = ZONES;
