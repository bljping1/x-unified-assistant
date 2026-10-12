import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/suite/interactions-core.js';
import { mountInteractionRanking } from '../extension/suite/interaction-ranking-ui.js';

// Offline DOM surface for rendered text, controls, and mount/dispose behavior.
class Element {
  constructor(tag, ownerDocument) {
    Object.assign(this, { tagName: tag.toUpperCase(), ownerDocument, children: [], dataset: {}, attributes: {}, listeners: new Map(), className: '', value: '', text: '' });
    this.classList = { toggle: (name, enabled) => {
      const values = new Set(this.className.split(' ').filter(Boolean));
      if (enabled) values.add(name); else values.delete(name);
      this.className = [...values].join(' ');
    } };
  }
  set innerHTML(_) { throw Error('Markup insertion is forbidden'); }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.text = ''; this.children = children; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  emit(type) { for (const fn of this.listeners.get(type) || []) fn({ target: this }); }
  matches(selector) {
    if (selector.startsWith('.')) return this.className.split(' ').includes(selector.slice(1));
    const attr = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attr) {
      const value = attr[1].startsWith('data-') ? this.dataset[attr[1].slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] : this.attributes[attr[1]];
      return attr[2] == null ? value != null : value === attr[2];
    }
    return this.tagName === selector.toUpperCase();
  }
  querySelectorAll(selector) { return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
function dom() {
  const doc = { createElement: tag => new Element(tag, doc), querySelector: selector => doc.head.querySelector(selector) };
  doc.head = doc.createElement('head'); return doc.createElement('main');
}
const C = globalThis.XSuiteInteractionsCore, NOW = Date.UTC(2026, 8, 28), DAY = 86400000;
const settle = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return {promise, resolve}; };
const post = (id, authorId, extra = {}) => ({ id, authorId, authorHandle: {1: 'alice', 2: 'bob', 3: 'carol', 9: 'other'}[authorId] || 'user' + authorId, ...extra });
function samples() {
  const state = C.emptyState();
  C.apply(state, {accountId: '1', handle: 'alice'}, {posts: [post('100', '2', {favorited: true}), post('101', '2', {favorited: true}), post('102', '3', {replyToId: '1'}), post('103', '3', {replyToId: '1'}), post('104', '3', {replyToId: '1'})], users: []}, NOW - DAY);
  return state;
}
function harness(state, respond) {
  const calls = [], listeners = new Set();
  const api = { runtime: {sendMessage: async message => {
    calls.push(message); return respond ? respond(message, calls.length) : {ok: true, data: C.ranking(state, message, NOW)};
  }}, storage: {onChanged: {addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn)}} };
  return {api, calls, listeners};
}
const control = (root, name) => root.querySelector(`[aria-label="互动排名${name}"]`);
const ids = root => root.querySelectorAll('[data-target-id]').map(row => row.dataset.targetId);

test('sort, first-record window, and local account controls request and render the selected ranking', async () => {
  const state = samples();
  C.apply(state, {accountId: '9', handle: 'other'}, {posts: [post('105', '2', {favorited: true})], users: []}, NOW - 40 * DAY);
  const root = dom(), h = harness(state), view = mountInteractionRanking(root, {api: h.api}); await settle();
  assert.deepEqual(ids(root), ['3', '2']);
  assert.equal(control(root, '观察账号').value, '1');
  assert.deepEqual(control(root, '观察账号').children.map(node => node.textContent), ['@alice', '@other']);
  assert.match(root.querySelector('.ir-observer').textContent, /@alice/);
  assert.doesNotMatch(root.querySelector('.ir-observer').textContent, /ID/);
  assert.equal(root.querySelectorAll('.ir-author')[0].querySelectorAll('small').length, 0);
  const details = root.querySelector('details');
  assert.equal(details.querySelector('summary').textContent, '统计口径'); assert.equal(details.getAttribute('open'), null);
  assert.match(details.textContent, /不是互动实际发生时间/);
  const sort = control(root, '排序'); sort.value = 'outgoing'; sort.emit('change'); await settle();
  assert.deepEqual(ids(root), ['2', '3']);
  assert.equal(h.calls.at(-1).sort, 'outgoing'); assert.equal(h.calls.at(-1).page, 0);
  sort.value = 'incoming'; sort.emit('change'); await settle(); assert.deepEqual(ids(root), ['3', '2']);
  const accounts = control(root, '观察账号'); accounts.value = '9'; accounts.emit('change'); await settle();
  assert.deepEqual(ids(root), ['2']); assert.equal(h.calls.at(-1).accountId, '9');
  const window = control(root, '首次记录窗口');
  assert.deepEqual(window.children.map(node => node.value), ['all', '7', '30', '90']);
  window.value = '7'; window.emit('change'); await settle();
  assert.equal(h.calls.at(-1).windowDays, 7); assert.deepEqual(ids(root), []);
  assert.match(root.querySelector('.ir-empty').textContent, /所选账号和窗口内暂无/);
  assert.ok(h.calls.every(call => call.type === 'X_SUITE_INTERACTIONS_RANKING_GET'));
  view.dispose();
});

