import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyState, createDemoState, addGuest, addName } from '../src/logic.js';
import { createPuppyCloud } from '../src/cloud-sync.js';
import { GUARD_MS, createVaultSync } from '../src/vault-sync.js';
import { describeUpdate } from '../src/activity.js';
import { createFakeCloud } from './fake-cloud.js';

const minus = (state, listId, name) => ({ ...state, lists: { ...state.lists, [listId]: state.lists[listId].filter((n) => n !== name) } });

// Two devices whose clocks and request timing the test controls.
function setup(names = ['A', 'B']) {
  const fake = createFakeCloud();
  const world = { fake, time: 1000000, gate: null };
  const fetchImpl = async (url, init) => {
    const res = await fake.fetchImpl(url, init);
    const body = JSON.parse(init.body);
    if (world.gate && body.action === 'kv-get' && body.key === 'vault') {
      world.gate.waiting += 1;
      if (world.gate.waiting === names.length) world.gate.open();
      await world.gate.promise;
    }
    return res;
  };
  const create = (device, state = createEmptyState(), store = new Map()) => {
    const d = { state, store, notes: [] };
    d.engine = createVaultSync({
      cloud: createPuppyCloud({ getConfig: () => ({ url: 'https://cloud.test/exec', passcode: 'test-code' }), fetchImpl }),
      getState: () => d.state,
      setState: (s) => { d.state = s; },
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
      isExisting: store.size > 0,
      device,
      now: () => { world.time += 1; return world.time; },
      onRemoteChange: (u) => d.notes.push(...u),
    });
    d.add = (name, listId = 'dad') => { d.state = addName(d.state, listId, name).state; };
    d.remove = (name, listId = 'dad') => { d.state = minus(d.state, listId, name); };
    d.reopen = () => create(device, d.state, store);
    return d;
  };
  world.devices = names.map((n) => create(n));
  // Every device loads the same copy of the vault before any of them saves.
  world.saveTogether = async () => {
    let open;
    const promise = new Promise((r) => { open = r; });
    world.gate = { waiting: 0, promise, open };
    await Promise.all(world.devices.map((d) => d.engine.sync()));
    world.gate = null;
  };
  world.settle = async (devices = world.devices) => {
    for (let i = 0; i < 2; i += 1) for (const d of devices) await d.engine.sync();
  };
  world.cloud = (listId = 'dad') => [...fake.read('vault').lists[listId]].sort();
  return world;
}

describe('two devices saving at the same moment', () => {
  it('keeps both edits to different lists', async () => {
    const w = setup();
    const [a, b] = w.devices;
    await w.settle();
    a.add('Maple', 'dad');
    b.add('Olive', 'mom');
    await w.saveTogether();
    assert.deepEqual([w.cloud('dad'), w.cloud('mom')], [['Maple'], ['Olive']]);
  });

  it('puts back a name dropped from the same list, for two and three devices', async () => {
    for (const names of [['A', 'B'], ['A', 'B', 'C']]) {
      const w = setup(names);
      await w.settle();
      w.devices.forEach((d, i) => d.add(['Maple', 'Olive', 'Hazel'][i]));
      await w.saveTogether();
      assert.equal(w.cloud().length, 1, 'the race really happened');
      await w.settle();
      assert.equal(w.cloud().length, names.length);
      for (const d of w.devices) assert.deepEqual([...d.state.lists.dad].sort(), w.cloud());
      assert.ok(w.fake.read('history').entries.some((e) => e.kind === 'rechecked'));
    }
  });

  it('puts back a removal that was overwritten', async () => {
    const w = setup();
    const [a, b] = w.devices;
    a.add('Maple');
    a.add('Willow');
    await w.settle();
    a.remove('Maple');
    b.add('Olive');
    await w.saveTogether();
    await w.settle();
    assert.deepEqual(w.cloud(), ['Olive', 'Willow']);
  });

  it('still notices after the app was closed and reopened', async () => {
    const w = setup();
    const [a, b] = w.devices;
    await w.settle();
    a.add('Maple');
    b.add('Olive');
    await w.saveTogether();
    w.time += GUARD_MS * 60;
    await w.settle([a.reopen(), b.reopen()]);
    assert.deepEqual(w.cloud(), ['Maple', 'Olive']);
  });

  it('does not bring back a name someone removed on purpose', async () => {
    const w = setup();
    const [a, b] = w.devices;
    a.add('Maple');
    await a.engine.sync();
    await b.engine.sync();
    b.remove('Maple');
    await b.engine.sync();
    await w.settle();
    assert.deepEqual(w.cloud(), []);
    // ...nor remove one someone put back on purpose.
    b.add('Maple');
    await b.engine.sync();
    await w.settle();
    assert.deepEqual(w.cloud(), ['Maple']);
  });

  it('stops re-checking once a change has survived long enough', async () => {
    const w = setup();
    const [a] = w.devices;
    a.add('Maple');
    await a.engine.sync();
    assert.equal(a.engine.needsRecheck(), true);
    w.time += GUARD_MS;
    await a.engine.sync();
    assert.equal(a.engine.needsRecheck(), false);
  });
});

describe('notes about other devices', () => {
  it('reports counts and device, never names, and never your own changes', async () => {
    const w = setup(['iPhone', 'iPhone (Home Screen app)']);
    const [a, b] = w.devices;
    await w.settle();
    b.add('Olive', 'mom');
    b.add('Hazel', 'mom');
    await b.engine.sync();
    await a.engine.sync();
    assert.equal(b.notes.length, 0);
    assert.deepEqual(a.notes.map((n) => describeUpdate(n, 'iPhone')), ['Mom’s list was updated on another iPhone: 2 names added.']);
    assert.doesNotMatch(JSON.stringify(a.notes), /Olive|Hazel/);
    await a.engine.sync();
    assert.equal(a.notes.length, 1, 'reported once');
  });

  it('reports new and removed guest lists', async () => {
    const w = setup(['Mac', 'iPad']);
    const [a, b] = w.devices;
    await w.settle();
    const added = addGuest(b.state, 'Yayo');
    b.state = addName(added.state, added.guest.id, 'Bella').state;
    await b.engine.sync();
    await a.engine.sync();
    b.state = { ...b.state, guests: [] };
    await b.engine.sync();
    await a.engine.sync();
    assert.deepEqual(a.notes.map((n) => describeUpdate(n, 'Mac')), [
      'Yayo’s list was created on an iPad with 1 name.',
      'Yayo’s list was removed on an iPad.',
    ]);
  });

  it('stays quiet on first connect and after sample lists, but reports changes made while away', async () => {
    const w = setup();
    const [a, b] = w.devices;
    b.add('Olive', 'mom');
    await b.engine.sync();
    await a.engine.sync();
    assert.equal(a.notes.length, 0);
    a.state = createDemoState();
    a.engine.markSynced(a.state);
    await a.engine.sync();
    assert.equal(a.notes.length, 0);
    b.add('Hazel', 'mom');
    await b.engine.sync();
    const later = a.reopen();
    await later.engine.sync();
    assert.equal(later.notes.length, 1);
  });
});
