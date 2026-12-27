import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyState, createDemoState, addGuest, addName, removeName, removeGuest } from '../src/logic.js';
import { createPuppyCloud } from '../src/cloud-sync.js';
import { createVaultSync } from '../src/vault-sync.js';
import { MAX_HISTORY, buildVersions, describeDevice } from '../src/history.js';
import { createFakeCloud } from './fake-cloud.js';

const MINE = ['Maple', 'Willow', 'Juniper', 'Poppy', 'Hazel', 'Clover', 'Daisy'];
const HIS = ['Bella', 'Luna', 'Rosie', 'Ginger'];

function createStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}

function createDevice(fake, { passcode = 'test-code', device = 'Phone', state = createEmptyState(), storage = createStorage(), isExisting = false } = {}) {
  const config = { url: 'https://cloud.test/exec', passcode };
  const d = { state, storage, config };
  const cloud = createPuppyCloud({ getConfig: () => config, fetchImpl: (...args) => fake.fetchImpl(...args) });
  d.engine = createVaultSync({ cloud, getState: () => d.state, setState: (s) => { d.state = s; }, storage, isExisting, device });
  d.add = (names, listId = 'dad') => { for (const n of names) d.state = addName(d.state, listId, n).state; };
  d.setList = (names, listId = 'dad') => { d.state = { ...d.state, lists: { ...d.state.lists, [listId]: names } }; };
  d.sync = () => d.engine.sync();
  d.reopen = () => createDevice(fake, { ...config, device, state: d.state, storage, isExisting: true });
  return d;
}
const cloudDad = (fake) => fake.read('vault').lists.dad;
const versions = async (d, listId = 'dad') => buildVersions((await d.engine.loadHistory()).entries, listId);

describe('syncing never drops names', () => {
  it('keeps names typed before the device was connected', async () => {
    const fake = createFakeCloud();
    const me = createDevice(fake, { passcode: '' });
    me.add(MINE);
    assert.equal((await me.sync()).ok, false);

    const him = createDevice(fake);
    await him.sync();
    him.add(HIS);
    await him.sync();

    me.config.passcode = 'test-code';
    await me.sync();
    assert.deepEqual(cloudDad(fake), [...HIS, ...MINE]);
    assert.deepEqual(me.state.lists.dad, [...HIS, ...MINE]);

    // Both halves can be restored on their own.
    const names = (await versions(me)).map((v) => v.names);
    assert.ok(names.some((n) => n.join() === MINE.join()));
    assert.ok(names.some((n) => n.join() === HIS.join()));
  });

  it('keeps names typed when the app was closed before Submit', async () => {
    const fake = createFakeCloud();
    const me = createDevice(fake);
    await me.sync();
    me.add(MINE);
    const him = createDevice(fake);
    him.add(HIS);
    await him.sync();
    const reopened = me.reopen();
    await reopened.sync();
    assert.deepEqual(cloudDad(fake), [...HIS, ...MINE]);
  });

  it('does not let a stale device wipe newer names, and still applies its own removals', async () => {
    const fake = createFakeCloud();
    const a = createDevice(fake);
    a.add(['Maple', 'Willow']);
    await a.sync();
    const b = createDevice(fake);
    await b.sync();
    a.add(['Juniper']);
    await a.sync();
    b.state = removeName(b.state, 'dad', 0); // b has never seen Juniper
    await b.sync();
    assert.deepEqual(cloudDad(fake), ['Willow', 'Juniper']);
    await a.sync();
    assert.deepEqual(a.state.lists.dad, ['Willow', 'Juniper']);
  });

  it('keeps names typed while a sync is in flight', async () => {
    const fake = createFakeCloud();
    const me = createDevice(fake);
    me.add(['Maple']);
    const first = me.sync();
    me.add(['Willow']);
    await Promise.all([first, me.sync()]);
    assert.deepEqual(me.state.lists.dad, ['Maple', 'Willow']);
    assert.deepEqual(cloudDad(fake), ['Maple', 'Willow']);
  });

  it('syncs guests, ready-early marks and reveal without rewriting other lists', async () => {
    const fake = createFakeCloud();
    const a = createDevice(fake);
    const added = addGuest(a.state, 'Yayo');
    a.state = { ...added.state, readyOverrides: { dad: true }, revealed: true };
    a.add(HIS, added.guest.id);
    a.add(['Maple']);
    await a.sync();
    const b = createDevice(fake);
    await b.sync();
    assert.deepEqual(b.state.lists[added.guest.id], HIS);
    assert.equal(b.state.readyOverrides.dad, true);
    assert.equal(b.state.revealed, true);
    b.state = removeGuest(b.state, added.guest.id);
    await b.sync();
    await a.sync();
    assert.equal(a.state.guests.length, 0);
    const [removed, before] = await versions(a, added.guest.id);
    assert.equal(removed.kind, 'removed');
    assert.deepEqual(before.names, HIS);
    assert.equal(before.guest.label, 'Yayo');
  });

  it('never uploads sample names', async () => {
    const fake = createFakeCloud();
    const a = createDevice(fake);
    a.add(['Maple']);
    await a.sync();
    a.state = createDemoState();
    a.engine.markSynced(a.state);
    await a.sync();
    assert.deepEqual(a.state.lists.dad, ['Maple']);
    assert.deepEqual(cloudDad(fake), ['Maple']);
  });

  it('keeps a copy when a device from before this version is updated by the vault', async () => {
    const fake = createFakeCloud();
    const him = createDevice(fake);
    him.add(HIS);
    await him.sync();
    const state = createEmptyState();
    state.lists.dad = MINE;
    const old = createDevice(fake, { state, isExisting: true });
    await old.sync();
    assert.deepEqual(old.state.lists.dad, HIS);
    const kept = (await versions(old)).find((v) => v.kind === 'replaced');
    assert.deepEqual(kept.names, MINE);
  });
});

