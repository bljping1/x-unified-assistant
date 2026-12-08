// AI 热点来源：aihot.news 公开接口（匿名、只读，个人非商业使用免费）。不带任何账号信息。
export const AIHOT_KEY = 'xSuite.aihot.v1';
export const AIHOT_CACHE_MS = 15 * 60 * 1000, AIHOT_MIN_REFRESH_MS = 60 * 1000;
const RETRY_KEY = AIHOT_KEY + '.retry';
const PROTECTION_WAIT_MS = 60 * 60 * 1000;
const BASE = 'https://aihot.news/api/v1/';
const TYPES = new Set(['X_SUITE_AIHOT_GET', 'X_SUITE_AIHOT_REFRESH']);
const CATEGORY = { 'ai-models': '模型', 'ai-products': '产品', industry: '行业', paper: '论文', tip: '技巧', opinion: '观点' };
const text = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮]/g, '').trim().slice(0, max) : '';
function link(v) {
  if (typeof v !== 'string' || v.length > 2048) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}
const count = v => Number.isSafeInteger(v) && v >= 0 && v < 1e6 ? v : null;
export function cleanAihot(hot, picks, now = Date.now()) {
  if (!Array.isArray(hot?.items) || !Array.isArray(picks?.items)) throw Error('AIHOT 返回格式异常');
  const topics = [];
  for (const [i, it] of hot.items.slice(0, 30).entries()) {
    const title = text(it?.title, 300); if (!title) continue;
    topics.push({ rank: topics.length + 1, title, url: link(it.links?.original) || link(it.links?.aihot), aihotUrl: link(it.links?.aihot), sourceCount: count(it.sourceCount), sources: (Array.isArray(it.sourceNames) ? it.sourceNames : []).slice(0, 8).map(n => text(n, 60)).filter(Boolean), latestAt: Date.parse(it.latestAt) || null });
  }
  const items = [];
  for (const it of picks.items.slice(0, 40)) {
    const title = text(it?.title, 300); if (!title) continue;
    items.push({ rank: items.length + 1, title, summary: text(it.summary, 600), reason: text(it.reason, 200), score: count(it.score), category: CATEGORY[it.category] || '', source: text(it.source?.name, 80), url: link(it.links?.original) || link(it.links?.aihot), aihotUrl: link(it.links?.aihot), publishedAt: Date.parse(it.publishedAt) || null });
  }
  return { topics, items, fetchedAt: now };
}
export function installAihot(api, { fetcher = (...a) => fetch(...a), now = Date.now } = {}) {
  let inflight = null;
  const trusted = sender => { try { return sender?.id === api.runtime.id && new URL(sender.url).origin === new URL(api.runtime.getURL('')).origin; } catch { return false; } };
  async function getJson(path) {
    const r = await fetcher(BASE + path, { credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if ([566, 567].includes(r.status)) {
      throw Object.assign(Error(`AIHOT 接口触发站点防护（HTTP ${r.status}）`), { retryMs: PROTECTION_WAIT_MS });
    }
    if (r.status === 429) {
      const retryAfter = r.headers?.get('retry-after') || '';
      const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - now();
      const retryMs = Number.isSafeInteger(delay) ? Math.max(AIHOT_MIN_REFRESH_MS, delay) : AIHOT_MIN_REFRESH_MS;
      throw Object.assign(Error('AIHOT 接口请求过于频繁（HTTP 429）'), { retryMs });
    }
    if (!r.ok) throw Error('AIHOT 暂时不可用（' + r.status + '）');
    return r.json();
  }
  async function load(force) {
    const stored = await api.storage.local.get([AIHOT_KEY, RETRY_KEY]);
    const saved = stored[AIHOT_KEY], retry = stored[RETRY_KEY], at = now();
    const age = saved?.fetchedAt ? at - saved.fetchedAt : Infinity;
    const unavailable = (message, retryAt) => ({
      ...(saved ? { ok: true, data: saved, cached: true, warning: message } : { ok: false, error: message }),
      ...(retryAt ? { retryAt } : {}),
    });
    if (retry?.at > at) return unavailable(retry.message, retry.at);
    if (saved && (age < AIHOT_MIN_REFRESH_MS || !force && age < AIHOT_CACHE_MS)) return { ok: true, data: saved, cached: true };
    inflight ||= (async () => {
      try {
        const [hot, picks] = await Promise.allSettled([getJson('hot-topics'), getJson('items?limit=30')]);
        const failures = [hot, picks].filter(result => result.status === 'rejected').map(result => result.reason);
        if (failures.length) {
          throw failures.reduce((first, next) => (next?.retryMs || 0) > (first?.retryMs || 0) ? next : first);
        }
        const data = cleanAihot(hot.value, picks.value, now());
        await api.storage.local.set({ [AIHOT_KEY]: data });
        return { ok: true, data };
      } catch (error) {
        const message = error?.message || 'AIHOT 读取失败';
        const retryAt = error?.retryMs ? now() + error.retryMs : null;
        if (retryAt) await api.storage.local.set({ [RETRY_KEY]: { at: retryAt, message } });
        return unavailable(message, retryAt);
      }
      finally { inflight = null; }
    })();
    return inflight;
  }
  const listener = (message, sender, reply) => {
    if (!TYPES.has(message?.type)) return false;
    if (!trusted(sender)) { reply({ ok: false, error: 'AIHOT 只能从插件页面读取' }); return false; }
    load(message.type === 'X_SUITE_AIHOT_REFRESH').then(reply, e => reply({ ok: false, error: e.message })); return true;
  };
  api.runtime.onMessage.addListener(listener);
  return { dispose() { api.runtime.onMessage.removeListener(listener); } };
}
