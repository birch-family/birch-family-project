// Test double for Birch Family Cloud: runs the real shared/apps-script/Code.gs against
// in-memory Script Properties, so sync tests exercise the backend that is actually deployed.

import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const CODE = readFileSync(new URL('../../shared/apps-script/Code.gs', import.meta.url), 'utf8');

export function createFakeCloud({ passcode = 'test-code' } = {}) {
  const props = new Map([['FAMILY_PASSCODE', passcode]]);
  const store = {
    getProperty: (k) => (props.has(k) ? props.get(k) : null),
    setProperties: (batch) => { for (const [k, v] of Object.entries(batch)) props.set(k, String(v)); },
    deleteProperty: (k) => { props.delete(k); },
  };
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } }),
    },
  });
  vm.runInContext(CODE, context);

  const fake = {
    offline: false,
    post: (body) => context.doPost({ postData: { contents: body } }).text,
    call: (payload) => JSON.parse(fake.post(JSON.stringify({ app: 'puppy-names', passcode, ...payload }))),
    read: (key) => fake.call({ action: 'kv-get', key }).value,
    fetchImpl: async (_url, init) => {
      if (fake.offline) throw new Error('offline');
      const text = fake.post(init.body);
      return { ok: true, status: 200, text: async () => text };
    },
  };
  return fake;
}
