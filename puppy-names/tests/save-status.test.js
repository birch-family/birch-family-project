import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyState, addName } from '../src/logic.js';
import { createPuppyCloud } from '../src/cloud-sync.js';
import { createVaultSync } from '../src/vault-sync.js';
import { countUnsaved, describeListStatus, describeSaveStatus } from '../src/save-status.js';
import { createFakeCloud } from './fake-cloud.js';

const cloud = (extra) => describeSaveStatus({ mode: 'cloud', time: '12:11 PM', ...extra });

describe('save status', () => {
  it('claims "saved" only when nothing is pending and the vault has confirmed', () => {
    assert.equal(cloud({ confirmedAt: 1 }).tone, 'good');
    const others = [
      cloud({}),
      cloud({ confirmedAt: 1, unsaved: { dad: 1 } }),
      cloud({ confirmedAt: 1, otherUnsaved: true }),
      cloud({ confirmedAt: 1, unsaved: { dad: 1 }, busy: true }),
      cloud({ confirmedAt: 1, failed: true }),
      cloud({ failed: true }),
      cloud({ confirmedAt: 1, authRequired: true, failed: true }),
      describeSaveStatus({ mode: 'device' }),
      describeSaveStatus({ mode: 'demo' }),
    ];
    for (const s of others) assert.notEqual(s.tone, 'good', s.title);
  });

  it('offers the right next step', () => {
    assert.equal(cloud({ authRequired: true, failed: true }).action, 'passcode');
    assert.equal(cloud({ confirmedAt: 1, failed: true, unsaved: { dad: 7 } }).action, 'retry');
    assert.match(cloud({ confirmedAt: 1, failed: true, unsaved: { dad: 7 } }).title, /7 changes not saved/);
    assert.equal(cloud({ confirmedAt: 1, unsaved: { dad: 1 } }).action, 'save');
  });

  it('describes each list on its own', () => {
    const failed = cloud({ confirmedAt: 1, failed: true, unsaved: { dad: 2 } });
    assert.equal(describeListStatus(failed, 2, 7).text, '2 changes only on this device');
    assert.equal(describeListStatus(cloud({ confirmedAt: 1 }), 0, 7, true).text, '7 names saved to cloud');
    assert.equal(describeListStatus(failed, 0, 4, true).text, '4 names saved to cloud');
    assert.equal(describeListStatus(cloud({ failed: true }), 0, 4, false).text, 'Not confirmed as saved');
    assert.equal(describeListStatus(cloud({ confirmedAt: 1 }), 0, 0), null);
  });

  it('counts both added and removed names', () => {
    const vault = createEmptyState();
    vault.lists.dad = ['Maple', 'Willow'];
    const local = createEmptyState();
    local.lists.dad = ['maple', 'Hazel'];
    assert.deepEqual(countUnsaved(vault, local), { dad: 2 });
  });

  it('follows a real save: pending, failed, then confirmed by the vault', async () => {
    const fake = createFakeCloud();
    let state = createEmptyState();
    const engine = createVaultSync({
      cloud: createPuppyCloud({ getConfig: () => ({ url: 'https://cloud.test/exec', passcode: 'test-code' }), fetchImpl: (...a) => fake.fetchImpl(...a) }),
      getState: () => state,
      setState: (s) => { state = s; },
    });
    assert.equal(engine.savedState().confirmedAt, 0);
    state = addName(state, 'dad', 'Maple').state;
    fake.offline = true;
    await engine.sync();
    assert.deepEqual(engine.savedState(), { confirmedAt: 0, unsaved: { dad: 1 }, otherUnsaved: true });
    fake.offline = false;
    await engine.sync();
    const saved = engine.savedState();
    assert.ok(saved.confirmedAt > 0);
    assert.deepEqual(saved.unsaved, {});
    assert.equal(saved.otherUnsaved, false);
    assert.deepEqual(fake.read('vault').lists.dad, ['Maple']);
  });
});
