// The Couch Show's photographs: real golden retrievers, openly licensed (credits in
// photos/CREDITS.md). `focus` is where the face is, in percent, so any crop keeps it in view.

export const PHOTO_MOODS = ['playful', 'sleepy', 'outdoors', 'curious', 'together', 'cozy'];

export const PHOTOS = [
  { file: 'paws-on-table', focus: [47, 38], moods: ['curious'], alt: 'A golden retriever puppy resting both front paws in front of it' },
  { file: 'four-in-a-row', focus: [45, 58], moods: ['together', 'sleepy'], alt: 'Four golden puppies lined up on a flowered cushion' },
  { file: 'blue-towel', focus: [38, 45], moods: ['cozy', 'curious'], alt: 'A small pale golden puppy on a blue towel' },
  { file: 'rolling-over', focus: [38, 60], moods: ['playful', 'outdoors'], alt: 'A white golden puppy rolling over in the grass' },
  { file: 'mossy-rock', focus: [58, 35], moods: ['outdoors', 'curious'], alt: 'A cream golden puppy leaning on a mossy rock' },
  { file: 'white-blanket', focus: [40, 38], moods: ['cozy', 'sleepy'], alt: 'A cream golden puppy tucked into a white blanket' },
  { file: 'full-gallop', focus: [55, 24], moods: ['playful', 'outdoors'], alt: 'A young golden running flat out across a lawn' },
  { file: 'over-the-fence', focus: [50, 42], moods: ['curious'], alt: 'A golden puppy peeking over a wooden rail' },
  { file: 'newborn-nap', focus: [42, 60], moods: ['sleepy', 'cozy'], alt: 'A tiny newborn golden puppy asleep on a white blanket' },
  { file: 'halloween-spider', focus: [45, 30], moods: ['playful'], alt: 'A golden puppy proudly carrying a toy spider' },
  { file: 'first-day-home', focus: [60, 40], moods: ['cozy', 'curious'], alt: 'A golden puppy sitting on a kitchen floor on its first day home' },
  { file: 'at-the-pond', focus: [50, 45], moods: ['together', 'outdoors'], alt: 'A litter of golden puppies drinking from a pond' },
  { file: 'looking-down', focus: [62, 45], moods: ['sleepy', 'cozy'], alt: 'A golden puppy looking down in warm light' },
  { file: 'long-grass', focus: [52, 38], moods: ['outdoors'], alt: 'A golden puppy lying in long grass in the evening' },
  { file: 'first-snow', focus: [42, 30], moods: ['playful', 'outdoors'], alt: 'A young golden lying in the snow' },
  { file: 'striped-armchair', focus: [60, 38], moods: ['cozy'], alt: 'A golden puppy sitting in a striped armchair' },
  { file: 'big-smile', focus: [58, 42], moods: ['together', 'outdoors'], alt: 'A smiling golden retriever lying on a lawn' },
  { file: 'on-a-shoulder', focus: [52, 35], moods: ['together', 'curious'], alt: 'A pale golden puppy beside someone it trusts' },
  { file: 'front-step', focus: [50, 38], moods: ['cozy', 'together'], alt: 'A golden retriever waiting on the front step' },
  { file: 'forest-steps', focus: [68, 35], moods: ['outdoors'], alt: 'A golden retriever resting on forest steps' },
  { file: 'summer-grass', focus: [45, 42], moods: ['playful', 'outdoors'], alt: 'A happy golden retriever in summer grass' },
  { file: 'evening-portrait', focus: [65, 45], moods: ['sleepy', 'curious'], alt: 'A dark golden retriever looking straight at the camera' },
].map((p) => ({ ...p, src: new URL(`../photos/${p.file}.webp`, import.meta.url).href }));

/** How many of the longest-rested photos to choose between once every photo has been seen. */
const RESTED_CHOICE = 12;

/**
 * Deals out photos so none comes back until every other one has had a turn. Photos this device has
 * not seen go first (`seen` lists the others, oldest first), so a second show brings new dogs too.
 * `next(mood)` prefers one that suits the mood.
 */
export function createPhotoDeck({ photos = PHOTOS, seen = [], random = Math.random } = {}) {
  const lastSeen = (p) => seen.lastIndexOf(p.file);
  const unseen = photos.filter((p) => lastSeen(p) < 0);
  for (let i = unseen.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [unseen[i], unseen[j]] = [unseen[j], unseen[i]];
  }
  const rested = photos.filter((p) => lastSeen(p) >= 0).sort((a, b) => lastSeen(a) - lastSeen(b));
  const dealt = [];
  return {
    next(mood) {
      if (!unseen.length && !rested.length) rested.push(...dealt.splice(0));
      const from = unseen.length ? unseen : rested;
      const choice = from === unseen ? unseen : rested.slice(0, RESTED_CHOICE);
      const pick = choice.find((p) => p.moods.includes(mood)) || choice[0];
      from.splice(from.indexOf(pick), 1);
      dealt.push(pick);
      return pick;
    },
  };
}

// ---- Which photos this device has already shown, oldest first
const SEEN_KEY = 'puppy-names-seen-photos';

export function loadSeenPhotos() {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((f) => typeof f === 'string') : [];
  } catch {
    return [];
  }
}

export function markPhotoSeen(photo) {
  try {
    const files = [...loadSeenPhotos().filter((f) => f !== photo.file), photo.file];
    localStorage.setItem(SEEN_KEY, JSON.stringify(files.slice(-PHOTOS.length)));
  } catch { /* private browsing: the next show just shuffles from scratch */ }
}
