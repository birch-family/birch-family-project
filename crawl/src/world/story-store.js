// Where the host keeps everyone's story: IndexedDB in its browser, one record per entry, so it can grow for
// as long as the world runs without crowding out the world's own save in localStorage.
// If the browser won't give us a database, the story still works until the page closes, and `ok` says so.

import { collectStory, mergeStory, sortStory, storyKey } from './story.js';

const DB = 'crawl-world-story'; const STORE = 'entries';
const done = (req) => new Promise((yes, no) => { req.onsuccess = () => yes(req.result); req.onerror = () => no(req.error); });

export function createStoryStore() {
  let db = null; let ok = true; let worldId = ''; let ready = Promise.resolve();
  let stories = new Map(); // crawlerId -> Map(storyKey -> entry)
  const of = (cid) => { if (!stories.has(cid)) stories.set(cid, new Map()); return stories.get(cid); };
  const range = (id) => IDBKeyRange.bound(`${id}|`, `${id}|\uffff`);

  async function open() {
    if (db) return db;
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    db = await done(req);
    return db;
  }
  /** Save entries for a crawler that aren't there yet. */
  async function write(id, cid, entries) {
    try {
      const store = (await open()).transaction(STORE, 'readwrite').objectStore(STORE);
      await Promise.all(entries.map((e) => done(store.put({ cid, e }, `${id}|${cid}|${storyKey(e)}`))));
    } catch { ok = false; }
  }
  function add(cid, entries) {
    const have = of(cid); const fresh = entries.filter((e) => e?.id && !have.has(storyKey(e)));
    for (const e of fresh) have.set(storyKey(e), e);
    return fresh.length ? write(worldId, cid, fresh) : null;
  }
  const collect = (world) => { for (const cid of Object.keys(world.crawlers || {})) add(cid, collectStory(world, cid)); };

  return {
    /** Copy anything new out of the world. Safe to call after every change. */
    sync(world) {
      if (world.id !== worldId) {
        worldId = world.id; stories = new Map();
        const id = worldId;
        ready = (async () => {
          try {
            const rows = await done((await open()).transaction(STORE).objectStore(STORE).getAll(range(id)));
            if (id === worldId) for (const r of rows) of(r.cid).set(storyKey(r.e), r.e);
          } catch { ok = false; }
        })();
      }
      const id = world.id;
      return ready.then(() => { if (id === worldId) collect(world); });
    },
    get ok() { return ok; },
    ready: () => ready,
    entries: (cid) => sortStory([...(stories.get(cid)?.values() || [])]),
    count: (cid) => stories.get(cid)?.size || 0,
    /** For the backup file, and back again. */
    dump: () => Object.fromEntries([...stories].map(([cid, m]) => [cid, sortStory([...m.values()])])),
    async restore(world, saved) {
      await this.sync(world);
      for (const [cid, list] of Object.entries(saved && typeof saved === 'object' ? saved : {})) if (Array.isArray(list)) await add(cid, mergeStory(list));
    },
  };
}
