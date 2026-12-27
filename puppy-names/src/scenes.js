// Lays the whole Couch Show out as one list of scenes, so Back, Next and auto-play all move the
// same way. Pure data: no DOM, no timers.

import { clipGroup } from './pacing.js';

export const ACT_LABELS = { 1: 'Act 1 · Clues', 2: 'Act 2 · Names', 3: 'Act 3 · Connections' };

/**
 * `photos` hands out pictures: next(mood) → photo. A connection in Act 3 reuses the photo from its
 * Act 1 clue, and a repeated name brings back the same puppy, so the pictures tell the story too.
 */
export function buildScenes(plan, photos) {
  const scenes = [];
  const [welcome, ...clues] = plan.clueSlides;
  const cluePhotos = new Map();

  scenes.push({ type: 'welcome', act: 1, kicker: welcome.kicker, title: welcome.title, line: welcome.narration, photo: photos.next('together') });
  for (const clue of clues) {
    const photo = photos.next(clue.photoMood);
    cluePhotos.set(clue.connectionId, photo);
    scenes.push({
      type: 'clue', act: 1, kicker: clue.kicker, title: clue.title, line: clue.narration,
      question: clue.couchQuestion, count: clue.mysteryCount, emoji: clue.emoji, bridgeLabel: clue.bridgeLabel, photo,
    });
  }
  scenes.push({ type: 'intermission', act: 1, kicker: 'A Little Break', title: 'Ready to Hear the Names?', line: plan.intermissionPrompt, photo: photos.next('sleepy') });

  scenes.push({ type: 'names-intro', act: 2, kicker: 'Act Two · The Names', title: 'One at a Time', line: plan.paradeIntro, photo: photos.next('curious') });
  const namePhotos = new Map();
  plan.paradeDeck.forEach((item, i) => {
    const key = item.name.toLowerCase();
    if (!namePhotos.has(key)) namePhotos.set(key, photos.next());
    scenes.push({
      type: 'name', act: 2, name: item.name, occurrence: item.occurrence, number: i + 1, total: plan.paradeDeck.length,
      group: clipGroup(plan.paradeDeck, i), photo: namePhotos.get(key),
    });
  });
  scenes.push({ type: 'names-wall', act: 2, kicker: 'All Together', title: `All ${plan.totalEntries} Names`, line: plan.paradeOutro, deck: plan.paradeDeck, photo: photos.next('together') });

  plan.connections.forEach((connection, i) => {
    scenes.push({
      type: 'connection', act: 3, index: i, kicker: `Connection ${i + 1} of ${plan.connections.length}`, title: connection.bridgeLabel,
      line: connection.walkthroughNarration, connection, photo: cluePhotos.get(connection.id) || photos.next(connection.photoMood),
    });
  });
  scenes.push({ type: 'finale', act: 3, kicker: 'Goodnight', title: 'One of These Is Hers', line: plan.finaleNarration, photo: photos.next('sleepy') });
  return scenes;
}

/** Scenes that stay up until someone taps, however long the family talks. */
export const WAITS_FOR_TAP = new Set(['intermission', 'names-wall', 'finale']);
