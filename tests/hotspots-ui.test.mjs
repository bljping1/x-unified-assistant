import test from 'node:test';
import assert from 'node:assert/strict';
import { mountHotspots } from '../extension/suite/hotspots-ui.js';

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
  document.head = document.createElement('head');
  return document.createElement('main');
}
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const settle = () => new Promise(resolve => setImmediate(resolve));
const source = (overrides = {}) => ({ id: 'weibo', label: '微博', items: [{ rank: 7, title: '风险提示', url: 'https://s.weibo.com/top/summary' }], fetchedAt: 1700000000000, providerReportedUpdatedAt: 1699999000000, providerStatus: 'cache', lastAttemptAt: 1700000000000, error: null, ...overrides });
const reply = sources => ({ ok: true, sources });

test('cached content renders before refresh; filtering survives responses and failures; titles remain plain text', async () => {
  const root = dom(), pending = deferred(), calls = [];
  const title = '<img src=x onerror=alert(1)>风险';
  const api = { runtime: { sendMessage: message => {
    calls.push(message);
    if (calls.length === 1) return Promise.resolve(reply([source({ items: [{ rank: 7, title, url: 'https://s.weibo.com/top/summary' }, { rank: 9, title: '风险链接', url: 'javascript:alert(1)' }] })]));
    if (calls.length === 2) return pending.promise;
    return Promise.resolve({ ok: false, error: '模拟网络不可用' });
  } } };
  const view = mountHotspots(root, { api }); await settle();
  assert.deepEqual(calls, [{ type: 'X_SUITE_HOTSPOTS_GET' }, { type: 'X_SUITE_HOTSPOTS_REFRESH', source: 'all', force: false }]);
  const link = root.querySelector('.hotspot-link');
  assert.equal(link.textContent, title); assert.equal(link.target, '_blank'); assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(root.querySelectorAll('.hotspot-link').length, 1);
  assert.equal(root.querySelector('.hotspot-rank').textContent, '7');
  assert.equal(root.querySelectorAll('img').length, 0);
  const keyword = root.querySelector('[aria-label="筛选热点关键词"]');
  const platform = root.querySelector('[aria-label="热点平台"]');
  keyword.value = '风险'; keyword.emit('input'); platform.value = 'weibo'; platform.emit('change');
  pending.resolve(reply([source({ items: [{ rank: 4, title: '风险更新', url: 'https://s.weibo.com/top/summary' }] })])); await settle();
  assert.equal(root.querySelector('[aria-label="筛选热点关键词"]'), keyword);
  assert.equal(keyword.value, '风险'); assert.equal(platform.value, 'weibo');
  assert.equal(root.querySelectorAll('[data-hotspot-source]').length, 1);
  assert.equal(root.querySelector('.hotspot-rank').textContent, '4');
  root.querySelector('.hotspots-refresh').emit('click'); await settle();
  assert.deepEqual(calls.at(-1), { type: 'X_SUITE_HOTSPOTS_REFRESH', source: 'weibo', force: true });
  assert.equal(root.querySelector('.hotspot-link').textContent, '风险更新');
  assert.match(root.querySelector('.hotspots-status').textContent, /保持不变.*模拟网络不可用/);
  view.dispose();
});

test('a failed source retains its old items and timestamps while exposing the error and cache reason', async () => {
  const root = dom(); let calls = 0;
  const api = { runtime: { sendMessage: async () => ++calls === 1 ? reply([source()]) : reply([source({ items: [], error: '上游超时', fetchedAt: null, providerReportedUpdatedAt: null, providerStatus: null, lastAttemptAt: 1700000020000, skippedReason: '距上次尝试不足 60 秒' })]) } };
  const view = mountHotspots(root, { api }); await settle();
  assert.equal(root.querySelector('.hotspot-link').textContent, '风险提示');
  assert.match(root.querySelector('.hotspot-error').textContent, /保留旧榜单：上游超时/);
  assert.match(root.querySelector('.hotspot-refresh-note').textContent, /不足 60 秒/);
  const metadata = root.querySelector('.hotspot-metadata').textContent;
  assert.match(metadata, /助手取得：/); assert.match(metadata, /NewsNow 报告更新：/);
  assert.doesNotMatch(metadata, /未提供/); assert.match(metadata, /NewsNow 返回缓存/);
  assert.match(root.querySelector('.hotspots-note').textContent, /不是热点发布或上榜时间/);
  view.dispose();
});

test('Douyin can be filtered and refreshed while Xiaohongshu remains an ordinary external link', async () => {
  const root = dom(), calls = [];
  const allSources = [source(), source({ id: 'zhihu', label: '知乎' }), source({ id: 'baidu', label: '百度' }),
    source({ id: 'douyin', label: '抖音', items: [{ rank: 3, title: '抖音热点', url: 'https://www.douyin.com/hot/123' }] })];
  const api = { runtime: { sendMessage: async message => { calls.push(message); return reply(allSources); } } };
  const view = mountHotspots(root, { api }); await settle();
  assert.equal(root.querySelectorAll('[data-hotspot-source]').length, 4);
  const platform = root.querySelector('[aria-label="热点平台"]');
  assert.deepEqual(platform.children.map(option => option.value), ['all', 'weibo', 'zhihu', 'baidu', 'douyin']);
  platform.value = 'douyin'; platform.emit('change');
  assert.equal(root.querySelectorAll('[data-hotspot-source]').length, 1);
  assert.equal(root.querySelector('[data-hotspot-source]').dataset.hotspotSource, 'douyin');
  assert.equal(root.querySelector('.hotspot-link').textContent, '抖音热点');
  assert.equal(root.querySelector('.hotspot-rank').textContent, '3');
  root.querySelector('.hotspots-refresh').emit('click'); await settle();
  assert.deepEqual(calls.at(-1), { type: 'X_SUITE_HOTSPOTS_REFRESH', source: 'douyin', force: true });
  const external = root.querySelector('.hotspots-external');
  assert.equal(external.href, 'https://www.xiaohongshu.com/explore');
  assert.equal(external.textContent, '打开小红书'); assert.equal(external.target, '_blank');
  assert.equal(external.rel, 'noopener noreferrer');
  assert.match(root.querySelector('.hotspots-unavailable').textContent, /小红书榜单暂未接入。/);
  view.dispose();
});

for (const phase of ['get', 'refresh']) test(`dispose during ${phase} prevents async rendering and detaches listeners`, async () => {
  const root = dom(), pending = deferred(), calls = [];
  const api = { runtime: { sendMessage: message => {
    calls.push(message);
    if (phase === 'get' || calls.length === 2) return pending.promise;
    return Promise.resolve(reply([source()]));
  } } };
  const view = mountHotspots(root, { api }); await settle();
  const before = root.textContent; view.dispose();
  pending.resolve(reply([source({ items: [{ rank: 1, title: '不应写入', url: 'https://s.weibo.com/top/summary' }] })])); await settle();
  assert.equal(root.textContent, before); assert.equal(calls.length, phase === 'get' ? 1 : 2);
  for (const selector of ['[aria-label="筛选热点关键词"]', '[aria-label="热点平台"]', '.hotspots-refresh']) {
    assert.equal([...root.querySelector(selector).listeners.values()].reduce((count, set) => count + set.size, 0), 0);
  }
});
