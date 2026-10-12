import './reader-core.js';
import { openDatabase } from '../src/storage/database.js';
const C = globalThis.XSuiteReaderCore;
export const READER_KEY = 'xSuite.reader.v1';
export const RECOVERY_KEY = 'xSuite.reader.recovery.v1';
const TYPES = new Set(['X_SUITE_CAPTURE', 'X_SUITE_READER_GET', 'X_SUITE_READER_OBSERVER', 'X_SUITE_READER_SETTINGS', 'X_SUITE_READER_NOTE', 'X_SUITE_READER_BOOKMARK', 'X_SUITE_READER_INTERCEPT', 'X_SUITE_READER_EXPORT', 'X_SUITE_READER_IMPORT', 'X_SUITE_READER_RESTORE', 'X_SUITE_READER_SCAN_ACTIVE', 'X_SUITE_READER_OPEN', 'X_SUITE_READER_REVIEW', 'X_SUITE_READER_BLOCK_PREPARE']);

export async function readFollowingForObserver(api, observer, factory = globalThis.indexedDB, open = openDatabase) {
  const owner = C.handle(observer);
  let db;
  try {
    // Never create or upgrade the relation database just to show a reader insight.
    const existing = await factory?.databases?.();
    if (!existing?.some(d => d.name === 'blue-friends-next' && d.version === 3)) return { following: null, reason: '没有可只读关联的关系库；范围仅为本机已采集作者。' };
    db = await open('blue-friends-next', factory);
    const accounts = await db.list();
    const keys = accounts.filter(a => /^\d{1,25}$/.test(a.accountId)).map(a => `blue-friends:profile:${a.accountId}`);
    const caches = await api.storage.local.get(keys);
    const matches = keys.filter(key => { try { return C.handle(caches[key]?.profile?.handle) === owner && String(caches[key]?.profile?.accountId) === key.slice('blue-friends:profile:'.length); } catch { return false; } });
    if (matches.length !== 1) return { following: null, reason: '观察账号未与唯一关系库账号对应；范围仅为本机已采集作者。' };
    const cache = caches[matches[0]], relation = await db.get(cache.profile.accountId);
    return { following: C.joinFollowing(owner, cache, relation), reason: '已按观察账号关联本机关系列表；关系与帖子均为已观察样本，不保证关注全量或当前状态。' };
  } catch { return { following: null, reason: '关系库暂不可读；范围仅为本机已采集作者。' }; }
  finally { db?.close(); }
}