describe('version history', () => {
  it('logs before and after, and restoring is itself undoable', async () => {
    const fake = createFakeCloud();
    const me = createDevice(fake, { device: 'iPhone' });
    me.add(MINE);
    await me.sync();
    me.setList(HIS);
    await me.sync();
    let log = await versions(me);
    assert.deepEqual(log.map((v) => v.names), [HIS, MINE]);
    assert.equal(log[0].device, 'iPhone');

    me.setList(log[1].names);
    me.engine.tag('dad', 'restored');
    await me.sync();
    assert.deepEqual(cloudDad(fake), MINE);
    log = await versions(me);
    assert.equal(log[0].kind, 'restored');
    assert.deepEqual(log[1].names, HIS);
  });

  it('shows names overwritten by an app version that kept no log', async () => {
    const fake = createFakeCloud();
    const vault = createEmptyState();
    vault.lists.dad = MINE;
    fake.call({ action: 'kv-set', key: 'vault', value: vault });
    const me = createDevice(fake);
    await me.sync();
    me.setList(HIS);
    await me.sync();
    const log = await versions(me);
    assert.deepEqual(log.map((v) => [v.kind, v.names]), [['saved', HIS], ['before', MINE]]);
  });

  it('keeps changes logged offline and uploads them later', async () => {
    const fake = createFakeCloud();
    const me = createDevice(fake);
    fake.offline = true;
    me.add(MINE);
    assert.equal((await me.sync()).ok, false);
    me.engine.record({ member: { id: 'dad', label: 'Dad' }, before: [], after: MINE });
    assert.equal((await me.engine.loadHistory()).ok, false);
    fake.offline = false;
    await me.reopen().sync();
    assert.ok(fake.read('history').entries.some((e) => e.after.join() === MINE.join() && !e.pending));
  });

  it('caps the shared log at the newest entries', async () => {
    const fake = createFakeCloud();
    const me = createDevice(fake);
    for (let i = 0; i < MAX_HISTORY + 5; i += 1) {
      me.setList([`Name${i}`]);
      await me.sync();
    }
    const { entries } = fake.read('history');
    assert.equal(entries.length, MAX_HISTORY);
    assert.deepEqual(entries.at(-1).after, [`Name${MAX_HISTORY + 4}`]);
    assert.ok(me.engine.localEntries().length <= MAX_HISTORY);
  });

  it('names devices plainly', () => {
    assert.equal(describeDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', standalone: true }), 'iPhone (Home Screen app)');
    assert.equal(describeDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', touchPoints: 5 }), 'iPad');
    assert.equal(describeDevice({ userAgent: 'Mozilla/5.0 (Macintosh)' }), 'Mac');
    assert.equal(describeDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 11; KFTRWI) Silk/120' }), 'Fire Tablet');
  });
});
