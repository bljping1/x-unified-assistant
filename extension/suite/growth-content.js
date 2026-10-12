/* ISOLATED world: 把页面已加载的公开计数交给后台做本机成长统计。不发请求、不做任何账号操作。 */
(() => {
  'use strict';
  const G = globalThis.XSuiteGrowthCore, SOURCE = 'x-suite-interactions-v1';
  if (!G || globalThis.__xSuiteGrowthContent || location.origin !== 'https://x.com' || window.top !== window) return;
  globalThis.__xSuiteGrowthContent = true;
  const queue = []; let timer = null, busy = false, offline = false;
  const viewer = () => {
    const links = document.querySelectorAll('[data-testid="AppTabBar_Profile_Link"]'); if (links.length !== 1) return null;
    try { const u = new URL(links[0].getAttribute('href') || '', location.origin); return u.origin === location.origin ? G.handle(u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1]) : null; } catch { return null; }
  };
  async function send() {
    timer = null; if (busy || offline || !queue.length) return; busy = true;
    const item = queue.shift();
    try { await chrome.runtime.sendMessage({ type: 'X_SUITE_GROWTH_OBSERVE', viewer: item.viewer, batch: item.batch }); }
    catch { offline = true; queue.length = 0; } // 扩展重新加载后旧页面不再上报，刷新即可恢复。
    finally { busy = false; if (queue.length) timer = setTimeout(send, 400); }
  }
  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || e.data?.source !== SOURCE || e.data?.type !== 'growth') return;
    const owner = viewer(); if (!owner || e.data.viewer !== owner) return;
    let batch; try { batch = G.validate(e.data.growth); } catch { return; }
    const last = queue[queue.length - 1];
    // 同一账号的相邻批次合并，减少后台写入。
    if (last && last.viewer === owner && last.batch.posts.length + batch.posts.length <= G.LIMITS.batch && last.batch.users.length + batch.users.length <= G.LIMITS.users) { last.batch.posts.push(...batch.posts); last.batch.users.push(...batch.users); last.batch.truncated ||= batch.truncated; }
    else { queue.push({ viewer: owner, batch }); if (queue.length > 10) queue.shift(); }
    if (!timer) timer = setTimeout(send, 1500);
  });
})();
