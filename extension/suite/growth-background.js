import './growth-core.js';
import {readFollowingAudit, resolveAuditAccount} from './following-audit.js';
const G = globalThis.XSuiteGrowthCore;
export const GROWTH_KEY = 'xSuite.growth.v1';
export const GROWTH_GET_MESSAGE = 'X_SUITE_GROWTH_GET';
export const GROWTH_OBSERVE_MESSAGE = 'X_SUITE_GROWTH_OBSERVE';
export const GROWTH_STYLE_MESSAGE = 'X_SUITE_GROWTH_STYLE';
export const GROWTH_VIRAL_MESSAGE = 'X_SUITE_GROWTH_VIRAL';
export const FOLLOWING_AUDIT_MESSAGE = 'X_SUITE_FOLLOWING_AUDIT';
export const GROWTH_FANS_MESSAGE = 'X_SUITE_GROWTH_FANS';
// 监控账号名单（爆文页里管理）：这些账号的原创不看数字全收进爆文库。
export const WATCH_KEY = 'x-suite:watch:v1';

// Only use observations from the account currently identified in the X sidebar.
export async function readLocalHotposts(api, viewer, now) {
  const owner = G.handle(viewer);
  if (!owner) return [];
  const state = (await api.storage.local.get(GROWTH_KEY))[GROWTH_KEY];
  if (!state?.accounts || !Object.hasOwn(state.accounts, owner)) return [];
  return G.viral(state, { viewer: owner, days: 1, sort: 'time', limit: 300 }, now).rows;
}

export function installGrowth(api, { now = Date.now } = {}) {
  let queue = Promise.resolve();
  async function readState() {
    const stored = (await api.storage.local.get(GROWTH_KEY))[GROWTH_KEY];
    if (stored && (stored.version !== 1 || !stored.accounts || typeof stored.accounts !== 'object' || Array.isArray(stored.accounts))) throw Error('成长存储结构异常，已保留原数据');
    return stored ? structuredClone(stored) : G.emptyState();
  }
  function fromSuite(sender) {
    try {
      const target = new URL(api.runtime.getURL('suite/index.html')), source = new URL(sender?.url);
      return sender.id === api.runtime.id && (sender.frameId == null || sender.frameId === 0) && source.protocol === target.protocol && source.host === target.host && source.pathname === target.pathname;
    } catch { return false; }
  }
  function fromRelations(sender) {
    return sender?.id === api.runtime.id && sender.url?.split('#')[0] === api.runtime.getURL('ui/index.html');
  }
  async function process(message, sender) {
    if (message.type === GROWTH_GET_MESSAGE) {
      if (!fromSuite(sender)) throw Error('成长看板只能从助手主页面读取');
      const state = await readState(), at = now();
      const viewer = G.handle(message.viewer) || undefined;
      return { ok: true, growth: G.growth(state, { viewer, days: message.days }, at), circle: G.circle(state, { viewer, days: message.days, tier: message.tier, board: message.board }, at) };
    }
    if (message.type === GROWTH_STYLE_MESSAGE) {
      if (!fromSuite(sender)) throw Error('风格候选只能从助手主页面读取');
      const viewer = G.handle(message.viewer) || undefined;
      return { ok: true, style: G.styleCandidates(await readState(), { viewer, days: message.days ?? 60 }, now()) };
    }
    if (message.type === 'X_SUITE_ACTIVITY30_TARGETS') {
      if (!fromRelations(sender)) throw Error('请从关注体检启动检测');
      return {ok:true,...await readFollowingAudit(api,await readState(),message,now(),true)};
    }
    if (message.type === FOLLOWING_AUDIT_MESSAGE) {
      if (!fromRelations(sender) && !fromSuite(sender)) throw Error('关注体检只能从助手页面读取');
      return {ok: true, audit: await readFollowingAudit(api, await readState(), message, now())};
    }
    if (message.type === GROWTH_FANS_MESSAGE) {
      if (!fromRelations(sender) && !fromSuite(sender)) throw Error('粉丝体检只能从助手页面读取');
      let state = await readState(), viewer = G.handle(message.viewer) || undefined;
      let accounts;
      if (fromRelations(sender)) {
        const observer = await resolveAuditAccount(api, state, message);
        viewer = observer.viewer;
        accounts = observer.accounts;
        // Prevent the growth dashboard's default from selecting a different observer.
        if (!observer.account) state = G.emptyState();
      }
      const fans = G.fans(state, {viewer, level: message.level, sort: message.sort}, now());
      return {ok: true, fans: {...fans, handle: viewer || fans.handle, accounts}};
    }
    if (message.type === GROWTH_VIRAL_MESSAGE) {
      if (!fromSuite(sender)) throw Error('爆文只能从助手主页面读取');
      const watch = (await api.storage.local.get(WATCH_KEY))[WATCH_KEY], f = message.filters && typeof message.filters === 'object' ? message.filters : {};
      const pick = (k, ok) => ok(f[k]) ? f[k] : undefined;
      return { ok: true, viral: G.viral(await readState(), { viewer: G.handle(message.viewer) || undefined, watch, scope: pick('scope', v => typeof v === 'string'), days: pick('days', Number.isSafeInteger),
        level: pick('level', v => typeof v === 'string'), form: pick('form', v => typeof v === 'string'), minViews: pick('minViews', Number.isSafeInteger), minLikes: pick('minLikes', Number.isSafeInteger),
        sort: pick('sort', v => typeof v === 'string'), limit: pick('limit', Number.isSafeInteger) }, now()) };
    }
    if (sender?.id !== api.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) || new URL(sender.url).origin !== 'https://x.com') throw Error('成长数据来源异常');
    if (!G.handle(message.viewer)) throw Error('成长数据账号异常');
    const state = await readState(), watch = (await api.storage.local.get(WATCH_KEY))[WATCH_KEY];
    G.apply(state, message.viewer, message.batch, now(), { watch });
    if (JSON.stringify(state).length > 9000000) throw Error('成长记录容量已满，已有数据保留');
    await api.storage.local.set({ [GROWTH_KEY]: state });
    return { ok: true };
  }
  const listener = (message, sender, reply) => {
    if (![GROWTH_GET_MESSAGE, GROWTH_OBSERVE_MESSAGE, GROWTH_STYLE_MESSAGE, GROWTH_VIRAL_MESSAGE, GROWTH_FANS_MESSAGE, FOLLOWING_AUDIT_MESSAGE,'X_SUITE_ACTIVITY30_TARGETS'].includes(message?.type)) return false;
    const run = queue.then(() => process(message, sender)); queue = run.catch(() => {});
    run.then(reply, e => reply({ ok: false, error: e.message || '成长数据读取失败' })); return true;
  };
  api.runtime.onMessage.addListener(listener);
  return { dispose() { api.runtime.onMessage.removeListener(listener); } };
}
