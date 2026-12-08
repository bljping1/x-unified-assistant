import test from 'node:test';
import assert from 'node:assert/strict';
import { mountXHotspots } from '../extension/suite/x-hotspots-ui.js';

// A small DOM substitute keeps these lifecycle checks offline and dependency-free.
class Element {
  constructor(tag, ownerDocument) {
    Object.assign(this, { tagName: tag.toUpperCase(), ownerDocument, children: [], dataset: {}, attributes: {}, listeners: new Map(), className: '', value: '', disabled: false, text: '' });
    this.classList = { toggle: (name, enabled) => {
      const classes = new Set(this.className.split(' ').filter(Boolean));
      if (enabled) classes.add(name); else classes.delete(name);
      this.className = [...classes].join(' ');
    } };
  }
  set innerHTML(_) { throw new Error('Remote markup must not enter innerHTML'); }
  set textContent(value) { this.text = String(value); this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.text = ''; this.children = children; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(listener); }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
  emit(type) { for (const listener of this.listeners.get(type) || []) listener({ target: this, currentTarget: this }); }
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
  const document = { createElement: tag => new Element(tag, document), querySelector: selector => document.head.querySelector(selector) };
  document.hidden = false;
  document.listeners = new Map();
  document.addEventListener = Element.prototype.addEventListener;
  document.removeEventListener = Element.prototype.removeEventListener;
  document.emit = Element.prototype.emit;
  document.head = document.createElement('head');
  return document.createElement('main');
}

test('automatic checks run every three minutes only while visible and stop on disposal', async () => {
  const root = dom(), calls = [], scheduled = new Map(); let timerId = 0;
  const timers = { setTimeout(fn, ms) { scheduled.set(++timerId, { fn, ms }); return timerId; }, clearTimeout(id) { scheduled.delete(id); } };
  const api = { runtime: { async sendMessage(message) { calls.push(message); return reply(snapshot()); } } };
  const view = mountXHotspots(root, { api, timers }); await settle();
  assert.equal(calls.length, 2); assert.equal(scheduled.size, 1);
  const [id, timer] = [...scheduled][0]; assert.equal(timer.ms, 180000);
  scheduled.delete(id); timer.fn(); await settle();
  assert.equal(calls.length, 3); assert.equal(calls.at(-1).force, false);
  root.ownerDocument.hidden = true; root.ownerDocument.emit('visibilitychange');
  assert.equal(scheduled.size, 0); assert.equal(calls.length, 3);
  root.ownerDocument.hidden = false; root.ownerDocument.emit('visibilitychange'); await settle();
  assert.equal(calls.length, 4); assert.equal(scheduled.size, 1);
  view.dispose(); assert.equal(scheduled.size, 0);
  root.ownerDocument.emit('visibilitychange'); await settle(); assert.equal(calls.length, 4);
});

test('opening the workbench in a hidden tab reads cache without starting a network refresh', async () => {
  const root = dom(), calls = [], scheduled = new Map(); root.ownerDocument.hidden = true;
  const timers = { setTimeout(fn, ms) { scheduled.set(1, {fn,ms}); return 1; }, clearTimeout(id) { scheduled.delete(id); } };
  const api = { runtime: { async sendMessage(message) { calls.push(message); return reply(snapshot()); } } };
  const view = mountXHotspots(root, { api, timers }); await settle();
  assert.deepEqual(calls, [{type:'X_SUITE_X_HOTSPOTS_GET'}]); assert.equal(scheduled.size, 0);
  root.ownerDocument.hidden = false; root.ownerDocument.emit('visibilitychange'); await settle();
  assert.equal(calls.at(-1).type, 'X_SUITE_X_HOTSPOTS_REFRESH'); assert.equal(scheduled.size, 1);
  view.dispose();
});
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const settle = () => new Promise(resolve => setImmediate(resolve));
const post = (overrides = {}) => ({ id: '100', handle: 'author', name: '作者', text: 'AI 开发经验', url: 'https://x.com/author/status/100', rank: 7, views: 100, viewsPerHour: 20, likes: 0, ageHours: 1.5, category: 'ai_coding', ...overrides });
const snapshot = (overrides = {}) => ({ boards: { rate: [post()], views: [post({ id: '200', text: '财经观察', rank: 3, category: 'finance', url: 'https://x.com/author/status/200' })] }, fetchedAt: 1700000000000, sourceUpdatedAt: 1699999000000, lastAttemptAt: 1700000000000, error: null, excluded: { rate: 2, views: 1 }, ...overrides });
const reply = data => ({ ok: true, data });

