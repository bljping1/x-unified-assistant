import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as guard from '../extension/suite/creator-guard.js';
import { renderTextCards } from '../extension/suite/creator.js';

const id = 'testextensionid';
const page = { id, url: `chrome-extension://${id}/tabs/publish.html`, frameId: 0 };
const suite = { id, url: `chrome-extension://${id}/suite/index.html`, frameId: 0 };
const x = { id, url: 'https://x.com/person/status/123', frameId: 0, tab: { id: 14 } };
const makeTask = (extra = {}) => ({ platforms: [{ name: 'DYNAMIC_OKJIKE' }], isAutoPublish: false, data: { title: '测试标题', content: '测试正文', images: [], tags: [] }, ...extra });

test('source guard rejects other origins, other extensions and subframes', () => {
  assert.equal(guard.isCreatorSender(page, id), true);
  assert.equal(guard.isCreatorSender(x, id), true);
  for (const invalid of [{ ...x, frameId: 1 }, { ...x, id: 'other' }, { ...x, tab: undefined }, { ...x, url: 'https://x.com.evil.test/' }, { ...x, url: 'http://x.com/' }, { ...page, url: 'https://example.org' }]) assert.equal(guard.isCreatorSender(invalid, id), false);
  assert.equal(guard.isPublishPage(suite, id), false);
});

test('URL allowlist denies scripts, private networks, other extension blobs and SVG data', () => {
  assert.equal(guard.isSafeXUrl('https://x.com/person/status/123'), true);
  assert.equal(guard.isSafeXUrl('https://x.com@evil.test/'), false);
  for (const invalid of ['http://127.0.0.1/private', 'https://pbs.twimg.com.evil.test/a.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'blob:chrome-extension://other/uuid', 'https://user:pass@pbs.twimg.com/a.png']) assert.equal(guard.isSafeMediaUrl(invalid, id), false);
  for (const valid of ['https://pbs.twimg.com/media/test.jpg?name=orig', 'https://video.twimg.com/test.mp4', 'data:image/png;base64,aGVsbG8=', `blob:chrome-extension://${id}/uuid`]) assert.equal(Boolean(guard.isSafeMediaUrl(valid, id)), true);
  assert.equal(guard.isSafeRemoteImage('https://video.twimg.com/a.mp4'), false);
});

test('normalization drops attacker-controlled destination URL and requires appropriate media', () => {
  const result = guard.normalizePublishData(makeTask({ platforms: [{ name: 'DYNAMIC_OKJIKE', injectUrl: 'https://evil.test' }] }), id);
  assert.deepEqual(result.platforms, [{ name: 'DYNAMIC_OKJIKE' }]);
  assert.equal(result.isAutoPublish, false);
  assert.throws(() => guard.normalizePublishData(makeTask({ platforms: [{ name: 'DYNAMIC_DOUYIN' }] }), id), /需要图片/);
  assert.throws(() => guard.normalizePublishData(makeTask({ platforms: [{ name: 'VIDEO_OKJIKE' }] }), id), /素材/);
  assert.throws(() => guard.normalizePublishData(makeTask({ platforms: [{ name: 'UNKNOWN' }] }), id), /支持名单/);
  assert.throws(() => guard.normalizePublishData(makeTask({ platforms: [{ name: 'VIDEO_OKJIKE' }, { name: 'DYNAMIC_OKJIKE' }] }), id), /混用/);
});

test('publish requires confirmation of the current content, correct page and an unused task', () => {
  const task = guard.normalizePublishData(makeTask(), id);
  const pending = { taskId: 'abc', data: task, createdAt: Date.now(), used: false };
  const message = { taskId: 'abc', data: task, confirmation: { reviewed: true } };
  assert.equal(guard.assertPublishConfirmation(message, page, id, pending).isAutoPublish, false);
  assert.throws(() => guard.assertPublishConfirmation(message, x, id, pending), /确认页/);
  assert.throws(() => guard.assertPublishConfirmation({ ...message, confirmation: {} }, page, id, pending), /核对/);
  assert.throws(() => guard.assertPublishConfirmation({ ...message, data: { ...task, isAutoPublish: true } }, page, id, pending), /自动发布/);
  assert.throws(() => guard.assertPublishConfirmation({ ...message, data: { ...task, data: { ...task.data, content: 'changed' } } }, page, id, pending), /内容已变化/);
  assert.throws(() => guard.assertPublishConfirmation(message, page, id, { ...pending, used: true }), /已过期或已执行/);
  assert.throws(() => guard.assertPublishConfirmation(message, page, id, { ...pending, createdAt: 1 }), /已过期或已执行/);
});

test('card pagination preserves Unicode code points and bounds every page', () => {
  const body = '中文🙂abcd'.repeat(70);
  const pages = guard.paginateCardText(body, { columns: 8, rows: 3 });
  assert.ok(pages.length > 1);
  assert.ok(pages.every(page => page.length <= 3));
  assert.equal(pages.flat().join(''), body);
  assert.ok(pages.flat().every(line => !/[\uD800-\uDBFF]$/.test(line)));
  assert.deepEqual(guard.paginateCardText('第一段\n\n第二段', { rows: 2 }), [['第一段', ''], ['第二段']]);
});

test('Canvas card renderer produces multiple downloadable images without truncating body', () => {
  const drawn = [];
  const documentRef = { createElement() { return { getContext() { return { measureText: text => ({ width: Array.from(text).length * 40 }), fillRect() {}, fillText: (text, x, y) => drawn.push({ text, x, y }) }; }, toDataURL: () => 'data:image/png;base64,aGVsbG8=' }; } };
  const body = '正文测试'.repeat(500);
  const result = renderTextCards({ content: body, title: '', fontSize: 40, footer: '' }, documentRef);
  assert.ok(result.length > 1);
  assert.equal(result.every(item => item.type === 'image/png' && item.name.endsWith('.png')), true);
  const bodyText = drawn.filter(item => item.x === 72 && item.y < 1375).map(item => item.text).join('');
  assert.equal(bodyText, body);
});

async function mockWorker() {
  const source = (await readFile(new URL('../extension/static/background/index.js', import.meta.url), 'utf8')).replace(/^import .*\n/, '');
  let listener; let nextTab = 1; const store = {}, tabs = [], injections = [];
  const chrome = {
    runtime: { id, getURL: path => `chrome-extension://${id}/${path}`, onMessage: { addListener: fn => { listener = fn; } }, sendMessage: async () => ({ ok: true }) },
    storage: { session: { get: async key => structuredClone({ [key]: store[key] }), set: async values => Object.assign(store, structuredClone(values)) } },
    windows: { create: async options => ({ id: 11, ...options }), update: async () => ({}), get: async () => ({}), onRemoved: { addListener() {}, removeListener() {} } },
    tabs: { create: async options => { const tab = { id: nextTab++, ...options }; tabs.push(tab); return tab; }, onUpdated: { addListener: fn => queueMicrotask(() => fn(nextTab - 1, { status: 'complete' })), removeListener() {} }, update: async () => ({}), get: async id => tabs.find(tab => tab.id === id), group: async () => 1, remove: async () => {} },
    tabGroups: { update: async () => {} }, scripting: { executeScript: async options => { injections.push(options); return [{ result: null }]; } }
  };
  const context = { creatorGuard: guard, chrome, URL, console, crypto: globalThis.crypto, Uint8Array, btoa, fetch: async () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } }), setTimeout: fn => setTimeout(fn, 0), clearTimeout, queueMicrotask };
  vm.runInNewContext(source, context, { timeout: 1000 });
  const dispatch = (message, sender = suite) => new Promise((resolve, reject) => { const result = listener(message, sender, resolve); if (result === false && !message.action?.startsWith('X_DIST_')) resolve(undefined); setTimeout(() => reject(new Error('mock timeout')), 1500).unref(); });
  return { dispatch, tabs, injections, store };
}

