import './interactions-core.js';
import { createAccountProbe } from '../src/extension/account-probe.js';
const C = globalThis.XSuiteInteractionsCore;
export const INTERACTIONS_KEY = 'xSuite.interactions.v1';
export const INTERACTIONS_RANKING_MESSAGE = 'X_SUITE_INTERACTIONS_RANKING_GET';
function probeFailure(result, owner, viewer) {
  let reason = result?.reason || owner?.identityStatus || 'ACCOUNT_NOT_READY';
  if (owner?.handle && C.handle(owner.handle) !== C.handle(viewer)) reason = 'ACCOUNT_CHANGED';
  const descriptions = {
    PERMISSION_REQUIRED: '缺少 X 页面读取权限，请在扩展设置中允许访问 x.com',
    OPEN_X_REQUIRED: '当前 X 页面不可读取，请重新打开普通窗口中的 X 页面',
    ACCOUNT_READ_FAILED: '账号读取失败，请刷新 X 页面后重试',
    IDENTITY_CONFLICT: '账号数字 ID 存在冲突，已暂停互动记录',
    ACCOUNT_CONFLICT: '账号信息存在冲突，已暂停互动记录',
    SOURCE_LIMIT: '账号证据超过读取上限，已暂停互动记录',
    ACCOUNT_REGION_MISMATCH: '账号导航信息尚未一致，等待页面更新',
    ACCOUNT_REGION_UNAVAILABLE: '账号导航尚未就绪，等待页面更新',
    IDENTITY_NOT_FOUND: '尚未找到当前账号的数字 ID，继续加载页面后重试',
    ACCOUNT_CHANGED: '账号正在切换，等待当前账号确认',
    PAGE_CHANGED: '页面正在切换，等待页面稳定'
  };
  const waiting = ['ACCOUNT_NOT_READY', 'ACCOUNT_NAVIGATION_UNAVAILABLE', 'ACCOUNT_REGION_UNAVAILABLE', 'ACCOUNT_REGION_MISMATCH', 'IDENTITY_NOT_FOUND', 'ACCOUNT_CHANGED', 'PAGE_CHANGED'].includes(reason);
  return { ok: false, waiting, reason, error: descriptions[reason] || (waiting ? '账号信息尚未就绪，稍后自动重试' : '账号读取暂不可用，请刷新页面后重试') };
}

export function installInteractions(api, { probe = createAccountProbe(api), now = Date.now } = {}) {
  let queue = Promise.resolve();
  async function readState() {
    const stored = (await api.storage.local.get(INTERACTIONS_KEY))[INTERACTIONS_KEY];
    if (stored && (stored.version !== 1 || !stored.accounts || typeof stored.accounts !== 'object' || Array.isArray(stored.accounts))) throw Error('互动存储结构异常，已保留原数据');
    return stored ? structuredClone(stored) : C.emptyState();
  }
  async function process(message, sender) {
    if (message.type === INTERACTIONS_RANKING_MESSAGE) {
      // Full-account aggregates stay in the owning suite; X content receives only
      // its existing, freshly scoped per-handle summary, never this account list.
      let trusted = false;
      try {
        const target = new URL(api.runtime.getURL('suite/index.html')), source = new URL(sender?.url);
        trusted = sender.id === api.runtime.id && (sender.frameId == null || sender.frameId === 0) && source.protocol === target.protocol && source.host === target.host && source.pathname === target.pathname && !source.username && !source.password;
      } catch {}
      if (!trusted) throw Error('互动排名只能从助手主页面读取');
      return { ok: true, data: C.ranking(await readState(), { accountId: message.accountId, windowDays: message.windowDays, sort: message.sort, page: message.page }, now()) };
    }
    if (sender?.id !== api.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) || new URL(sender.url).origin !== 'https://x.com' || new URL(sender.tab.url).origin !== 'https://x.com') throw Error('互动消息来源异常');
    if (!C.handle(message.viewer) || !Array.isArray(message.handles) || message.handles.length > 100 || message.handles.some(h => !C.handle(h))) throw Error('互动查询格式异常');
    if (message.type === 'X_SUITE_INTERACTIONS_OBSERVE') C.validateBatch(message.batch);
    const result = await probe({ tabId: sender.tab.id }), owner = result?.profile ? { ...result.profile, handle: C.handle(result.profile.handle) } : null;
    if (result?.status !== 'identified' || !C.id(owner?.accountId) || C.handle(owner?.handle) !== C.handle(message.viewer)) return probeFailure(result, owner, message.viewer);
    const state = await readState();
    if (message.type === 'X_SUITE_INTERACTIONS_OBSERVE') {
      C.apply(state, owner, message.batch, now());
      if (JSON.stringify(state).length > 14000000) throw Error('互动记录容量已满，已有数据保留');
      await api.storage.local.set({ [INTERACTIONS_KEY]: state });
    }
    return { ok: true, view: C.summary(state, owner, message.handles) };
  }
  const listener = (message, sender, reply) => {
    if (![INTERACTIONS_RANKING_MESSAGE, 'X_SUITE_INTERACTIONS_GET', 'X_SUITE_INTERACTIONS_OBSERVE'].includes(message?.type)) return false;
    const run = queue.then(() => process(message, sender)); queue = run.catch(() => {});
    run.then(reply, e => reply({ ok: false, error: e.message || '互动读取失败，已有数据保留' })); return true;
  };
  api.runtime.onMessage.addListener(listener);
  return { dispose() { api.runtime.onMessage.removeListener(listener); } };
}
