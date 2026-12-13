// Exposes pure ES module Zone Control helpers and master repo version to classic scripts (game.js, ai.js).
import * as ZONES from './zones-core.js';
import { REPO_VERSION, applyVersionPills } from '../../shared/version.js';

window.NERF = window.NERF || {};
window.NERF.ZONES = ZONES;
window.NERF.VERSION = REPO_VERSION;
applyVersionPills();
