#!/usr/bin/env node
// Updates the single master repo version in shared/version.js and syncs every
// [data-repo-version] HTML pill and ?v=<bare> cache-bust query string across the repo.
//
// Usage: node scripts/bump-version.mjs v0.4.1

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatVersion, bareVersion, isValidVersion } from '../shared/version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['.git', 'node_modules', 'vendor', '.cache', 'scratch']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const rawArg = process.argv[2];
const nextVer = formatVersion(rawArg);
if (!isValidVersion(nextVer)) {
  console.error('Usage: node scripts/bump-version.mjs vX.Y.Z');
  process.exit(1);
}
const nextBare = bareVersion(nextVer);

const touched = [];

// 1. Update shared/version.js
const versionFile = join(root, 'shared', 'version.js');
const verSrc = readFileSync(versionFile, 'utf8');
const nextVerSrc = verSrc.replace(
  /export const REPO_VERSION = 'v\d+\.\d+\.\d+';/,
  `export const REPO_VERSION = '${nextVer}';`,
);
if (nextVerSrc !== verSrc) {
  writeFileSync(versionFile, nextVerSrc);
  touched.push(relative(root, versionFile));
}

// 2. Sync all HTML version pills ([data-repo-version]) and ?v=X.Y.Z cache-bust query params
for (const file of walk(root)) {
  if (extname(file) !== '.html') continue;
  const before = readFileSync(file, 'utf8');
  let after = before.replace(
    /(<[^>]*\bdata-repo-version\b[^>]*>)v\d+\.\d+\.\d+(<\/[^>]+>)/g,
    `$1${nextVer}$2`,
  );
  after = after.replace(/([?&]v=)\d+\.\d+\.\d+/g, `$1${nextBare}`);
  if (after !== before) {
    writeFileSync(file, after);
    touched.push(relative(root, file));
  }
}

console.log(`Bumped repo version to ${nextVer} (${touched.length} file(s) updated):`);
for (const f of touched) console.log(`  - ${f}`);
