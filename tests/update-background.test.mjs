import test from 'node:test';
import assert from 'node:assert/strict';
import {installReopen, REOPEN_KEY} from '../extension/suite/update-background.js';

function fake(store = {}) {
  const opened = [];
  return {opened, store, runtime: {getURL: p => 'chrome-extension://ext/' + p, onInstalled: {addListener() {}}},
    storage: {local: {get: async k => ({[k]: store[k]}), remove: async k => { delete store[k]; }}}, tabs: {create: async v => { opened.push(v.url); }}};
}
test('点了「重新加载扩展」：新版本起来后把工作台打开到原来那一页，只打开一次', async () => {
  const api = fake({[REOPEN_KEY]: {at: 1000, hash: '#toolbox'}}), r = installReopen(api, {now: () => 5000});
  assert.equal(await r.onInstalled({reason: 'update'}), true);
  assert.deepEqual(api.opened, ['chrome-extension://ext/suite/index.html#toolbox']);
  assert.equal(api.store[REOPEN_KEY], undefined);
  assert.equal(await r.onInstalled({reason: 'update'}), false); assert.equal(api.opened.length, 1);
});
test('没点按钮的普通更新、首次安装、过期记录、奇怪的页面名都不乱开页面', async () => {
  for (const [store, reason] of [[{}, 'update'], [{[REOPEN_KEY]: {at: 1000, hash: '#toolbox'}}, 'install'], [{[REOPEN_KEY]: {at: 1000, hash: '#toolbox'}}, 'chrome_update']]) {
    const api = fake({...store}); assert.equal(await installReopen(api, {now: () => 5000}).onInstalled({reason}), false); assert.deepEqual(api.opened, []);
  }
  const old = fake({[REOPEN_KEY]: {at: 1000, hash: '#toolbox'}}); assert.equal(await installReopen(old, {now: () => 1000 + 200000}).onInstalled({reason: 'update'}), false);
  assert.deepEqual(old.opened, []); assert.equal(old.store[REOPEN_KEY], undefined);
  const odd = fake({[REOPEN_KEY]: {at: 1000, hash: '#../../evil'}}); await installReopen(odd, {now: () => 2000}).onInstalled({reason: 'update'});
  assert.deepEqual(odd.opened, ['chrome-extension://ext/suite/index.html']);
});
