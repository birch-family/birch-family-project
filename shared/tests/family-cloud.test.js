import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFamilyCloudLink,
  base64ToWavBytes,
  createAppCloud,
} from '../family-cloud.js';

describe('shared Birch Family Cloud client', () => {
  it('routes namespaced kv-get, kv-patch, gemini-generate, and gemini-tts calls with passcode', async () => {
    const calls = [];
    const fakeWav = new Uint8Array(48);
    fakeWav[0] = 0x52; fakeWav[1] = 0x49; fakeWav[2] = 0x46; fakeWav[3] = 0x46; // RIFF
    const wavB64 = Buffer.from(fakeWav).toString('base64');

    const cloud = createAppCloud('puppy-names', {
      getConfig: () => ({ url: 'https://script.google.com/macros/s/demo/exec', passcode: 'birch2026' }),
      fetchImpl: async (url, init) => {
        const body = JSON.parse(init.body);
        calls.push({ url, contentType: init.headers['Content-Type'], body });
        if (body.action === 'kv-get') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, exists: true, value: { lists: { dad: ['Sunny'] } }, rev: 3, hasGeminiKey: true }) };
        }
        if (body.action === 'kv-patch') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, value: { lists: { dad: ['Sunny', 'Maple'] } }, rev: 4 }) };
        }
        if (body.action === 'gemini-generate') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, text: '{"reply":"hi"}', model: 'gemini-4-carbon' }) };
        }
        if (body.action === 'gemini-tts') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, audioBase64: wavB64, model: 'gemini-3.8-flash-tts' }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false }) };
      },
    });

    const loaded = await cloud.get('vault');
    assert.equal(loaded.ok, true);
    assert.equal(loaded.hasGeminiKey, true);
    assert.equal(calls[0].contentType, 'text/plain;charset=utf-8');
    assert.equal(calls[0].body.app, 'puppy-names');
    assert.equal(calls[0].body.passcode, 'birch2026');

    const patched = await cloud.patch('vault', [{ op: 'set', path: ['lists', 'dad'], value: ['Sunny', 'Maple'] }]);
    assert.equal(patched.ok, true);
    assert.equal(patched.rev, 4);

    const gen = await cloud.geminiGenerate({ model: 'gemini-4-carbon', userPrompt: 'test' });
    assert.equal(gen.ok, true);
    assert.equal(gen.model, 'gemini-4-carbon');

    const tts = await cloud.geminiTts({ text: 'Hello puppy!', voice: 'laomedeia' });
    assert.equal(tts.ok, true);
    assert.equal(tts.bytes.length, 48);
  });

  it('builds clean shareable magic links and validates RIFF WAV headers', () => {
    const link = buildFamilyCloudLink({
      origin: 'https://birch-family.github.io',
      pathname: '/birch-family-project/puppy-names/',
      passcode: 'golden26',
    });
    assert.equal(link, 'https://birch-family.github.io/birch-family-project/puppy-names/#code=golden26');
    assert.equal(base64ToWavBytes(Buffer.from('not-a-wav').toString('base64')), null);
  });
});
