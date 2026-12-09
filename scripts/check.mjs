#!/usr/bin/env node
// Fast repo checks: no dependencies, runs in a few seconds. Every agent runs this before a PR,
// and CI runs it on every push. Usage: node scripts/check.mjs
//
// Each check exists because the mistake it catches actually shipped once:
//  - unit tests for every app (tests/*.test.js)
//  - JS syntax of every module
//  - leftover merge-conflict markers
//  - unbalanced { } in CSS (a hand-resolved conflict once dropped a brace and silently
//    moved a whole block of styles inside a landscape-only media query)
//  - local src/href links in HTML pointing at files that don't exist
//  - secrets / private files that must never be committed

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, extname, relative } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['.git', 'node_modules', 'vendor', '.cache', 'scratch']);
const problems = [];
const fail = (file, msg) => problems.push(`${relative(root, file) || file}: ${msg}`);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = walk(root);
const ofType = (...exts) => files.filter((f) => exts.includes(extname(f)));

// 1. merge-conflict markers
for (const f of ofType('.js', '.mjs', '.css', '.html', '.md', '.json', '.gs')) {
  const lines = readFileSync(f, 'utf8').split('\n');
  lines.forEach((l, i) => {
    if (/^(<{7}|>{7})( |$)/.test(l) || l === '=======') fail(f, `line ${i + 1}: merge-conflict marker`);
  });
}

// 2. CSS braces balance (comments and strings stripped first)
for (const f of ofType('.css')) {
  const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  let depth = 0;
  let line = 1;
  for (const c of css) {
    if (c === '\n') line += 1;
    if (c === '{') depth += 1;
    if (c === '}') depth -= 1;
    if (depth < 0) { fail(f, `line ~${line}: unexpected }`); break; }
  }
  if (depth > 0) fail(f, `${depth} unclosed { (a rule or @media block is missing its closing brace)`);
}

// 3. JS syntax
// A plain `node --check file.js` parses as CommonJS, where a stray top-level `return` is legal, so
// files with import/export are checked as ES modules (as the browser loads them).
const ESM = /^\s*(import|export)\s/m;
for (const f of ofType('.js', '.mjs')) {
  const src = readFileSync(f, 'utf8');
  const r = ESM.test(src) || f.endsWith('.mjs')
    ? spawnSync(process.execPath, ['--check', '--input-type=module'], { input: src, encoding: 'utf8' })
    : spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) fail(f, `syntax error\n${(r.stderr || '').split('\n').slice(0, 5).join('\n')}`);
}

// 4. local links in HTML
for (const f of ofType('.html')) {
  const html = readFileSync(f, 'utf8');
  for (const m of html.matchAll(/\s(?:src|href)="([^"#?]+)[^"]*"/g)) {
    const url = m[1];
    if (/^(https?:|mailto:|tel:|data:|javascript:|\/\/)/.test(url) || url.includes('${')) continue;
    let target = url.startsWith('/') ? join(root, url) : join(dirname(f), url);
    if (url.endsWith('/')) target = join(target, 'index.html');
    if (!existsSync(target)) fail(f, `links to missing file: ${url}`);
  }
}

// 5. things that must never be committed (public repo)
const FORBIDDEN = [/(^|\/)\.env(\.|$)/, /\.clasprc\.json$/, /(^|\/)\.clasp\.json$/, /credentials.*\.json$/, /service-account.*\.json$/];
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
for (const t of tracked) if (FORBIDDEN.some((re) => re.test(t))) fail(join(root, t), 'secret/private file is tracked by git');
for (const t of tracked) {
  if (!/\.(js|mjs|gs|html|json|md)$/.test(t) || !existsSync(join(root, t))) continue;
  const text = readFileSync(join(root, t), 'utf8');
  if (/AIza[0-9A-Za-z_-]{35}/.test(text)) fail(join(root, t), 'looks like a Google API key');
  if (/-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(text)) fail(join(root, t), 'contains a private key');
  if (/privaterelay\.appleid\.com/.test(text)) fail(join(root, t), 'contains a private email address');
}

// 6. unit tests for every app
const testFiles = files.filter((f) => /[\\/]tests[\\/][^\\/]+\.test\.m?js$/.test(f));
if (testFiles.length) {
  const r = spawnSync(process.execPath, ['--test', ...testFiles], { encoding: 'utf8' });
  const summary = (r.stdout || '').split('\n').filter((l) => /^# (tests|pass|fail)/.test(l)).join('  ');
  console.log(`unit tests: ${summary}`);
  if (r.status !== 0) {
    const failed = (r.stdout || '').split('\n').filter((l) => /^not ok|^\s+(error|expected|actual):/.test(l)).slice(0, 30);
    problems.push(`unit tests failed:\n${failed.join('\n')}`);
  }
}

if (problems.length) {
  console.error(`\n✗ ${problems.length} problem(s):\n`);
  for (const p of problems) console.error(` - ${p}`);
  process.exit(1);
}
console.log(`✓ checks passed (${ofType('.js', '.mjs').length} scripts, ${ofType('.css').length} stylesheets, ${ofType('.html').length} pages, ${testFiles.length} test files)`);
