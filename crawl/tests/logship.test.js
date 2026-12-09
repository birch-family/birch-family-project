import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { shipLogs, LOG_BRANCH } from '../src/logship.js';

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'logship-'));
  const remote = join(root, 'remote.git');
  const content = join(root, 'content');
  const pub = join(root, 'public');
  mkdirSync(pub);
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  execFileSync('git', ['init', '--quiet', '-b', 'main', content]);
  writeFileSync(join(content, 'pack.json'), '{}\n');
  git(content, 'add', 'pack.json');
  git(content, 'commit', '--quiet', '-m', 'pack');
  git(content, 'remote', 'add', 'origin', remote);
  git(content, 'push', '--quiet', 'origin', 'main');
  mkdirSync(join(content, 'logs'));
  return { root, remote, content, pub, logs: join(content, 'logs') };
}

test('logs go to their own branch, without touching the checkout', async () => {
  const t = setup();
  try {
    assert.equal((await shipLogs({ logDir: t.logs, publicRoot: t.pub })).message, 'No logs yet.');
    writeFileSync(join(t.logs, 'crawl-a.jsonl'), '{"ev":"one"}\n');
    writeFileSync(join(t.content, 'pack.json'), '{"editing":true}\n'); // the GM is mid-edit
    const head = git(t.content, 'rev-parse', 'HEAD');
    const r = await shipLogs({ logDir: t.logs, publicRoot: t.pub });
    assert.equal(r.sent, true, r.message);
    assert.equal(git(t.remote, 'show', `${LOG_BRANCH}:logs/crawl-a.jsonl`), '{"ev":"one"}');
    assert.equal(git(t.content, 'rev-parse', 'HEAD'), head, 'main is untouched');
    assert.equal(git(t.content, 'branch', '--show-current'), 'main');
    const status = execFileSync('git', ['-C', t.content, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.match(status, /^ M pack\.json$/m, 'the edit is still there, unstaged');
    assert.doesNotMatch(git(t.remote, 'ls-tree', '-r', '--name-only', LOG_BRANCH), /pack\.json/, 'only logs on the log branch');

    assert.equal((await shipLogs({ logDir: t.logs, publicRoot: t.pub })).sent, false, 'nothing new, nothing sent');
    appendFileSync(join(t.logs, 'crawl-a.jsonl'), '{"ev":"two"}\n');
    writeFileSync(join(t.logs, 'crawl-b.jsonl'), '{"ev":"b"}\n');
    const r2 = await shipLogs({ logDir: t.logs, publicRoot: t.pub });
    assert.equal(r2.sent, true, r2.message);
    assert.equal(git(t.remote, 'show', `${LOG_BRANCH}:logs/crawl-a.jsonl`), '{"ev":"one"}\n{"ev":"two"}');
    assert.equal(git(t.remote, 'rev-list', '--count', LOG_BRANCH), '2', 'one commit per send, on top of the last');
  } finally { rmSync(t.root, { recursive: true, force: true }); }
});

test('builds on logs another machine pushed', async () => {
  const t = setup();
  try {
    writeFileSync(join(t.logs, 'crawl-a.jsonl'), '{"ev":"a"}\n');
    await shipLogs({ logDir: t.logs, publicRoot: t.pub });
    // a second clone sends its own log
    const other = join(t.root, 'other');
    execFileSync('git', ['clone', '--quiet', t.remote, other]);
    mkdirSync(join(other, 'logs'));
    writeFileSync(join(other, 'logs', 'crawl-x.jsonl'), '{"ev":"x"}\n');
    assert.equal((await shipLogs({ logDir: join(other, 'logs'), publicRoot: t.pub })).sent, true);
    writeFileSync(join(t.logs, 'crawl-c.jsonl'), '{"ev":"c"}\n');
    const r = await shipLogs({ logDir: t.logs, publicRoot: t.pub });
    assert.equal(r.sent, true, r.message);
    assert.deepEqual(git(t.remote, 'ls-tree', '--name-only', `${LOG_BRANCH}:logs`).split('\n'), ['crawl-a.jsonl', 'crawl-c.jsonl', 'crawl-x.jsonl']);
  } finally { rmSync(t.root, { recursive: true, force: true }); }
});

test('refuses the public repo, and says why when it can’t send', async () => {
  const t = setup();
  try {
    writeFileSync(join(t.logs, 'crawl-a.jsonl'), '{}\n');
    const inPublic = await shipLogs({ logDir: t.logs, publicRoot: t.content });
    assert.equal(inPublic.sent, false);
    assert.equal(inPublic.failed, true);
    assert.match(inPublic.message, /public app repo/);
    git(t.content, 'remote', 'set-url', 'origin', join(t.root, 'nowhere.git'));
    const offline = await shipLogs({ logDir: t.logs, publicRoot: t.pub, timeoutMs: 10000 });
    assert.equal(offline.failed, true);
    assert.match(offline.message, /Couldn’t send the logs/);
  } finally { rmSync(t.root, { recursive: true, force: true }); }
});
