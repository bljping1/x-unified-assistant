/* Isolated-world, manual DOM collection only. No page messages or injected events are trusted. */
(() => {
  'use strict';
  if (location.origin !== 'https://x.com' || window.top !== window || globalThis.__xSuiteReaderMounted) return;
  const C = globalThis.XSuiteReaderCore;
  if (!C) return;
  globalThis.__xSuiteReaderMounted = true;
  let observerHandle = null, route = location.href, generation = 0, timer, logTimer;
  let config = C.settings(), ignored = {}, disposed = false;
  const restored = new Set(), recorded = new Set(), pendingLogs = new Map();
  const actions = new Map();
  const button = (label, action) => {
    const el = document.createElement('button'); el.type = 'button'; el.textContent = label;
    el.addEventListener('click', event => { if (!event.isTrusted) return; event.preventDefault(); event.stopPropagation(); Promise.resolve(action(el)).catch(e => notify(e.message)); });
    return el;
  };
  const send = async message => {
    try { const result = await chrome.runtime.sendMessage(message); if (!result?.ok) throw new Error(result?.error || '助手暂不可用，请刷新页面'); return result; }
    catch (error) {
      const detail = error?.message || '';
      if (/extension context invalidated/i.test(detail)) throw new Error('扩展已重新加载，请刷新当前 X 页面。');
      if (/could not establish connection|receiving end does not exist|message (?:port|channel) closed/i.test(detail)) {
        throw new Error('后台暂未连接。请在 Chrome 右上角打开「X 统一助手」，点「重新加载扩展」，再刷新 X。');
      }
      throw new Error(detail || '助手暂不可用，请刷新页面。');
    }
  };
  function viewer() {
    const href = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href');
    if (!href) return null;
    try { const u = new URL(C.xUrl(href)), m = u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/); return m ? C.handle(m[1]) : null; } catch { return null; }
  }
  const tools = document.createElement('div'); tools.className = 'xsr-float'; tools.setAttribute('aria-label', 'X 助手');
  const status = document.createElement('span'); status.className = 'xsr-live'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  function notify(message) { status.textContent = String(message).slice(0, 220); }
  tools.append(button('X 助手', () => send({ type: 'X_SUITE_READER_OPEN', view: 'library' })),
    button('采集已加载', async b => { b.disabled = true; try { const r = await collect(); notify(`已保存 ${r.count} 条页面样本，仅含已加载帖子`); } finally { b.disabled = false; } }),
    button('恢复显示', () => { for (const [article, meta] of actions) { if (meta.id) restored.add(meta.id); clearFilter(article); } notify('本页已恢复显示；过滤规则仍保留'); }),
    button('互动排名', () => send({ type: 'X_SUITE_READER_OPEN', view: 'interactions' })),
    button('API 设置', () => send({ type: 'X_SUITE_READER_OPEN', view: 'ai' })), status);
  document.body.append(tools);
  const floating = globalThis.XSuiteFloatingToolbar?.mount(tools);
  function visibleProfile() {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
    if (!m) return null;
    const primary = document.querySelector('[data-testid="primaryColumn"]');
    const nameNode = primary?.querySelector('[data-testid="UserName"]');
    const h = C.handle(m[1]);
    if (!nameNode || !new RegExp(`@${h}\\b`, 'i').test(nameNode.textContent)) return null;
    const out = { handle: h };
    const name = nameNode.querySelector('span')?.textContent?.trim();
    const bio = primary.querySelector('[data-testid="UserDescription"]')?.textContent?.trim();
    const place = primary.querySelector('[data-testid="UserLocation"]')?.textContent?.trim();
    if (name) out.name = name.slice(0, 200);
    if (bio) out.bio = bio.slice(0, 2000);
    if (place) out.location = place.slice(0, 200);
    for (const key of ['followers', 'following']) {
      const selector = key === 'followers' ? `a[href="/${h}/followers"], a[href="/${h}/verified_followers"]` : `a[href="/${h}/following"]`;
      const node = primary.querySelector(selector);
      const n = C.count(node?.textContent); if (n !== null) out[key] = n;
    }
    return out;
  }
  async function checkedOwner() {
    const actual = viewer();
    if (!actual) throw new Error('尚未识别 X 登录账号，请等待侧栏加载');
    if (actual !== observerHandle) await switchOwner(actual);
    if (viewer() !== actual) throw new Error('账号正在切换，请稍后重试');
    return actual;
  }
  async function collect(one = null, bookmarked = false) {
    const owner = await checkedOwner(), page = location.href;
    const posts = one ? [C.extractArticle(one)].filter(Boolean) : [...document.querySelectorAll('article[data-testid="tweet"]')].slice(0, 150).map(C.extractArticle).filter(Boolean);
    const unique = [...new Map(posts.map(p => [p.id, { ...p, bookmarked }])).values()];
    const profile = visibleProfile();
    if (!unique.length && !profile) throw new Error('当前没有可读取的帖子或个人资料');
    if (viewer() !== owner || location.href !== page) throw new Error('页面或账号已变化，请重新采集');
    return send({ type: 'X_SUITE_CAPTURE', observer: owner, payload: { posts: unique, profile, pageUrl: page, complete: false } });
  }
  function clearFilter(article) {
    article.removeAttribute('data-xsr-filter');
    article.querySelector(':scope > .xsr-filter-notice')?.remove();
  }
  function logMatch(p, match) {
    if (recorded.has(p.id) || !observerHandle) return;
    recorded.add(p.id); pendingLogs.set(p.id, { id: p.id, handle: p.handle, url: p.url, keyword: match.keyword });
    if (!logTimer) logTimer = setTimeout(() => {
      logTimer = null; const items = [...pendingLogs.values()].slice(0, 100); pendingLogs.clear();
      if (items.length && viewer() === observerHandle) send({ type: 'X_SUITE_READER_INTERCEPT', observer: observerHandle, items }).catch(() => {});
    }, 700);
  }
  function filterArticle(article, p) {
    clearFilter(article);
    if (!p || restored.has(p.id)) return;
    const match = C.filterMatch(p, config, ignored); if (!match) return;
    article.setAttribute('data-xsr-filter', match.mode);
    const notice = document.createElement('div'); notice.className = 'xsr-filter-notice';
    const label = document.createElement('span'); label.textContent = `${match.mode === 'mark' ? '关键词标记' : match.mode === 'hide' ? '已隐藏内容' : '已折叠内容'}：${match.keyword}`;
    notice.append(label, button('显示这条', () => { restored.add(p.id); clearFilter(article); })); article.append(notice); logMatch(p, match);
  }
  function actionsPlacement(article) {
    const notice = article.querySelector(':scope > .xsr-filter-notice');
    if (article.getAttribute('data-xsr-filter') === 'collapse' && notice) return { parent: notice, anchor: null };
    for (const group of article.querySelectorAll('[role="group"]')) {
      if (group.closest('article[data-testid="tweet"]') !== article || group.closest('[data-testid="quoteTweet"]')) continue;
      if (!group.querySelector('[data-testid="reply"]') || !group.querySelector('[data-testid="like"],[data-testid="unlike"],[data-testid="retweet"],[data-testid="unretweet"]')) continue;
      // X articles can be horizontal flex rows. Place our own row after the native
      // actions inside a vertical content container, never beside the whole post.
      let anchor = group;
      for (let parent = anchor.parentElement; parent; parent = anchor.parentElement) {
        const style = getComputedStyle(parent);
        if (((style.display === 'flex' || style.display === 'inline-flex') && style.flexDirection === 'column') || style.display === 'block' || style.display === 'flow-root') {
          return { parent, anchor };
        }
        // The article itself is safe only when it stacks children vertically.
        if (parent === article) break;
        anchor = parent;
      }
    }
    return null;
  }
  function visitArticles() {
    if (disposed) return;
    const current = viewer();
    if (current !== observerHandle) { switchOwner(current).catch(e => notify(e.message)); return; }
    for (const [article] of actions) if (!article.isConnected) actions.delete(article);
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      const p = C.extractArticle(article); if (!p) continue;
      let meta = actions.get(article);
      if (!meta || meta.id !== p.id) {
        meta?.bar?.remove();
        clearFilter(article);
        const bar = document.createElement('div'); bar.className = 'xsr-actions';
        bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'X 助手帖子操作');
        bar.append(button('收藏', async b => { b.disabled = true; try { await collect(article, true); notify('已收藏到当前登录账号的本机素材库'); } finally { b.disabled = false; } }),
          button('分析', async b => {
            b.disabled = true; try { const item = C.extractArticle(article); if (!item) throw new Error('帖子已变化'); await collect(article, false); await send({ type: 'X_SUITE_READER_OPEN', view: 'insights', post: item.id }); } finally { b.disabled = false; }
          }));
        meta = { id: p.id, signature: '', bar }; actions.set(article, meta);
      }
      for (const bar of article.querySelectorAll('.xsr-actions')) {
        if (bar !== meta.bar && bar.closest('article[data-testid="tweet"]') === article) bar.remove();
      }
      const sig = JSON.stringify([p.text, config, ignored, restored.has(p.id)]);
      if (meta.signature !== sig) { filterArticle(article, p); meta.signature = sig; }
      const placement = actionsPlacement(article);
      if (!placement) { meta.bar.remove(); continue; }
      const { parent, anchor } = placement;
      // Reuse the buttons (and their focus/listeners) on ordinary observer scans.
      // A removed React subtree can then receive the same bar once it is rebuilt.
      if (meta.bar.parentElement !== parent || (anchor && !(anchor.compareDocumentPosition(meta.bar) & Node.DOCUMENT_POSITION_FOLLOWING))) {
        if (anchor) anchor.after(meta.bar); else parent.append(meta.bar);
      }
    }
  }
  async function switchOwner(next) {
    const token = ++generation;
    observerHandle = next; config = C.settings(); ignored = {}; restored.clear(); recorded.clear(); pendingLogs.clear();
    for (const [article, meta] of actions) { clearFilter(article); meta.signature = ''; }
    await send({ type: 'X_SUITE_READER_OBSERVER', observer: next });
    if (!next) { notify('等待识别 X 登录账号'); return; }
    const result = await send({ type: 'X_SUITE_READER_GET', observer: next });
    if (token !== generation || viewer() !== next) return;
    config = C.settings(result.settings); ignored = result.ignored || {}; notify(`资料归属 @${next} · 仅手动采集`); visitArticles();
  }
  function schedule() { if (!timer) timer = setTimeout(() => { timer = null; visitArticles(); }, 400); }
  const observer = new MutationObserver(records => {
    if (records.some(r => !r.target.closest?.('.xsr-float,.xsr-actions,.xsr-filter-notice') && (r.type !== 'attributes' || !r.attributeName?.startsWith('data-xsr')))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'X_SUITE_READER_COLLECT' || sender.id !== chrome.runtime.id) return false;
    const senderUrl = sender.url || '';
    if (senderUrl && !senderUrl.startsWith(chrome.runtime.getURL('suite/')) && !senderUrl.startsWith(chrome.runtime.getURL('src/extension/'))) return false;
    collect().then(r => { notify(`已保存 ${r.count} 条页面样本`); respond(r); }, e => respond({ ok: false, error: e.message })); return true;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes['xSuite.reader.v1'] || !observerHandle) return;
    const data = changes['xSuite.reader.v1'].newValue?.accounts?.[observerHandle];
    const next = C.settings(data?.settings);
    const nextIgnored = data?.notes || {};
    if (JSON.stringify([next, nextIgnored]) === JSON.stringify([config, ignored])) return;
    config = next; ignored = nextIgnored; restored.clear(); recorded.clear(); for (const meta of actions.values()) meta.signature = ''; schedule();
  });
  const routeTimer = setInterval(() => {
    if (!chrome.runtime?.id) { disposed = true; observer.disconnect(); clearInterval(routeTimer); floating?.dispose(); tools.remove(); return; }
    if (location.href !== route) { route = location.href; restored.clear(); recorded.clear(); for (const meta of actions.values()) meta.signature = ''; schedule(); }
    if (viewer() !== observerHandle) schedule();
  }, 2000);
  switchOwner(viewer()).catch(e => notify(e.message));
})();
