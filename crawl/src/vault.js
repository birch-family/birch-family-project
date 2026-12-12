// The sealed adventure on the website (crawl/sealed/, made by crawl/seal.mjs): fetch, open, and
// hand the pictures and clips to the page as in-memory (blob:) addresses. Pack paths are looked up
// through ui.js asset() with the base SEALED.

import { open, openJson } from './seal.js';
import { sealedAssets } from './ui.js';

export const SEALED = 'sealed:';
const DIR = 'sealed/';

async function fetchBin(name, fresh = false) {
  const r = await fetch(`${DIR}${name}`, fresh ? { cache: 'no-cache' } : undefined);
  if (!r.ok) throw new Error(r.status === 404 ? 'the sealed adventure isn’t on the website yet (run crawl/seal.mjs and publish crawl/sealed/)' : `couldn’t fetch the sealed adventure (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Run job(item) over items, `n` at a time. */
async function pool(items, n, job) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await job(items[i++]);
  }));
}

/** The GM's list (pack, clips, the players' key). Throws "wrong key" if the key doesn't open it. */
export async function openGmList(gmKey) {
  const bin = await fetchBin('gm.bin', true);
  try { return await openJson(gmKey, bin); } catch { throw new Error('the GM key doesn’t open this adventure (an old link? make a new one with crawl/seal.mjs --link)'); }
}

export async function openSealedJson(key, entry) {
  return JSON.parse(new TextDecoder().decode(await open(key, await fetchBin(`${entry.f}.bin`))));
}

let pictures = null;
let picturesKey = '';
/** Open every picture with the players' key (once; again only for a new key). */
export function loadPictures(key) {
  if (pictures && picturesKey === key) return pictures;
  picturesKey = key;
  pictures = (async () => {
    const list = await openJson(key, await fetchBin('players.bin', true));
    await pool(Object.entries(list.img || {}), 6, async ([path, e]) => {
      if (sealedAssets.has(path)) return;
      const bytes = await open(key, await fetchBin(`${e.f}.bin`));
      sealedAssets.set(path, URL.createObjectURL(new Blob([bytes], { type: e.t })));
    });
  })();
  pictures.catch(() => { pictures = null; });
  return pictures;
}

/** Open the recorded clips (GM only), a few at a time; onEach(fileName) as each is ready. */
export async function loadClips(key, audio, onEach) {
  await pool(Object.entries(audio || {}), 4, async ([name, e]) => {
    try {
      const bytes = await open(key, await fetchBin(`${e.f}.bin`));
      sealedAssets.set(`audio/${name}`, URL.createObjectURL(new Blob([bytes], { type: e.t })));
      onEach(name);
    } catch { /* one clip missing: the line is read by the voice instead */ }
  });
}
