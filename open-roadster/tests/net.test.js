// The online party's link (src/net/): a guest whose browser hands over WebRTC channels that are
// already open (Safari / WebKit) must still go direct, and the host must never drop its updates.
// Same fix and tests as Foam Blitz (nerf-gun-fight/tests/cloud.test.js), whose transport this copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldAcceptCloudInput } from '../src/net/cloud.js';
import { createClientTransport } from '../src/net/transport.js';

test('host only suppresses cloud fallback inputs while P2P is actively delivering inputs', () => {
  assert.equal(shouldAcceptCloudInput(null, 5000), true);
  assert.equal(shouldAcceptCloudInput({ link: 'cloud', lastP2pInputAt: 4900 }, 5000), true);
  // P2P channel marked open on host, but no P2P input has ever arrived (e.g. Safari ondatachannel mismatch)
  assert.equal(shouldAcceptCloudInput({ link: 'p2p', lastP2pInputAt: 0 }, 5000), true);
  // Active P2P inputs arriving -> suppress stale cloud mirror
  assert.equal(shouldAcceptCloudInput({ link: 'p2p', lastP2pInputAt: 4500 }, 5000), false);
  // P2P inputs stalled past freshness window -> accept cloud fallback again
  assert.equal(shouldAcceptCloudInput({ link: 'p2p', lastP2pInputAt: 3000 }, 5000), true);
});

test('Safari/WebKit already-open ondatachannel upgrades client to P2P and sends inputs over gameCh', async () => {
  const saved = {
    fetch: globalThis.fetch,
    EventSource: globalThis.EventSource,
    RTCPeerConnection: globalThis.RTCPeerConnection,
    RTCSessionDescription: globalThis.RTCSessionDescription,
    document: globalThis.document,
  };
  const streams = new Map();
  let lastPc = null;
  const fetchCalls = [];
  const sentOnGameCh = [];

  try {
    globalThis.document = {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.fetch = async (url, opts) => {
      fetchCalls.push({ url, method: opts?.method || 'GET' });
      if (String(url).includes('/down/meta.json')) {
        return { ok: true, status: 200, json: async () => ({ hostId: 'h1', phase: 'lobby', mode: 'squad', updatedAt: 1 }) };
      }
      return { ok: true, status: 204, json: async () => null };
    };
    globalThis.EventSource = class FakeES {
      constructor(url) {
        this.url = url;
        this.listeners = new Map();
        this.readyState = 1;
        streams.set(url, this);
      }
      addEventListener(type, fn) {
        this.listeners.set(type, fn);
      }
      emit(type, payload) {
        this.listeners.get(type)?.({ data: JSON.stringify(payload) });
      }
      close() {
        this.readyState = 2;
      }
    };
    globalThis.RTCSessionDescription = class FakeDesc {
      constructor(d) { Object.assign(this, d); }
    };
    globalThis.RTCPeerConnection = class FakePC {
      constructor() {
        this.connectionState = 'new';
        lastPc = this;
      }
      async setRemoteDescription() {}
      async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
      async setLocalDescription() {}
      close() {}
    };

    const links = [];
    const client = createClientTransport({
      roomCode: 'ABCD',
      dbUrl: 'https://fake.firebaseio.com',
      playerId: 'p_safari',
      profile: { name: 'SafariPhone' },
      onLinkChange: (l) => links.push(l),
    });

    await client.join();
    const downStream = [...streams.entries()].find(([u]) => u.endsWith('/down.json'))?.[1];
    assert.ok(downStream, 'down stream should be open');

    // Deliver host offer; wait a tick for async handleOffer to attach pc.ondatachannel
    downStream.emit('put', {
      path: '/rtc/p_safari/offer',
      data: { type: 'offer', sdp: 'v=0' },
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(lastPc && typeof lastPc.ondatachannel === 'function');

    // Simulate WebKit/Safari: channels arrive with readyState ALREADY 'open' and ch.onopen NEVER fires
    const gameCh = { label: 'game', readyState: 'open', send: (d) => sentOnGameCh.push(JSON.parse(d)), close() {} };
    const ctrlCh = { label: 'ctrl', readyState: 'open', send: () => {}, close() {} };
    lastPc.ondatachannel({ channel: gameCh });
    lastPc.ondatachannel({ channel: ctrlCh });

    assert.equal(links[links.length - 1], 'p2p', 'client must upgrade to p2p even when onopen never fires');

    const beforeFetchCount = fetchCalls.length;
    client.sendInput({ mx: 1, my: 0, seq: 1 }, true);
    assert.equal(sentOnGameCh.length, 1, 'input must go over gameCh DataChannel');
    assert.equal(sentOnGameCh[0].input.mx, 1);
    assert.equal(fetchCalls.length, beforeFetchCount, 'input must not fall back to Firebase HTTP PUT');

    client.leave();
  } finally {
    globalThis.fetch = saved.fetch;
    globalThis.EventSource = saved.EventSource;
    globalThis.RTCPeerConnection = saved.RTCPeerConnection;
    globalThis.RTCSessionDescription = saved.RTCSessionDescription;
    globalThis.document = saved.document;
  }
});
