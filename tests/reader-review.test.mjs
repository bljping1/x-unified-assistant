import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFollowingForObserver, prepareBlockOnPage, installReader, READER_KEY } from '../extension/suite/reader-background.js';
const C = globalThis.XSuiteReaderCore;
const now = Date.UTC(2026, 8, 26, 12), old = Date.UTC(2026, 0, 15);
test('monthly review retains unknowns and only proposes observed dated authors for review', () => {
  const data = C.emptyAccount();
  data.posts = [{ handle: 'old', time: old }, { handle: 'recent', time: now - 1000 }, { handle: 'missing', time: null }, { handle: 'partial', time: old }, { handle: 'partial', time: null }, { handle: 'future', time: now + 1000 }];
  data.profiles.no_samples = {};
  for (const months of [1, 2, 3, 6]) {
    const r = C.activityReview(data, months, null, now);
    assert.deepEqual(r.candidates.map(x => x.handle), ['old']);
    assert.deepEqual(r.unknown.map(x => x.handle), ['missing', 'partial', 'future', 'no_samples']);
    assert.equal(r.recentCount, 1); assert.equal(r.complete, false); assert.equal(r.source, 'author-samples');
  }
  assert.equal(C.activityReview(data, 12, null, now).candidates.length, 0);
  assert.throws(() => C.activityReview(data, 4, null, now));
  assert.equal(C.activityReview(C.emptyAccount(), 1, null, now).candidates.length, 0);
});
test('following join requires the exact observer and numeric account; no-sample following remains unknown', () => {
  const cache = { profile: { accountId: '11', handle: 'Alice' } };
  const relation = { accountId: '11', lastObservationAt: now, people: {
    a: { handle: 'writer', relation: 'mutual' }, b: { handle: 'no_sample', relation: 'outgoing' }, c: { handle: 'inbound', relation: 'incoming' }, d: { handle: null, relation: 'following' },
  } };
  assert.throws(() => C.joinFollowing('bob', cache, relation));
  assert.throws(() => C.joinFollowing('alice', cache, { ...relation, accountId: '22' }));
  const following = C.joinFollowing('alice', cache, relation), data = C.emptyAccount();
  data.posts = [{ handle: 'writer', time: old }, { handle: 'outsider', time: old }];
  const r = C.activityReview(data, 3, following, now);
  assert.deepEqual(r.candidates.map(p => p.handle), ['writer']);
  assert.deepEqual(r.unknown.map(p => p.handle), ['no_sample']);
  assert.equal(r.missingHandles, 1); assert.equal(r.total, 2); assert.equal(r.source, 'following-observations');
  data.notes.writer = { ignored: true }; assert.equal(C.activityReview(data, 3, following, now).candidates.length, 0);
});
test('relation adapter reads only the matching cached account and refuses ambiguous mappings or database creation', async () => {
  const reads = []; let opens = 0, closes = 0;
  const stored = { 'blue-friends:profile:11': { profile: { accountId: '11', handle: 'alice' } }, 'blue-friends:profile:22': { profile: { accountId: '22', handle: 'bob' } } };
  const api = { storage: { local: { get: async keys => Object.fromEntries(keys.map(k => [k, stored[k]])) } } };
  const factory = { databases: async () => [{ name: 'blue-friends-next', version: 3 }] };
  const open = async () => { opens++; return { list: async () => [{ accountId: '11' }, { accountId: '22' }], get: async id => { reads.push(id); return { accountId: id, people: {} }; }, close() { closes++; } }; };
  assert.equal((await readFollowingForObserver(api, 'alice', factory, open)).following.accountId, '11');
  assert.deepEqual(reads, ['11']); assert.equal(closes, 1);
  stored['blue-friends:profile:22'].profile.handle = 'alice';
  assert.equal((await readFollowingForObserver(api, 'alice', factory, open)).following, null);
  assert.deepEqual(reads, ['11']); assert.equal(closes, 2);
  assert.equal((await readFollowingForObserver(api, 'alice', { databases: async () => [] }, open)).following, null);
  assert.equal(opens, 2);
});
function pageFixture({ viewer = 'alice', target = 'writer', menuText = '屏蔽 @writer', switchAfterMenu = false, path = '/writer', missingAction = false, viewers, profiles } = {}) {
  let menuOpen = false, confirmOpen = false, time = 0;
  const clicks = { action: 0, item: 0, confirm: 0 };
  const node = (textContent = '', click = () => {}) => ({ textContent, isConnected: true, getClientRects: () => [{ width: 10, height: 10 }], getAttribute: () => null, closest: () => null, click });
  const identityNode = item => ({ ...node(), getClientRects: () => item.hidden ? [] : [{ width: 10, height: 10 }], opacity: item.opacity || '1' });
  const action = node('', () => { clicks.action++; menuOpen = true; if (switchAfterMenu) viewer = 'bob'; });
  const item = node(menuText, () => { clicks.item++; confirmOpen = true; });
  const confirm = node('屏蔽', () => clicks.confirm++), menu = node(); confirm.closest = s => s.includes('[role="dialog"]') ? { textContent: '屏蔽 @writer？' } : null;
  const document = {
    querySelector(s) {
      if (s === '[data-testid="confirmationSheetConfirm"]') return confirmOpen ? confirm : null;
      return null;
    },
    querySelectorAll(s) {
      if (s === 'a[data-testid="AppTabBar_Profile_Link"]') return (viewers || [{ handle: viewer }]).map(v => ({ ...identityNode(v), getAttribute: () => `/${v.handle}` }));
      if (s.includes('[data-testid="UserName"]')) return (profiles || [{ handle: target }]).map(p => ({ ...identityNode(p), querySelectorAll: () => [{ ...node(`@${p.handle}`) }] }));
      if (s.includes('[data-testid="userActions"]')) return missingAction ? [] : [action];
      if (s.includes('[role="menuitem"]')) return menuOpen ? [item] : [];
      if (s.startsWith('[role="menu"], [data-testid="Dropdown"]')) return menuOpen ? [menu] : [];
      return [];
    },
  };
  const run = () => vm.runInNewContext(`(${prepareBlockOnPage.toString()})('alice', 'writer')`, { document, location: { origin: 'https://x.com', pathname: path }, URL, Date: { now: () => time += 100 }, setTimeout: f => queueMicrotask(f), getComputedStyle: n => ({ display: 'block', visibility: 'visible', opacity: n.opacity || '1' }) });
  return { clicks, run };
}
test('screen block helper opens native confirmation and never clicks its final confirm', async () => {
  const f = pageFixture(); assert.equal((await f.run()).status, 'confirmation-open');
  assert.deepEqual(f.clicks, { action: 1, item: 1, confirm: 0 });
});
test('screen block helper refuses wrong observer/target and stops at nonmatching or unblock menu', async () => {
  for (const options of [{ viewer: 'bob' }, { target: 'other' }, { path: '/other' }, { missingAction: true }]) {
    const f = pageFixture(options); assert.equal((await f.run()).status, 'profile-only'); assert.deepEqual(f.clicks, { action: 0, item: 0, confirm: 0 });
  }
  for (const options of [{ menuText: '屏蔽 @other' }, { menuText: 'Unblock @writer' }, { switchAfterMenu: true }]) {
    const f = pageFixture(options); assert.equal((await f.run()).status, 'profile-only'); assert.deepEqual(f.clicks, { action: 1, item: 0, confirm: 0 });
  }
});
test('hidden stale identities cannot authorize a block and multiple visible identities stop before opening menus', async () => {
  const cases = [
    { viewers: [{ handle: 'alice', hidden: true }, { handle: 'bob' }] },
    { viewers: [{ handle: 'alice', opacity: '0' }, { handle: 'bob' }] },
    { viewers: [{ handle: 'alice' }, { handle: 'bob' }] },
    { viewers: [{ handle: 'alice' }, { handle: 'alice' }] },
    { viewers: [{ handle: 'alice', hidden: true }] },
    { profiles: [{ handle: 'writer', hidden: true }, { handle: 'other' }] },
    { profiles: [{ handle: 'writer' }, { handle: 'other' }] },
    { profiles: [{ handle: 'writer', hidden: true }] },
  ];
  for (const options of cases) {
    const f = pageFixture(options); assert.equal((await f.run()).status, 'profile-only'); assert.deepEqual(f.clicks, { action: 0, item: 0, confirm: 0 });
  }
  const visibleCurrent = pageFixture({ viewers: [{ handle: 'bob', hidden: true }, { handle: 'alice' }], profiles: [{ handle: 'other', hidden: true }, { handle: 'writer' }] });
  assert.equal((await visibleCurrent.run()).status, 'confirmation-open'); assert.equal(visibleCurrent.clicks.confirm, 0);
});
test('block preparation is suite-only, validates URL and executes only in the opened top frame', async () => {
  const state = C.emptyState(); C.ensureAccount(state, 'alice'); const calls = [];
  const api = { runtime: { id: 'test', getURL: p => `chrome-extension://test/${p}`, onMessage: { addListener() {} } }, storage: { local: { get: async k => ({ [k]: state }) } },
    tabs: { create: async opts => { calls.push(opts); return { id: 9 }; }, get: async () => ({ url: 'https://x.com/writer', status: 'complete' }) },
    scripting: { executeScript: async opts => { calls.push(opts); return [{ frameId: 0, result: { status: 'confirmation-open', message: 'await user' } }]; } } };
  const reader = installReader(api), ui = { id: 'test', url: 'chrome-extension://test/suite/index.html' };
  const request = { type: 'X_SUITE_READER_BLOCK_PREPARE', account: 'alice', handle: 'writer' };
  const content = { id: 'test', url: 'https://x.com/alice', tab: { id: 1, url: 'https://x.com/alice' } };
  assert.equal((await reader.message(request, content)).ok, false);
  assert.equal((await reader.message({ ...request, url: 'https://evil.invalid/writer' }, ui)).ok, false);
  assert.equal((await reader.message({ ...request, handle: '__proto__' }, ui)).ok, false);
  assert.equal(calls.length, 0);
  assert.equal((await reader.message(request, ui)).status, 'confirmation-open');
  assert.equal(calls[0].url, 'https://x.com/writer'); assert.deepEqual(calls[1].target, { tabId: 9, frameIds: [0] }); assert.equal(calls[1].world, 'ISOLATED'); assert.deepEqual(calls[1].args, ['alice', 'writer']);
});
test('new tab blank transition waits for the exact pending profile and only injects after target completion', async () => {
  const state = C.emptyState(); C.ensureAccount(state, 'alice'); let reads = 0, injections = 0;
  let steps = [
    { url: 'about:blank', pendingUrl: 'https://x.com/writer', status: 'complete' },
    { url: '', pendingUrl: 'https://x.com/writer', status: 'loading' },
    { url: 'https://x.com/writer', status: 'loading' },
    { url: 'https://x.com/writer', status: 'complete' },
  ];
  const api = { runtime: { id: 'test', getURL: p => `chrome-extension://test/${p}`, onMessage: { addListener() {} } }, storage: { local: { get: async k => ({ [k]: state }) } },
    tabs: { create: async () => ({ id: 9 }), get: async () => { reads++; return steps.shift(); } },
    scripting: { executeScript: async () => { injections++; assert.equal(reads, 4); return [{ frameId: 0, result: { status: 'confirmation-open' } }]; } } };
  const reader = installReader(api), ui = { id: 'test', url: 'chrome-extension://test/suite/index.html' }, request = { type: 'X_SUITE_READER_BLOCK_PREPARE', account: 'alice', handle: 'writer' };
  assert.equal((await reader.message(request, ui)).status, 'confirmation-open'); assert.equal(injections, 1);
  for (const transition of [
    { url: 'about:blank', pendingUrl: 'https://x.com/other', status: 'complete' },
    { url: 'about:blank', status: 'complete' },
    { url: 'https://evil.invalid/', pendingUrl: 'https://x.com/writer', status: 'loading' },
    { url: 'https://x.com/other', pendingUrl: 'https://x.com/writer', status: 'loading' },
    { url: 'https://x.com/writer', pendingUrl: 'https://x.com/other', status: 'complete' },
  ]) {
    steps = [transition]; assert.equal((await reader.message(request, ui)).status, 'profile-only'); assert.equal(injections, 1);
  }
});
