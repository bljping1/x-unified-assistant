import test from 'node:test';
import assert from 'node:assert/strict';
import {createControlRuntime} from '../extension/src/control/runtime.js';
import {UPSTREAM_VERSION} from '../extension/src/control/policy.js';

const sha = 'a'.repeat(64);
function fakeApi(version = '0.8.3') {
  const data = {};
  return {
    runtime: {getManifest: () => ({version}), getURL: p => 'chrome-extension://id/' + p, id: 'id', onMessage: {addListener() {}}},
    storage: {local: {get: async key => ({[key]: data[key]}), set: async value => Object.assign(data, value)}}
  };
}
function policy({latest = '0.0.0', minimum = '0.0.0'} = {}) {
  const p = {revision: 1, latestVersion: latest, minimumVersion: minimum, reason: minimum === '0.0.0' ? '' : '上游修复', download: null,
    features: {discovery: 'hidden', scan: 'open', cleanup: 'open', recheck: 'open'}};
  if (latest !== '0.0.0') p.download = {primary: 'https://example.com/a.zip', backup: 'https://example.com/b.zip', version: latest, sha256: sha};
  return p;
}
async function run(p) {
  const urls = [];
  const fetcher = async url => { urls.push(url); return {ok: true, json: async () => ({policy: p, serverTime: Date.now(), announcements: []})}; };
  const runtime = createControlRuntime(fakeApi(), {fetcher});
  return {state: await runtime.refresh(true), urls, runtime};
}

test('server is asked with the upstream Blue Friends version, not the unified manifest version', async () => {
  const {urls} = await run(policy());
  assert.equal(urls.length, 1);
  assert.match(urls[0], new RegExp('version=' + UPSTREAM_VERSION.replaceAll('.', '\\.') + '$'));
  assert.doesNotMatch(urls[0], /0\.8\.3/);
});

test('upstream 1.0.0 counts as an upstream update, while 0.2.x below the baseline does not', async () => {
  assert.equal((await run(policy({latest: '1.0.0'}))).state.available, true);
  assert.equal((await run(policy({latest: '0.2.30'}))).state.available, false);
});

test('minimum version is compared against the upstream baseline, so 0.2.40 blocks and 0.2.30 does not', async () => {
  const blocked = await run(policy({latest: '0.2.40', minimum: '0.2.40'}));
  assert.equal(blocked.state.required, true);
  await assert.rejects(blocked.runtime.authorize('scan'), /UPDATE_REQUIRED/);
  const fine = await run(policy({latest: '0.2.30', minimum: '0.2.30'}));
  assert.equal(fine.state.required, false);
  await fine.runtime.authorize('scan');
});