test('cached posts keep source order and ranks, remote content is plain text, missing metrics stay unknown', async () => {
  const root = dom(), pending = deferred(), calls = [];
  const unsafeText = '<img src=x onerror=alert(1)>' + '😀'.repeat(210);
  const api = { runtime: { sendMessage: message => {
    calls.push(message);
    return calls.length === 1 ? Promise.resolve(reply(snapshot({ boards: {
      rate: [post({ rank: 9, views: 1, text: unsafeText, name: '<b>作者</b>' }),
        post({ rank: 2, views: 99999, viewsPerHour: null, likes: null, ageHours: null, url: 'javascript:alert(1)' })], views: []
    } }))) : pending.promise;
  } } };
  const view = mountXHotspots(root, { api }); await settle();
  assert.deepEqual(calls, [{ type: 'X_SUITE_X_HOTSPOTS_GET' }, { type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: false }]);
  assert.deepEqual(root.querySelectorAll('.x-hotspot-rank').map(node => node.textContent), ['9', '2']);
  const rows = root.querySelectorAll('.x-hotspot-item');
  assert.equal(rows[0].querySelector('.x-hotspot-name').textContent, '<b>作者</b>');
  assert.equal(rows[0].querySelector('.x-hotspot-text').textContent, Array.from(unsafeText).slice(0, 200).join('') + '…');
  assert.equal(root.querySelectorAll('img').length, 0); assert.equal(root.querySelectorAll('b').length, 0);
  assert.equal(root.querySelectorAll('.x-hotspot-link').length, 1);
  const link = root.querySelector('.x-hotspot-link');
  assert.equal(link.target, '_blank'); assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(rows[1].querySelectorAll('dd')[1].textContent, '未知');
  assert.equal(rows[1].querySelectorAll('dd')[2].textContent, '未知');
  assert.match(rows[1].querySelector('.x-hotspot-age').textContent, /未知（快照）/);
  assert.equal(rows[0].querySelectorAll('dd')[2].textContent, '0');
  assert.match(rows[0].querySelector('.x-hotspot-age').textContent, /约 1.5 小时（快照）/);
  assert.match(root.querySelector('.x-hotspots-intro').textContent, /第三方收录的 X 中文帖子/);
  assert.match(root.querySelector('.x-hotspots-note').textContent, /24 小时.*第三方.*3 分钟.*源排名可能不连续/);
  assert.equal(root.querySelector('.x-hotspots-source-link').href, 'https://xbangdan.com/posts/');
  view.dispose(); pending.resolve(reply(snapshot())); await settle();
});

