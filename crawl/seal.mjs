#!/usr/bin/env node
// Seal the private adventure for the website: encrypts pack.json, the pictures and the recorded
// clips from your private content folder into crawl/sealed/, which is safe to publish (nobody can
// read it without the keys, and the file names give nothing away). See README "Game night from the
// website".
//
//   node crawl/seal.mjs --content ../rpg-gamemaster       seal (only new or changed files are added)
//   node crawl/seal.mjs --content ../rpg-gamemaster --link   just print the GM link again
//   node crawl/seal.mjs --content … --firebase-key AIza…   remember the Firebase web key (sealed in)
//   node crawl/seal.mjs --content … --new-keys             new keys: every old link stops working
//
// The keys live in <content>/crawl-keys.json, next to the adventure itself (the private repo): a key
// is no more secret than what it locks, and that way any copy of the private repo can re-seal.
// They must never be in this (public) repo.

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync, unlinkSync } from 'node:fs';
import { join, resolve, extname, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';
import { seal, open, sealJson, openJson, sealedName, newKey, looksLikeKey } from './src/seal.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = 'https://birch-family.github.io/birch-family-project/crawl/';
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };

function args(argv) {
  const out = { content: process.env.CRAWL_CONTENT || '', out: join(HERE, 'sealed'), site: SITE };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--content') out.content = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--site') out.site = argv[++i];
    else if (a === '--firebase-key') out.firebaseKey = argv[++i];
    else if (a === '--new-keys') out.newKeys = true;
    else if (a === '--link') out.linkOnly = true;
    else if (a === '--quiet') out.quiet = true;
    else if (a === '-h' || a === '--help') out.help = true;
    else throw new Error(`Unknown option ${a} (try --help)`);
  }
  return out;
}

/** Every file under dir (skipping dot files), as paths relative to root with "/" separators. */
function filesUnder(root, dir) {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  const out = [];
  for (const name of readdirSync(full).sort()) {
    if (name.startsWith('.')) continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) out.push(...filesUnder(root, rel));
    else if (TYPES[extname(name).toLowerCase()]) out.push(rel);
  }
  return out;
}

export async function sealContent(opts) {
  const say = opts.quiet ? () => {} : (...a) => console.log(...a);
  const content = resolve(opts.content);
  if (!existsSync(join(content, 'pack.json'))) throw new Error(`No pack.json in ${content}. Point --content at your private content folder.`);
  const keyFile = join(content, 'crawl-keys.json');
  let keys = existsSync(keyFile) ? JSON.parse(readFileSync(keyFile, 'utf8')) : null;
  if (!keys || opts.newKeys) {
    keys = { note: 'Crawl Night keys for the sealed copy on the website. Private: keep them with the adventure, never in the public repo.', gm: newKey(), players: newKey(), firebase: keys?.firebase || {} };
    say(opts.newKeys ? '🔑 New keys made: every old GM link stops working.' : `🔑 Made keys in ${keyFile}`);
  }
  if (opts.firebaseKey) keys.firebase = { ...(keys.firebase || {}), apiKey: opts.firebaseKey };
  if (!looksLikeKey(keys.gm) || !looksLikeKey(keys.players)) throw new Error(`${keyFile} doesn't hold two keys. Delete it to make new ones (old links stop working).`);
  writeFileSync(keyFile, `${JSON.stringify(keys, null, 2)}\n`);
  const link = `${opts.site}gm.html#gm=${keys.gm}`;
  if (opts.linkOnly) return { link, keyFile };

  mkdirSync(opts.out, { recursive: true });
  const keep = new Set();
  let added = 0;
  let bytes = 0;
  // one file: name it, seal it unless it's there already, and prove it opens again
  const put = async (key, rel) => {
    const plain = readFileSync(join(content, rel));
    const f = await sealedName(key, rel, plain);
    const path = join(opts.out, `${f}.bin`);
    if (!existsSync(path)) {
      const sealed = await seal(key, plain);
      if (!Buffer.from(await open(key, sealed)).equals(plain)) throw new Error(`${rel} didn't open again after sealing`);
      writeFileSync(path, sealed);
      added += 1;
      bytes += sealed.length;
    }
    keep.add(`${f}.bin`);
    return { f, t: TYPES[extname(rel).toLowerCase()] || 'application/json' };
  };
  const img = {};
  for (const rel of filesUnder(content, 'img')) img[rel] = await put(keys.players, rel);
  const audio = {};
  for (const rel of filesUnder(content, 'audio')) audio[rel.slice('audio/'.length)] = await put(keys.gm, rel);
  const pack = await put(keys.gm, 'pack.json');
  // campaign packs beside it (src/campaign/): sealed with the GM's key like pack.json
  const packs = {};
  for (const id of ['floor-one']) if (existsSync(join(content, `${id}.json`))) packs[id] = await put(keys.gm, `${id}.json`);
  // the two lists: the players' (pictures) and the GM's (everything else, and the players' key)
  const manifest = async (name, key, body) => {
    const path = join(opts.out, name);
    keep.add(name);
    if (existsSync(path)) {
      try { if (JSON.stringify(await openJson(key, readFileSync(path))) === JSON.stringify(body)) return; } catch { /* sealed with an old key: replace */ }
    }
    writeFileSync(path, await sealJson(key, body));
    added += 1;
  };
  await manifest('players.bin', keys.players, { v: 1, img });
  await manifest('gm.bin', keys.gm, { v: 1, pack, packs, audio, players: keys.players, firebase: keys.firebase?.apiKey ? { apiKey: keys.firebase.apiKey } : null });
  let removed = 0;
  for (const name of readdirSync(opts.out)) {
    if (name.endsWith('.bin') && !keep.has(name)) { unlinkSync(join(opts.out, name)); removed += 1; }
  }
  const counts = { pictures: Object.keys(img).length, clips: Object.keys(audio).length, added, removed, addedMB: +(bytes / 1048576).toFixed(1) };
  say(`🔒 Sealed ${counts.pictures} pictures, ${counts.clips} clips, pack.json${Object.keys(packs).length ? ` and ${Object.keys(packs).map((id) => `${id}.json`).join(', ')}` : ''} into ${relative(process.cwd(), opts.out) || '.'} (${added} new or changed file${added === 1 ? '' : 's'}, ${counts.addedMB} MB; ${removed} old removed).`);
  if (!keys.firebase?.apiKey) say('⚠️  No Firebase web key yet: add one with --firebase-key, or game night can’t start.');
  return { link, keyFile, ...counts };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = args(process.argv.slice(2));
    if (opts.help || !opts.content) {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 16).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
      process.exit(opts.help ? 0 : 1);
    }
    const r = await sealContent(opts);
    console.log(`\nGM link (open it once on the GM's Mac; it remembers the key. Don't share it: it opens everything):\n  ${r.link}\n`);
    if (!opts.linkOnly) console.log('Publish: commit crawl/sealed/ and merge it to main.');
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
}
