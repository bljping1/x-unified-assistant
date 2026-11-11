// 工作台顶上「重新加载扩展」：点之前记下当时在哪一页；新版本起来后（onInstalled: update）把工作台重新打开到那一页。
export const REOPEN_KEY = 'x-suite:reopen-after-reload';
export function installReopen(api = globalThis.chrome, {now = Date.now} = {}) {
  async function onInstalled({reason} = {}) {
    if (reason !== 'update') return false;
    const v = (await api.storage.local.get(REOPEN_KEY))[REOPEN_KEY];
    if (!v) return false;
    await api.storage.local.remove(REOPEN_KEY);
    if (!(now() - (v.at || 0) < 120000)) return false; // 两分钟前的旧记录不算
    await api.tabs.create({url: api.runtime.getURL('suite/index.html' + (/^#[a-z]{2,20}$/.test(v.hash || '') ? v.hash : ''))});
    return true;
  }
  api.runtime.onInstalled.addListener(onInstalled);
  return {onInstalled};
}
