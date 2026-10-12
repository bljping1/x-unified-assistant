// Public NewsNow metadata only. No X account, cookies, or AI calls are involved.
export const HOTSPOT_SOURCES = Object.freeze([
  { id: 'weibo', label: '微博热搜', domains: ['weibo.com', 'weibo.cn'] },
  { id: 'zhihu', label: '知乎热榜', domains: ['zhihu.com'] },
  { id: 'baidu', label: '百度热搜', domains: ['baidu.com'] },
  { id: 'douyin', label: '抖音热榜', domains: ['douyin.com'] },
]);
export const HOTSPOT_KEY = 'xSuite.hotspots.newsnow.v1.';
export const AUTO_CACHE_MS = 15 * 60 * 1000;
export const MIN_REFRESH_MS = 60 * 1000;
const ENDPOINT = 'https://newsnow.busiyi.world/api/s';
const TYPES = new Set(['X_SUITE_HOTSPOTS_GET', 'X_SUITE_HOTSPOTS_REFRESH']);

function sourceFor(id) {
  const source = HOTSPOT_SOURCES.find(source => source.id === id);
  if (!source) throw new Error('不支持的热点平台');
  return source;
}

function validTime(value, now) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= now + 300000 ? value : null;
}

function safeLink(value, source) {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (!source.domains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))) return null;
    return url.href;
  } catch { return null; }
}

function cleanItems(items, source, saved = false) {
  if (!Array.isArray(items) || items.length > 1000) throw new Error('热点返回的数据格式异常');
  const result = [];
  for (const [index, item] of items.slice(0, 100).entries()) {
    if (!item || typeof item.title !== 'string') continue;
    const title = item.title.trim().slice(0, 500), url = safeLink(item.url, source);
    const rank = saved ? item.rank : index + 1;
    if (title && url && Number.isInteger(rank) && rank > 0 && rank <= 100) result.push({ rank, title, url });
  }
  return result;
}

export function normalizeNewsNow(payload, id, fetchedAt) {
  const source = sourceFor(id);
  if (!payload || !['success', 'cache'].includes(payload.status) || payload.id !== id) throw new Error('NewsNow 暂未返回有效榜单');
  const items = cleanItems(payload.items, source);
  if (!items.length) throw new Error('NewsNow 未返回可用条目，已保留上次榜单');
  return {
    id, label: source.label, items, fetchedAt,
    // NewsNow may report "success" and the current time even for cached data.
    providerReportedUpdatedAt: validTime(payload.updatedTime, fetchedAt),
    providerStatus: payload.status, lastAttemptAt: fetchedAt, error: null,
  };
}

function empty(source) {
  return { id: source.id, label: source.label, items: [], fetchedAt: null, providerReportedUpdatedAt: null, providerStatus: null, lastAttemptAt: null, error: null };
}