// Serialized by Chrome into the isolated world; keep this function self-contained.
// This helper can open a native confirmation but MUST NEVER confirm the block.
export async function prepareBlockOnPage(observer, target) {
  const plainHandle = h => typeof h === 'string' && /^[a-z0-9_]{1,15}$/.test(h) && !['__proto__', 'constructor', 'prototype'].includes(h);
  const onlyProfile = message => ({ status: 'profile-only', message });
  if (!plainHandle(observer) || !plainHandle(target) || observer === target) return onlyProfile('账号参数不合法，未打开屏蔽菜单。');
  const visible = node => {
    if (!node?.isConnected || ![...node.getClientRects()].some(r => r.width > 0 && r.height > 0) || node.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    for (let current = node; current; current = current.parentElement) {
      const style = getComputedStyle(current);
      if (style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility) || style.opacity === '0') return false;
    }
    return true;
  };
  const pause = () => new Promise(resolve => setTimeout(resolve, 100));
  const identity = () => {
    if (location.origin !== 'https://x.com' || location.pathname.replace(/\/$/, '').toLowerCase() !== `/${target}`) return '目标资料页已变化';
    const viewers = [...document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"]')].filter(visible);
    if (!viewers.length) return 'pending';
    if (viewers.length !== 1) return '可见登录账号入口不唯一';
    let href; try { href = new URL(viewers[0].getAttribute('href'), location.origin); } catch { return '无法核实登录账号'; }
    if (href.origin !== 'https://x.com' || href.pathname.replace(/\/$/, '').toLowerCase() !== `/${observer}`) return '当前 X 登录账号与所选观察账号不一致';
    const profiles = [...document.querySelectorAll('[data-testid="primaryColumn"] [data-testid="UserName"]')].filter(visible);
    if (!profiles.length) return 'pending';
    if (profiles.length !== 1) return '可见目标资料身份不唯一';
    const handles = [...new Set([...profiles[0].querySelectorAll('span')].filter(visible).map(n => n.textContent.trim().toLowerCase()).filter(t => /^@[a-z0-9_]{1,15}$/.test(t)))];
    if (!handles.length) return 'pending';
    if (handles.length !== 1 || handles[0] !== `@${target}`) return '资料页目标账号无法唯一核实';
    return 'ready';
  };
  let verified = identity(), deadline = Date.now() + 8000;
  while (verified === 'pending' && Date.now() < deadline) { await pause(); verified = identity(); }
  if (verified !== 'ready') return onlyProfile(verified === 'pending' ? '资料页身份尚未就绪，请在 X 手动操作。' : `${verified}，未打开屏蔽菜单。`);
  const menusBefore = [...document.querySelectorAll('[role="menu"], [data-testid="Dropdown"], [role="dialog"], [role="alertdialog"]')].filter(visible);
  if (menusBefore.length) return onlyProfile('页面已有打开的菜单或对话框，请在 X 手动操作。');
  const actions = [...document.querySelectorAll('[data-testid="primaryColumn"] [data-testid="userActions"]')].filter(visible);
  if (actions.length !== 1 || actions[0].disabled || actions[0].getAttribute('aria-disabled') === 'true') return onlyProfile('未找到唯一可用的用户操作菜单，请在 X 手动操作。');
  if (identity() !== 'ready') return onlyProfile('账号或目标已变化，未打开屏蔽菜单。');
  actions[0].click();
  let item = null; deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (identity() !== 'ready') return onlyProfile('账号或目标已变化，未选择屏蔽菜单项。');
    const candidates = [...document.querySelectorAll('[role="menu"] [role="menuitem"], [data-testid="Dropdown"] [role="menuitem"]')].filter(visible).filter(node => {
      const label = (node.textContent || '').replace(/\s+/g, ' ').trim();
      const match = label.match(/^(?:Block|屏蔽|封鎖|封锁)\s*@([a-z0-9_]{1,15})$/i);
      return match && match[1].toLowerCase() === target && !node.disabled && node.getAttribute('aria-disabled') !== 'true';
    });
    if (candidates.length > 1) return onlyProfile('屏蔽菜单项不唯一，请在 X 手动操作。');
    if (candidates.length === 1) { item = candidates[0]; break; }
    // A visible menu without a matching item is an intentional safe stop (including “Unblock”).
    if ([...document.querySelectorAll('[role="menu"], [data-testid="Dropdown"]')].some(visible)) return onlyProfile('菜单中没有精确匹配目标的屏蔽项，请在 X 手动操作。');
    await pause();
  }
  if (!item || identity() !== 'ready') return onlyProfile('未找到目标屏蔽项或账号已变化，请在 X 手动操作。');
  item.click();
  deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (identity() !== 'ready') return onlyProfile('账号或目标已变化；请自行检查 X 当前页面。');
    const confirm = document.querySelector('[data-testid="confirmationSheetConfirm"]');
    const dialog = confirm?.closest('[role="dialog"], [role="alertdialog"]');
    const label = (confirm?.textContent || '').trim();
    if (visible(confirm) && dialog && /^(?:Block|屏蔽|封鎖|封锁)$/i.test(label) && new RegExp(`@${target}(?![a-z0-9_])`, 'i').test(dialog.textContent || '')) return { status: 'confirmation-open', message: `已打开 @${target} 的原生确认，请在 X 核对后自行确认或取消；助手没有确认屏蔽。` };
    await pause();
  }
  return onlyProfile('已选择屏蔽菜单项，但无法核实确认窗口；请在 X 检查并自行决定。');
}

