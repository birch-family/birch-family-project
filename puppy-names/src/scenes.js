// Lays the whole Couch Show out as one list of scenes, so Back, Next and auto-play all move the
// same way. Pure data: no DOM, no timers.

import { clipGroup } from './pacing.js';

export const ACT_LABELS = { 1: 'Act 1 · Clues', 2: 'Act 2 · Names', 3: 'Act 3 · Connections' };

/**
 * `photos` hands out pictures: next(mood) → photo. Every scene gets one of its own, so no dog comes
 * around twice in a show.
 */
export function buildScenes(plan, photos) {
  const scenes = [];
  const [welcome, ...clues] = plan.clueSlides;

  scenes.push({ type: 'welcome', act: 1, kicker: welcome.kicker, title: welcome.title, line: welcome.narration, photo: photos.next('together') });
  for (const clue of clues) {
    scenes.push({
      type: 'clue', act: 1, kicker: clue.kicker, title: clue.title, line: clue.narration,
      question: clue.couchQuestion, count: clue.mysteryCount, emoji: clue.emoji, bridgeLabel: clue.bridgeLabel, photo: photos.next(clue.photoMood),
    });
  }
  scenes.push({ type: 'intermission', act: 1, kicker: 'A Little Break', title: 'Ready to Hear the Names?', line: plan.intermissionPrompt, photo: photos.next('sleepy') });

  scenes.push({ type: 'names-intro', act: 2, kicker: 'Act Two · The Names', title: 'One at a Time', line: plan.paradeIntro, photo: photos.next('curious') });
  plan.paradeDeck.forEach((item, i) => {
    scenes.push({
      type: 'name', act: 2, name: item.name, occurrence: item.occurrence, number: i + 1, total: plan.paradeDeck.length,
      group: clipGroup(plan.paradeDeck, i), photo: photos.next(),
    });
  });
  scenes.push({ type: 'names-wall', act: 2, kicker: 'All Together', title: `All ${plan.totalEntries} Names`, line: plan.paradeOutro, deck: plan.paradeDeck, photo: photos.next('together') });

  plan.connections.forEach((connection, i) => {
    scenes.push({
      type: 'connection', act: 3, index: i, kicker: `Connection ${i + 1} of ${plan.connections.length}`, title: connection.bridgeLabel,
      line: connection.walkthroughNarration, connection, photo: photos.next(connection.photoMood),
    });
  });
  scenes.push({ type: 'finale', act: 3, kicker: 'Goodnight', title: 'One of These Is Hers', line: plan.finaleNarration, photo: photos.next('sleepy') });
  return scenes;
}

/** Scenes that stay up until someone taps, however long the family talks. */
export const WAITS_FOR_TAP = new Set(['intermission', 'names-wall', 'finale']);