export function installHotspots(api, { fetchImpl = (...args) => globalThis.fetch(...args), now = Date.now, timeoutMs = 12000 } = {}) {
  const pending = new Map();
  const trustedURL = new URL(api.runtime.getURL('suite/index.html'));
  const xOrigins = new Set(['https://x.com', 'https://twitter.com']);
  function senderContext(sender) {
    if (sender?.id !== api.runtime.id || (sender.frameId != null && sender.frameId !== 0)) return null;
    try {
      const url = new URL(sender.url);
      if (url.username || url.password) return null;
      if (url.protocol === trustedURL.protocol && url.host === trustedURL.host && url.pathname === trustedURL.pathname) return 'ui';
      if (sender.frameId !== 0 || !Number.isSafeInteger(sender.tab?.id) || sender.tab.id < 0 || !xOrigins.has(url.origin)) return null;
      const tabURL = new URL(sender.tab.url);
      return !tabURL.username && !tabURL.password && xOrigins.has(tabURL.origin) && tabURL.origin === url.origin ? 'content' : null;
    } catch { return null; }
  }
  async function read(source) {
    const key = HOTSPOT_KEY + source.id, saved = (await api.storage.local.get(key))[key];
    if (!saved) return empty(source);
    try {
      if (saved.id !== source.id || !Array.isArray(saved.items)) throw new Error('bad cache');
      const current = now(), items = cleanItems(saved.items, source, true);
      const fetchedAt = validTime(saved.fetchedAt, current);
      if (saved.items.length && (!items.length || !fetchedAt)) throw new Error('bad cache');
      return {
        ...empty(source), items, fetchedAt,
        providerReportedUpdatedAt: validTime(saved.providerReportedUpdatedAt, current),
        providerStatus: ['cache', 'success'].includes(saved.providerStatus) ? saved.providerStatus : null,
        lastAttemptAt: validTime(saved.lastAttemptAt, current),
        error: typeof saved.error === 'string' ? saved.error.slice(0, 300) : null,
      };
    } catch { return { ...empty(source), error: '本机热点缓存格式异常，请刷新榜单' }; }
  }
  async function refreshOne(source, force) {
    if (pending.has(source.id)) return pending.get(source.id);
    const job = (async () => {
      const previous = await read(source), startedAt = now();
      if (previous.lastAttemptAt && startedAt - previous.lastAttemptAt < MIN_REFRESH_MS) {
        return { ...previous, skippedReason: '距上次请求不足 1 分钟，已保留当前榜单' };
      }
      if (!force && !previous.error && previous.items.length && startedAt - previous.fetchedAt < AUTO_CACHE_MS) {
        return { ...previous, skippedReason: '复用 15 分钟内获取的本机缓存' };
      }
      const controller = new AbortController();
      let timer, next;
      try {
        // Bound both headers and body, including a stalled response stream.
        const payload = await Promise.race([
          (async () => {
            const response = await fetchImpl(`${ENDPOINT}?id=${source.id}`, {
              method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer',
              cache: 'no-store', redirect: 'error', signal: controller.signal,
              headers: { Accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`NewsNow 请求失败（HTTP ${response.status}）`);
            const text = await response.text();
            if (text.length > 2 * 1024 * 1024) throw new Error('NewsNow 返回内容过大');
            try { return JSON.parse(text); } catch { throw new Error('NewsNow 返回的内容不是有效 JSON'); }
          })(),
          new Promise((_, reject) => {
            timer = setTimeout(() => { controller.abort(); reject(new Error('NewsNow 请求超时，请稍后重试')); }, timeoutMs);
          }),
        ]);
        next = normalizeNewsNow(payload, source.id, now());
        next.lastAttemptAt = startedAt;
      } catch (error) {
        // An unsuccessful attempt must never relabel an old snapshot as current.
        const detail = error?.name === 'AbortError' ? 'NewsNow 请求超时，请稍后重试' : String(error?.message || '网络连接失败');
        next = { ...previous, lastAttemptAt: startedAt, error: detail.slice(0, 300) };
      } finally { clearTimeout(timer); }
      await api.storage.local.set({ [HOTSPOT_KEY + source.id]: next });
      return next;
    })();
    pending.set(source.id, job);
    try { return await job; } finally { pending.delete(source.id); }
  }
  async function process(request, sender) {
    const context = senderContext(sender);
    if (!context) throw new Error('热点请求只能从助手工作台或 X 顶层页面发起');
    if (!TYPES.has(request?.type)) throw new Error('不支持的热点操作');
    if (request.type === 'X_SUITE_HOTSPOTS_GET') return { ok: true, sources: await Promise.all(HOTSPOT_SOURCES.map(read)) };
    if (request.force !== undefined && typeof request.force !== 'boolean') throw new Error('刷新参数不合法');
    if (context === 'content' && !HOTSPOT_SOURCES.some(source => source.id === request.source)) throw new Error('页面侧栏每次只能刷新一个已知热点平台');
    const id = request.source ?? 'all';
    if (id !== 'all') sourceFor(id);
    const sources = await Promise.all(HOTSPOT_SOURCES.map(source => id === 'all' || id === source.id ? refreshOne(source, request.force === true) : read(source)));
    return { ok: true, sources };
  }
  const message = (request, sender) => process(request, sender).catch(error => ({ ok: false, error: error.message }));
  const listener = (request, sender, respond) => {
    if (!TYPES.has(request?.type)) return false;
    message(request, sender).then(respond);
    return true;
  };
  api.runtime.onMessage.addListener(listener);
  return { message, dispose() { api.runtime.onMessage.removeListener?.(listener); } };
}