test('bundled worker starts without DOM/FileReader; blocks forged sender before side effects', async () => {
  const worker = await mockWorker();
  const result = await worker.dispatch({ action: 'X_DIST_OPEN_PUBLISH', data: makeTask() }, { ...x, frameId: 2 });
  assert.equal(result.ok, false); assert.equal(worker.tabs.length, 0);
  const image = await worker.dispatch({ action: 'X_DIST_FETCH_IMAGE_DATA', url: 'https://pbs.twimg.com/media/test.png' });
  assert.equal(image.ok, true); assert.match(image.dataUrl, /^data:image\/png;base64,/);
  const invalid = await worker.dispatch({ action: 'X_DIST_FETCH_IMAGE_DATA', url: 'https://127.0.0.1/private' });
  assert.equal(invalid.ok, false);
});

test('mock Chrome task resets old auto=true, requires confirm page, and runs at most once', async () => {
  const worker = await mockWorker();
  const opened = await worker.dispatch({ action: 'X_DIST_OPEN_PUBLISH', data: makeTask({ isAutoPublish: true }) }, x);
  assert.equal(opened.ok, true);
  const query = await worker.dispatch({ action: 'X_DIST_PUBLISH_REQUEST_SYNC_DATA' }, page);
  assert.equal(query.syncData.isAutoPublish, false);
  const request = { action: 'X_DIST_PUBLISH_NOW', taskId: query.taskId, data: query.syncData, confirmation: { reviewed: true } };
  assert.equal((await worker.dispatch(request, x)).ok, false);
  const results = await Promise.all([worker.dispatch(request, page), worker.dispatch(request, page)]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(worker.tabs.length, 1);
  assert.equal(worker.tabs[0].url, 'https://web.okjike.com');
  assert.equal(worker.injections[0].args[0].isAutoPublish, false);
});

test('original card editor no longer restores saved automatic publishing preference', async () => {
  const bundle = await readFile(new URL('../extension/suite/x-cards.js', import.meta.url), 'utf8');
  assert.equal(bundle.includes('"boolean"==typeof e[v]&&G(e[v])'), false);
  assert.ok(bundle.includes('G(!1),'));
  assert.ok(bundle.includes('if(!e.isTrusted)return;'));
  assert.match(bundle, /"9Kc2Z":\[function\(e,t,r\)\{e\("~contents\/x"\)/);
  const html = await readFile(new URL('../extension/tabs/publish.html', import.meta.url), 'utf8');
  assert.match(html, /creator-publish\.js/);
  assert.doesNotMatch(html, /publish\.4d5f7725\.js/);
});

test('a title that cannot fit is rejected instead of silently truncated', () => {
  const documentRef = { createElement() { return { getContext() { return { measureText: text => ({ width: Array.from(text).length * 52 }), fillRect() {}, fillText() {} }; }, toDataURL: () => 'data:image/png;base64,aGVsbG8=' }; } };
  assert.throws(() => renderTextCards({ content: '正文', title: '很长标题'.repeat(40), ratio: '16:9' }, documentRef), /标题.*过长/);
});
