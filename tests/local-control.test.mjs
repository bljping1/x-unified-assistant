import test from 'node:test';
import assert from 'node:assert/strict';
import {createControlRuntime} from '../extension/src/control/runtime.js';
const id = 'a'.repeat(32);
function fakeApi() {
  const listeners = [];
  return {listeners, runtime: {id, getURL: p => `chrome-extension://${id}/${p}`, onMessage: {addListener: f => listeners.push(f)}},
    storage: {local: {get: async () => ({'blue-friends:control:v1': {policy: {revision: 9, minimumVersion: '9.0.0', latestVersion: '9.0.0', reason: '旧远端策略', download: null, features: {discovery: 'open', scan: 'disabled', cleanup: 'disabled', recheck: 'disabled'}}}})}}};
}
test('relationship control is local only: no network, old remote policies ignored', async () => {
  const realFetch = globalThis.fetch; let calls = 0; globalThis.fetch = async () => { calls++; throw new Error('no network'); };
  try {
    const api = fakeApi(), runtime = createControlRuntime(api);
    const state = await runtime.refresh(true);
    assert.equal(state.required, false); assert.equal(state.preview, false);
    await runtime.authorize('scan'); await runtime.authorize('cleanup'); await runtime.authorize('recheck');
    await assert.rejects(runtime.authorize('discovery'), /FEATURE_NOT_OPEN/);
    assert.equal(calls, 0);
    let reply; api.listeners[0]({type: 'blue-friends:preview-request'}, {id, url: 'https://evil.example/admin/'}, r => { reply = r; });
    assert.equal(reply.error, 'UNAUTHORIZED');
    api.listeners[0]({type: 'blue-friends:control-status'}, {id, url: `chrome-extension://${id}/ui/index.html`}, r => { reply = r; });
    assert.equal(reply.required, false);
  } finally { globalThis.fetch = realFetch; }
});