async function openBlockConfirmation(api, observer, target) {
  const url = `https://x.com/${target}`, tab = await api.tabs.create({ url, active: true });
  if (!tab?.id) return { ok: true, status: 'profile-only', url, message: '已请求打开资料页，但无法获取标签页状态，请在 X 手动操作。' };
  try {
    const deadline = Date.now() + 20000;
    let ready = false;
    const matchesTarget = value => {
      try { const u = new URL(value); return u.origin === 'https://x.com' && !u.username && !u.password && !u.search && !u.hash && u.pathname.replace(/\/$/, '').toLowerCase() === `/${target}`; } catch { return false; }
    };
    while (Date.now() < deadline) {
      const current = await api.tabs.get(tab.id), blank = !current.url || current.url === 'about:blank';
      // A new tab may report about:blank (even complete) while the target is pending.
      // Wait only for that exact pending profile; never inject into a blank document.
      if (blank ? !matchesTarget(current.pendingUrl) : !matchesTarget(current.url) || current.pendingUrl && !matchesTarget(current.pendingUrl)) return { ok: true, status: 'profile-only', url, message: '标签页已离开目标资料，已停止辅助操作。' };
      if (!blank && current.status === 'complete') { ready = true; break; }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!ready) return { ok: true, status: 'profile-only', url, message: '资料页 20 秒内未加载完成，已停止辅助操作，请在 X 手动操作。' };
    const results = await api.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, world: 'ISOLATED', func: prepareBlockOnPage, args: [observer, target] });
    const result = results?.find(r => r.frameId === 0)?.result;
    return { ok: true, status: result?.status === 'confirmation-open' ? 'confirmation-open' : 'profile-only', url, message: result?.message || '无法核实目标菜单，请在 X 手动操作。' };
  } catch { return { ok: true, status: 'profile-only', url, message: '资料页或菜单暂不可用，已停止辅助操作，请在 X 手动操作。' }; }
}
export function installReader(api) {
  let queue = Promise.resolve();
  const tabAccounts = new Map();
  const uiOrigin = api.runtime.getURL('suite/');
  const isUi = sender => sender.id === api.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(uiOrigin);
  const isContent = sender => {
    if (sender.id !== api.runtime.id || !sender.tab || sender.frameId && sender.frameId !== 0) return false;
    try { return new URL(sender.url).origin === 'https://x.com' && new URL(sender.tab.url).origin === 'https://x.com'; } catch { return false; }
  };
  async function load() {
    const stored = (await api.storage.local.get(READER_KEY))[READER_KEY];
    if (!stored) return C.emptyState();
    if (!C.plain(stored) || stored.version !== 1 || !C.plain(stored.accounts)) throw new Error('阅读资料结构异常，请保留原数据并从备份恢复');
    return structuredClone(stored);
  }
  async function save(state) {
    state.updatedAt = Date.now();
    if (new TextEncoder().encode(JSON.stringify(state)).length > C.LIMITS.bytes) throw new Error('阅读资料容量已满，请导出后精简收藏或备注');
    await api.storage.local.set({ [READER_KEY]: state });
  }
  function ownerFor(message, sender, state) {
    if (isContent(sender)) {
      const owner = C.handle(message.observer);
      const previous = tabAccounts.get(sender.tab.id);
      if (previous && previous !== owner && !['X_SUITE_READER_GET', 'X_SUITE_READER_OBSERVER'].includes(message.type)) throw new Error('登录账号已变化，请刷新账号状态后重试');
      if (message.account && C.handle(message.account) !== owner) throw new Error('账号归属不匹配');
      tabAccounts.set(sender.tab.id, owner); return owner;
    }
    return message.account ? C.handle(message.account) : state.activeAccount;
  }
  async function process(message, sender) {
    const ui = isUi(sender), content = isContent(sender);
    if (!ui && !content) throw new Error('消息来源不受信任');
    if (content && !['X_SUITE_CAPTURE', 'X_SUITE_READER_GET', 'X_SUITE_READER_OBSERVER', 'X_SUITE_READER_INTERCEPT', 'X_SUITE_READER_OPEN'].includes(message.type)) throw new Error('此操作只能从助手面板发起');
    if (message.type === 'X_SUITE_READER_OPEN') {
      const view = ['library', 'insights', 'filters', 'ai', 'interactions'].includes(message.view) ? message.view : 'library';
      const params = new URLSearchParams({ view });
      if (typeof message.post === 'string' && /^\d{1,25}$/.test(message.post)) params.set('post', message.post);
      await api.tabs.create({ url: api.runtime.getURL(`suite/index.html?${params}`) }); return { ok: true };
    }
    if (message.type === 'X_SUITE_READER_SCAN_ACTIVE') {
      if (!ui) throw new Error('采集必须由助手面板发起');
      const tabs = (await api.tabs.query({ url: 'https://x.com/*' })).filter(t => t.id != null).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
      if (!tabs.length) throw new Error('请先打开并登录 X 页面');
      const result = await api.tabs.sendMessage(tabs[0].id, { type: 'X_SUITE_READER_COLLECT' });
      if (!result?.ok) throw new Error(result?.error || 'X 页面尚未就绪，请刷新后重试');
      return result;
    }
    const state = await load();
    if (message.type === 'X_SUITE_READER_OBSERVER' && content && !message.observer) {
      tabAccounts.delete(sender.tab.id); return { ok: true };
    }
    const owner = ownerFor(message, sender, state);
    if (message.type === 'X_SUITE_READER_GET') {
      const data = owner ? state.accounts[owner] || C.emptyAccount() : null;
      if (content) return { ok: true, account: owner, settings: data.settings, ignored: Object.fromEntries(Object.entries(data.notes).filter(([, n]) => n.ignored).map(([h]) => [h, { ignored: true }])) };
      return { ok: true, account: owner, accounts: Object.keys(state.accounts), data, coverage: data ? C.insights(data) : null, hasRecovery: !!(await api.storage.local.get(RECOVERY_KEY))[RECOVERY_KEY] };
    }
    if (!owner) throw new Error('还未识别登录账号，请先在 X 页面手动采集');
    if (message.type === 'X_SUITE_READER_OBSERVER') return { ok: true, account: owner };
    if (message.type === 'X_SUITE_READER_BLOCK_PREPARE') {
      if (!ui || !message.account || !state.accounts[owner]) throw new Error('请从助手中选择已观察账号后发起屏蔽辅助');
      const target = C.handle(message.handle);
      if (owner === target) throw new Error('不能对所选观察账号自身发起屏蔽辅助');
      if (message.url !== undefined && C.xUrl(message.url) !== `https://x.com/${target}`) throw new Error('目标 URL 与账号不一致');
      return openBlockConfirmation(api, owner, target);
    }
    const data = C.ensureAccount(state, owner);
    if (message.type === 'X_SUITE_READER_REVIEW') {
      const linked = await readFollowingForObserver(api, owner);
      return { ok: true, account: owner, review: C.activityReview(data, message.months ?? 3, linked.following), relationReason: linked.reason };
    }
    if (message.type === 'X_SUITE_CAPTURE') {
      if (!content) throw new Error('采集数据必须来自 X 页面');
      if (C.xUrl(message.payload?.pageUrl) !== C.xUrl(sender.url)) throw new Error('采集页面与消息来源不一致');
      if (message.payload?.profile && new URL(sender.url).pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase() !== C.handle(message.payload.profile.handle)) throw new Error('个人资料与当前页面不一致');
      const result = C.capture(state, owner, message.payload);
      await save(state); return { ok: true, account: owner, ...result };
    }
    if (message.type === 'X_SUITE_READER_SETTINGS') data.settings = C.settings(message.settings);
    else if (message.type === 'X_SUITE_READER_NOTE') {
      const target = C.handle(message.handle);
      if (!Object.hasOwn(data.notes, target) && Object.keys(data.notes).length >= C.LIMITS.notes) throw new Error('备注容量已满');
      data.notes[target] = { text: C.text(message.text || '', 4000), ignored: message.ignored === true, updatedAt: Date.now() };
    } else if (message.type === 'X_SUITE_READER_BOOKMARK') {
      if (typeof message.id !== 'string' || !/^\d{1,25}$/.test(message.id)) throw new Error('帖子 ID 不合法');
      const p = data.posts.find(p => p.id === message.id); if (!p) throw new Error('帖子已不在当前样本中');
      if (message.remove === true) data.posts = data.posts.filter(p => p.id !== message.id); else p.bookmarked = message.bookmarked === true;
    } else if (message.type === 'X_SUITE_READER_INTERCEPT') {
      if (!Array.isArray(message.items) || message.items.length > 100) throw new Error('拦截记录过多');
      const items = message.items.map(i => { const p = C.post({ url: i.url, handle: i.handle, text: '' }); return { id: p.id, handle: p.handle, url: p.url, keyword: C.text(i.keyword, 80), at: Date.now() }; });
      const merged = new Map([...items, ...data.intercepts].map(i => [i.id, i]));
      data.intercepts = [...merged.values()].slice(0, C.LIMITS.intercepts);
    } else if (message.type === 'X_SUITE_READER_EXPORT') {
      return { ok: true, backup: { format: 'x-suite-reader', version: 1, account: owner, exportedAt: Date.now(), data } };
    } else if (message.type === 'X_SUITE_READER_IMPORT') {
      const imported = C.validateBackup(message.backup, owner);
      const next = { ...state, accounts: { ...state.accounts, [owner]: imported.data } };
      if (new TextEncoder().encode(JSON.stringify(next)).length > C.LIMITS.bytes) throw new Error('导入后超过资料容量');
      await api.storage.local.set({ [RECOVERY_KEY]: { format: 'x-suite-reader', version: 1, account: owner, exportedAt: Date.now(), data } });
      await save(next); return { ok: true, account: owner, restored: false };
    } else if (message.type === 'X_SUITE_READER_RESTORE') {
      const backup = (await api.storage.local.get(RECOVERY_KEY))[RECOVERY_KEY];
      const restored = C.validateBackup(backup, owner);
      state.accounts[owner] = restored.data;
    } else throw new Error('不支持的操作');
    await save(state); return { ok: true, account: owner };
  }
  function message(request, sender) {
    // Collection may enqueue CAPTURE; read-only review and tab UI waits must not block writes.
    if (['X_SUITE_READER_SCAN_ACTIVE', 'X_SUITE_READER_BLOCK_PREPARE', 'X_SUITE_READER_REVIEW'].includes(request?.type)) return process(request, sender).catch(e => ({ ok: false, error: e.message }));
    const result = queue.then(() => process(request, sender));
    queue = result.catch(() => {});
    return result.catch(e => ({ ok: false, error: e.message }));
  }
  const listener = (request, sender, respond) => { if (!TYPES.has(request?.type)) return false; message(request, sender).then(respond); return true; };
  api.runtime.onMessage.addListener(listener);
  const removed = id => tabAccounts.delete(id);
  api.tabs?.onRemoved?.addListener(removed);
  return { message, dispose() { api.runtime.onMessage.removeListener?.(listener); api.tabs?.onRemoved?.removeListener?.(removed); } };
}