test('empty state explains local observations without claiming zero or initiating collection', async () => {
  const root = dom(), h = harness(C.emptyState()), view = mountInteractionRanking(root, {api: h.api}); await settle();
  assert.equal(h.calls.length, 1); assert.equal(control(root, '观察账号').disabled, true);
  assert.match(root.querySelector('.ir-empty').textContent, /不会自动补抓历史/);
  assert.match(root.querySelector('.ir-heading').textContent, /未知不等于 0/);
  assert.equal(root.querySelector('.ir-pager').hidden, true);
  root.querySelector('.ir-refresh').emit('click'); await settle(); assert.equal(h.calls.length, 2);
  view.dispose();
});

test('pagination preserves ranks and sort changes return to the first page', async () => {
  const state = C.emptyState();
  C.apply(state, {accountId: '1', handle: 'alice'}, {posts: Array.from({length: 55}, (_, i) => post(String(i + 100), String(i + 10), {favorited: true})), users: []}, NOW);
  const root = dom(), h = harness(state), view = mountInteractionRanking(root, {api: h.api}); await settle();
  const [previous, next] = root.querySelector('.ir-pager').querySelectorAll('button');
  assert.equal(ids(root).length, 50); assert.equal(previous.disabled, true); assert.equal(next.disabled, false);
  next.emit('click'); await settle();
  assert.equal(h.calls.at(-1).page, 1); assert.equal(ids(root).length, 5); assert.equal(root.querySelector('.ir-rank').textContent, '51');
  assert.equal(previous.disabled, false); assert.equal(next.disabled, true);
  const sort = control(root, '排序'); sort.value = 'outgoing'; sort.emit('change'); await settle();
  assert.equal(h.calls.at(-1).page, 0); assert.equal(root.querySelector('.ir-rank').textContent, '1');
  view.dispose();
});

test('unknown counts stay explicit; conflicting and hostile handles never become links or markup', async () => {
  const data = C.ranking(samples(), {}, NOW), malicious = '<img src=x onerror=alert(1)>';
  data.rows[0].handle = malicious; data.rows[0].handleConflict = true;
  data.rows[1].handleConflict = true;
  data.accounts.push({...data.accounts[0], accountId: '4'});
  const root = dom(), h = harness(null, () => ({ok: true, data}));
  const staticLink = root.ownerDocument.createElement('link'); staticLink.dataset.interactionRankingCss = 'true'; root.ownerDocument.head.append(staticLink);
  const view = mountInteractionRanking(root, {api: h.api}); await settle();
  assert.equal(root.ownerDocument.head.querySelectorAll('link').length, 1);
  assert.equal(root.querySelectorAll('img').length, 0); assert.equal(root.querySelectorAll('a').length, 0);
  assert.ok(root.querySelectorAll('.ir-author').every(author => /ID [23]/.test(author.textContent)));
  assert.match(root.querySelector('.ir-author').textContent, /<img/);
  assert.ok(root.querySelectorAll('.ir-difference').every(cell => cell.textContent === '未知'));
  assert.ok(control(root, '观察账号').children.every(option => /ID [14]/.test(option.textContent)));
  view.dispose();
});

test('latest request wins; failed reads retain rows; disposal detaches all observers and ignores late results', async () => {
  const state = samples(), first = deferred(), pendingDispose = deferred();
  const root = dom(), h = harness(state, (message, count) => {
    if (count === 1) return first.promise;
    if (count === 3) return {ok: false, error: '模拟读取失败'};
    if (count === 4) return pendingDispose.promise;
    return {ok: true, data: C.ranking(state, message, NOW)};
  });
  const view = mountInteractionRanking(root, {api: h.api});
  const sort = control(root, '排序'); sort.value = 'outgoing'; sort.emit('change'); await settle();
  assert.deepEqual(ids(root), ['2', '3']);
  first.resolve({ok: true, data: C.ranking(state, {sort: 'incoming'}, NOW)}); await settle(); assert.deepEqual(ids(root), ['2', '3']);
  root.querySelector('.ir-refresh').emit('click'); await settle();
  assert.deepEqual(ids(root), ['2', '3']); assert.match(root.querySelector('.ir-status').textContent, /已有结果保留.*模拟读取失败/);
  for (const fn of h.listeners) { fn({'unrelated': {}}, 'local'); fn({'xSuite.interactions.v1': {}}, 'sync'); }
  assert.equal(h.calls.length, 3);
  for (const fn of h.listeners) fn({'xSuite.interactions.v1': {}}, 'local');
  const before = root.textContent; view.dispose();
  assert.equal(h.listeners.size, 0);
  pendingDispose.resolve({ok: true, data: C.ranking(C.emptyState(), {}, NOW)}); await settle();
  assert.equal(root.textContent, before);
  for (const node of root.querySelectorAll('select').concat(root.querySelectorAll('button'))) {
    assert.equal([...node.listeners.values()].reduce((n, fns) => n + fns.size, 0), 0);
    node.emit('change'); node.emit('click');
  }
  assert.equal(h.calls.length, 4);
});
