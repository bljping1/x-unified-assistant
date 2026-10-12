// A third-party observed Chinese-language ranking, not an official X-wide feed.
export const X_HOTSPOT_KEY = 'xSuite.hotspots.xbangdan.v1';
export const X_MIN_REFRESH_MS = 3 * 60 * 1000;
export const X_CACHE_MS = X_MIN_REFRESH_MS;
const TYPES = new Set(['X_SUITE_X_HOTSPOTS_GET', 'X_SUITE_X_HOTSPOTS_REFRESH']);
const CATEGORIES = new Set(['ai_coding', 'finance', 'growth', 'none']);
const WEB3 = /\b(?:web3|btc|eth|bitcoin|ethereum|crypto|defi|nft|solana|usdt|usdc|airdrop|binance|okx|coinbase|memecoin)\b|比特币|以太坊|加密货币|虚拟币|币圈|炒币|链上|山寨币|稳定币|钱包地址|币安|欧易|代币/i;
const count = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : null;
const wholeCount = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
// Stored timestamps are historical observations: a changed local clock must
// not invalidate a structurally sound snapshot. New source times stay bounded
// relative to the current request clock instead.
const storedTime = value => typeof value === 'number' && Number.isFinite(value) && value > 0 && Number.isFinite(new Date(value).getTime()) ? value : null;
const time = (value, now) => storedTime(value) !== null && value <= now + 300000 ? value : null;
const CLOCK_WARNING = '检测到本机时钟回拨，已保留原榜单和时间；请求间隔按当前时钟重新计时';
const empty = () => ({ boards: { rate: [], views: [] }, excluded: { rate: 0, views: 0 }, fetchedAt: null, sourceUpdatedAt: null, lastAttemptAt: null, error: null });

function normalizeItem(value, rank, stored = false) {
  const id = value?.id, handle = stored ? value?.handle : value?.h;
  const text = stored ? value?.text : value?.t, name = stored ? value?.name : value?.n;
  if (typeof id !== 'string' || !/^\d{1,25}$/.test(id) || typeof handle !== 'string' || !/^[a-zA-Z0-9_]{1,15}$/.test(handle) || typeof text !== 'string' || !text.trim()) return null;
  if (!Number.isInteger(rank) || rank < 1 || rank > 200) return null;
  const category = stored ? value.category : value.c;
  return {
    id, handle, name: typeof name === 'string' ? name.slice(0, 100) : handle,
    text: text.trim().slice(0, 280), url: `https://x.com/${handle}/status/${id}`, rank,
    views: wholeCount(stored ? value.views : value.v), viewsPerHour: count(stored ? value.viewsPerHour : value.r),
    likes: wholeCount(stored ? value.likes : value.l), ageHours: count(stored ? value.ageHours : value.age),
    category: CATEGORIES.has(category) ? category : 'none',
  };
}

export function normalizeXBangdan(payload, fetchedAt) {
  const next = empty();
  if (!payload || !Array.isArray(payload.rate) || !Array.isArray(payload.views)) throw new Error('X榜单返回格式异常');
  for (const board of ['rate', 'views']) {
    if (payload[board].length > 1000) throw new Error('X榜单条目数量异常');
    let valid = 0;
    const seen = new Set();
    for (const [index, value] of payload[board].slice(0, 200).entries()) {
      const item = normalizeItem(value, index + 1);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id); valid++;
      // Deterministic best-effort topic exclusion; no model or account action.
      if (WEB3.test(`${value.t} ${value.n ?? ''}`)) { next.excluded[board]++; continue; }
      next.boards[board].push(item);
    }
    if (!valid) throw new Error('X榜单未返回可用推文，已保留上次榜单');
  }
  next.fetchedAt = fetchedAt;
  next.sourceUpdatedAt = typeof payload.updated === 'number' ? time(payload.updated * 1000, fetchedAt) : null;
  next.lastAttemptAt = fetchedAt;
  return next;
}