test('board, category and keyword filters survive refresh; failed requests retain the current snapshot', async () => {
  const root = dom(), pending = deferred(), calls = [];
  const api = { runtime: { sendMessage: message => {
    calls.push(message);
    if (calls.length === 1) return Promise.resolve(reply(snapshot()));
    if (calls.length === 2) return pending.promise;
    return Promise.resolve({ ok: false, error: '模拟断网' });
  } } };
  const view = mountXHotspots(root, { api }); await settle();
  const board = root.querySelector('[aria-label="X榜单类型"]');
  const category = root.querySelector('[aria-label="X榜单赛道"]');
  const keyword = root.querySelector('[aria-label="筛选X热点关键词"]');
  assert.deepEqual(board.children.map(option => option.value), ['rate', 'views']);
  assert.deepEqual(category.children.map(option => option.value), ['all', 'ai_coding', 'finance', 'growth', 'none']);
  board.value = 'views'; board.emit('change'); category.value = 'finance'; category.emit('change');
  keyword.value = '财经'; keyword.emit('input');
  assert.equal(root.querySelectorAll('.x-hotspot-item').length, 1);
  assert.equal(root.querySelector('.x-hotspot-text').textContent, '财经观察');
  pending.resolve(reply(snapshot({ boards: { rate: [post()], views: [post({ text: '财经更新', rank: 12, category: 'finance' }), post({ text: 'AI 内容', category: 'ai_coding' })] } }))); await settle();
  assert.equal(root.querySelector('[aria-label="筛选X热点关键词"]'), keyword);
  assert.equal(keyword.value, '财经'); assert.equal(board.value, 'views'); assert.equal(category.value, 'finance');
  assert.equal(root.querySelectorAll('.x-hotspot-item').length, 1);
  assert.equal(root.querySelector('.x-hotspot-text').textContent, '财经更新');
  assert.equal(root.querySelector('.x-hotspot-rank').textContent, '12');
  root.querySelector('.x-hotspots-refresh').emit('click'); await settle();
  assert.deepEqual(calls.at(-1), { type: 'X_SUITE_X_HOTSPOTS_REFRESH', force: true });
  assert.equal(root.querySelector('.x-hotspot-text').textContent, '财经更新');
  assert.match(root.querySelector('.x-hotspots-status').textContent, /保持不变：模拟断网/);
  view.dispose();
});

test('upstream failure with empty boards retains old posts, timestamps and excluded counts', async () => {
  const root = dom(); let calls = 0;
  const api = { runtime: { sendMessage: async () => reply(++calls === 1 ? snapshot() : snapshot({ boards: { rate: [], views: [] }, error: '来源超时', fetchedAt: null, sourceUpdatedAt: null, excluded: { rate: 0, views: 0 }, skippedReason: '距离上次请求不足 3 分钟' })) } };
  const view = mountXHotspots(root, { api }); await settle();
  assert.equal(root.querySelector('.x-hotspot-text').textContent, 'AI 开发经验');
  assert.match(root.querySelector('.x-hotspots-error').textContent, /保留旧榜单：来源超时/);
  assert.match(root.querySelector('.x-hotspots-summary').textContent, /排除 2 条/);
  assert.match(root.querySelector('.x-hotspots-refresh-note').textContent, /不足 3 分钟/);
  assert.doesNotMatch(root.querySelector('.x-hotspots-metadata').textContent, /未知/);
  view.dispose();
});

for (const phase of ['get', 'refresh']) test(`dispose during ${phase} prevents follow-up requests, rendering and listener leaks`, async () => {
  const root = dom(), pending = deferred(), calls = [];
  const api = { runtime: { sendMessage: message => {
    calls.push(message);
    return phase === 'get' || calls.length === 2 ? pending.promise : Promise.resolve(reply(snapshot()));
  } } };
  const view = mountXHotspots(root, { api }); await settle();
  const before = root.textContent; view.dispose(); pending.resolve(reply(snapshot())); await settle();
  assert.equal(root.textContent, before); assert.equal(calls.length, phase === 'get' ? 1 : 2);
  for (const selector of ['[aria-label="X榜单类型"]', '[aria-label="X榜单赛道"]', '[aria-label="筛选X热点关键词"]', '.x-hotspots-refresh']) {
    assert.equal([...root.querySelector(selector).listeners.values()].reduce((total, set) => total + set.size, 0), 0);
  }
});

test('backup attribution, website and heat order stay with a retained snapshot after a failed check', async () => {
  const root = dom();
  const backup = snapshot({ source: 'lanbuzhu', sourceUpdatedAt: null });
  const api = { runtime: { sendMessage: async message => reply(message.type.endsWith('_GET') ? backup :
    snapshot({ boards: { rate: [], views: [] }, error: '两个来源暂时离线' })) } };
  const view = mountXHotspots(root, { api }); await settle();
  assert.equal(root.querySelector('.x-hotspots-source-link').href, 'https://lanbuzhu.org/data/posts');
  assert.match(root.querySelector('.eyebrow').textContent, /蓝不住/);
  assert.match(root.querySelector('.x-hotspots-summary').textContent, /热度榜/);
  assert.match(root.querySelector('.x-hotspots-error').textContent, /保留旧榜单/);
  view.dispose();
});
