import test from 'node:test';
import assert from 'node:assert/strict';
import { installReader, READER_KEY, RECOVERY_KEY } from '../extension/suite/reader-background.js';
const event = () => ({ addListener() {}, removeListener() {} });
function fixture() {
  const stored = {};
  const api = { runtime: { id: 'test-extension', getURL: path => `chrome-extension://test-extension/${path}`, onMessage: event() }, storage: { local: {
    async get(key) { await new Promise(r => setTimeout(r, 1)); return { [key]: structuredClone(stored[key]) }; },
    async set(values) { await new Promise(r => setTimeout(r, 1)); Object.assign(stored, structuredClone(values)); },
  } }, tabs: { onRemoved: event(), async create() {} } };
  const reader = installReader(api);
  const ui = { id: api.runtime.id, url: api.runtime.getURL('suite/index.html') };
  const content = (owner = 'alice', tabId = 1) => ({ id: api.runtime.id, frameId: 0, url: `https://x.com/${owner}`, tab: { id: tabId, url: `https://x.com/${owner}` } });
  const capture = (owner = 'alice', id = '1', tabId = 1) => reader.message({ type: 'X_SUITE_CAPTURE', observer: owner, payload: { pageUrl: `https://x.com/${owner}`, posts: [{ url: `https://x.com/writer/status/${id}`, text: 'sample' }] } }, content(owner, tabId));
  return { reader, stored, ui, content, capture, api };
}
test('rejects external senders, non-X pages, mismatched source and content writes to notes', async () => {
  const f = fixture();
  for (const sender of [{ id: 'evil', url: f.ui.url }, { ...f.content(), url: 'https://evil.invalid/' }, { ...f.content(), frameId: 2 }]) assert.equal((await f.reader.message({ type: 'X_SUITE_READER_GET', observer: 'alice' }, sender)).ok, false);
  assert.equal((await f.reader.message({ type: 'X_SUITE_CAPTURE', observer: 'alice', payload: { posts: [], pageUrl: 'https://x.com/other' } }, f.content())).ok, false);
  assert.equal((await f.reader.message({ type: 'X_SUITE_READER_NOTE', observer: 'alice', handle: 'writer', text: 'secret' }, f.content())).ok, false);
  assert.equal(f.stored[READER_KEY], undefined);
});
test('serial writes retain concurrent captures and notes', async () => {
  const f = fixture();
  const results = await Promise.all([f.capture('alice', '1'), f.capture('alice', '2'), f.reader.message({ type: 'X_SUITE_READER_NOTE', account: 'alice', handle: 'writer', text: 'private' }, f.ui)]);
  assert.ok(results.every(r => r.ok));
  assert.equal(f.stored[READER_KEY].accounts.alice.posts.length, 2);
  assert.equal(f.stored[READER_KEY].accounts.alice.notes.writer.text, 'private');
});
test('content only receives its own settings; account switch requires fresh observer handshake', async () => {
  const f = fixture(); await f.capture();
  const denied = await f.capture('bob', '2'); assert.equal(denied.ok, false);
  await f.reader.message({ type: 'X_SUITE_READER_OBSERVER', observer: 'bob' }, f.content('bob'));
  assert.equal((await f.capture('bob', '2')).ok, true);
  const result = await f.reader.message({ type: 'X_SUITE_READER_GET', observer: 'bob' }, f.content('bob'));
  assert.equal(result.account, 'bob'); assert.equal(result.data, undefined); assert.equal(result.accounts, undefined);
  const cross = await f.reader.message({ type: 'X_SUITE_READER_GET', observer: 'bob', account: 'alice' }, f.content('bob'));
  assert.equal(cross.ok, false);
});
test('import validates before mutation and preserves a restorable recovery copy', async () => {
  const f = fixture(); await f.capture();
  const exported = await f.reader.message({ type: 'X_SUITE_READER_EXPORT', account: 'alice' }, f.ui);
  const bad = { ...exported.backup, account: 'bob' };
  assert.equal((await f.reader.message({ type: 'X_SUITE_READER_IMPORT', account: 'alice', backup: bad }, f.ui)).ok, false);
  assert.equal(f.stored[RECOVERY_KEY], undefined);
  const changed = structuredClone(exported.backup); changed.data.posts[0].text = 'imported';
  assert.equal((await f.reader.message({ type: 'X_SUITE_READER_IMPORT', account: 'alice', backup: changed }, f.ui)).ok, true);
  assert.equal(f.stored[RECOVERY_KEY].data.posts[0].text, 'sample');
  assert.equal(f.stored[READER_KEY].accounts.alice.posts[0].text, 'imported');
  await f.reader.message({ type: 'X_SUITE_READER_RESTORE', account: 'alice' }, f.ui);
  assert.equal(f.stored[READER_KEY].accounts.alice.posts[0].text, 'sample');
});
test('manual tab collection can enqueue a capture without deadlocking the writer', async () => {
  const f = fixture();
  f.api.tabs.query = async () => [{ id: 1, lastAccessed: 1 }];
  f.api.tabs.sendMessage = async () => f.capture('alice', '3');
  const result = await f.reader.message({ type: 'X_SUITE_READER_SCAN_ACTIVE' }, f.ui);
  assert.equal(result.ok, true); assert.equal(f.stored[READER_KEY].accounts.alice.posts[0].id, '3');
});
test('floating API entry opens only the own AI workspace, without invoking AI', async () => {
  const f = fixture(), opened = [];
  f.api.tabs.create = async value => opened.push(value.url);
  assert.equal((await f.reader.message({type: 'X_SUITE_READER_OPEN', view: 'ai'}, f.content())).ok, true);
  assert.equal(opened[0], f.api.runtime.getURL('suite/index.html?view=ai'));
  await f.reader.message({type: 'X_SUITE_READER_OPEN', view: 'interactions'}, f.content());
  assert.equal(opened[1], f.api.runtime.getURL('suite/index.html?view=interactions'));
  await f.reader.message({type: 'X_SUITE_READER_OPEN', view: 'https://evil.invalid'}, f.content());
  assert.equal(opened[2], f.api.runtime.getURL('suite/index.html?view=library'));
});