export function installXHotspots(api, { fetchImpl = (...args) => globalThis.fetch(...args), now = Date.now, timeoutMs = 12000 } = {}) {
  const trusted = new URL(api.runtime.getURL('suite/index.html'));
  const xOrigins = new Set(['https://x.com', 'https://twitter.com']);
  let pending;
  function isTrustedSender(sender) {
    if (sender?.id !== api.runtime.id || (sender.frameId != null && sender.frameId !== 0)) return false;
    try {
      const url = new URL(sender.url);
      if (url.username || url.password) return false;
      if (url.protocol === trusted.protocol && url.host === trusted.host && url.pathname === trusted.pathname) return true;
      if (sender.frameId !== 0 || !Number.isSafeInteger(sender.tab?.id) || sender.tab.id < 0 || !xOrigins.has(url.origin)) return false;
      const tabUrl = new URL(sender.tab.url);
      return !tabUrl.username && !tabUrl.password && xOrigins.has(tabUrl.origin) && url.origin === tabUrl.origin;
    } catch { return false; }
  }
  async function read() {
    const saved = (await api.storage.local.get(X_HOTSPOT_KEY))[X_HOTSPOT_KEY];
    if (!saved) return empty();
    try {
      const current = now(), result = { ...empty(), fetchedAt: storedTime(saved.fetchedAt), sourceUpdatedAt: storedTime(saved.sourceUpdatedAt), lastAttemptAt: storedTime(saved.lastAttemptAt), error: typeof saved.error === 'string' ? saved.error.slice(0, 300) : null };
      for (const board of ['rate', 'views']) {
        if (!Array.isArray(saved.boards?.[board])) throw new Error('invalid cache');
        result.boards[board] = saved.boards[board].slice(0, 200).map(item => normalizeItem(item, item?.rank, true)).filter(Boolean).filter(item => !WEB3.test(`${item.text} ${item.name}`));
        result.excluded[board] = count(saved.excluded?.[board]) ?? 0;
        if (saved.boards[board].length && (!result.fetchedAt || !result.boards[board].length)) throw new Error('invalid cache');
      }
      if (result.fetchedAt > current || result.lastAttemptAt > current) {
        const detail = result.error?.startsWith(CLOCK_WARNING) ? result.error.slice(CLOCK_WARNING.length).replace(/^；/, '') : result.error;
        result.error = [CLOCK_WARNING, detail].filter(Boolean).join('；').slice(0, 300);
      }
      return result;
    } catch { return { ...empty(), error: '本机 X榜单缓存格式异常，请刷新' }; }
  }
  async function refresh(force) {
    if (pending) return pending;
    const job = (async () => {
      const previous = await read(), startedAt = now();
      // All callers share one request-start window; force cannot bypass it.
      // A legacy cache without lastAttemptAt uses its successful fetch time.
      const lastAttemptAt = previous.lastAttemptAt ?? previous.fetchedAt;
      const clockRebased = lastAttemptAt > startedAt || previous.fetchedAt > startedAt;
      if (lastAttemptAt && startedAt >= lastAttemptAt && startedAt - lastAttemptAt < X_MIN_REFRESH_MS) return { ...previous, skippedReason: '距上次请求不足 3 分钟，保留当前榜单' };
      // Persist the request window before I/O so a restarted MV3 worker cannot
      // immediately repeat an in-flight request. GET continues to expose old data.
      await api.storage.local.set({ [X_HOTSPOT_KEY]: { ...previous, lastAttemptAt: startedAt } });
      const controller = new AbortController();
      let timer, next;
      try {
        const payload = await Promise.race([
          (async () => {
            // Match the source site's cache-busting query; the endpoint and
            // timestamp come from this worker, never from a page's message.
            const response = await fetchImpl(`https://xbangdan.com/hot.json?t=${startedAt}`, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', signal: controller.signal, headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error(`X榜单请求失败（HTTP ${response.status}），可稍后重试或查看来源网站`);
            const body = await response.text();
            if (body.length > 2 * 1024 * 1024) throw new Error('X榜单返回内容过大');
            try { return JSON.parse(body); } catch { throw new Error('X榜单返回的内容不是有效 JSON'); }
          })(),
          new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('X榜单请求超时，请稍后重试')); }, timeoutMs); }),
        ]);
        next = normalizeXBangdan(payload, now());
        if (previous.sourceUpdatedAt !== null) {
          if (next.sourceUpdatedAt === null) throw new Error('X榜单来源更新时间缺失或异常，已保留上次可核实的榜单');
          if (next.sourceUpdatedAt < previous.sourceUpdatedAt) throw new Error('X榜单来源时间早于本机已有快照，已保留较新的榜单');
        }
        next.lastAttemptAt = startedAt;
      } catch (error) { next = { ...previous, lastAttemptAt: startedAt, error: [clockRebased ? CLOCK_WARNING : null, String(error?.message || '网络连接失败')].filter(Boolean).join('；').slice(0, 300) }; }
      finally { clearTimeout(timer); }
      await api.storage.local.set({ [X_HOTSPOT_KEY]: next });
      return next;
    })();
    pending = job;
    try { return await job; } finally { pending = null; }
  }
  async function process(request, sender) {
    if (!isTrustedSender(sender)) throw new Error('X榜单请求只能从助手页面或 X 顶层页面发起');
    if (!TYPES.has(request?.type)) throw new Error('不支持的 X榜单操作');
    if (request.type === 'X_SUITE_X_HOTSPOTS_GET') return { ok: true, data: await read() };
    if (request.force !== undefined && typeof request.force !== 'boolean') throw new Error('刷新参数不合法');
    return { ok: true, data: await refresh(request.force === true) };
  }
  const message = (request, sender) => process(request, sender).catch(error => ({ ok: false, error: error.message }));
  const listener = (request, sender, respond) => { if (!TYPES.has(request?.type)) return false; message(request, sender).then(respond); return true; };
  api.runtime.onMessage.addListener(listener);
  return { message, dispose() { api.runtime.onMessage.removeListener?.(listener); } };
}
