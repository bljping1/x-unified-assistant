/* ISOLATED world: display-only sample counts. A page message never authorizes account actions. */
(() => {
  'use strict';
  const C = globalThis.XSuiteInteractionsCore, SOURCE = 'x-suite-interactions-v1';
  if (!C || globalThis.__xSuiteInteractionsContent || location.origin !== 'https://x.com' || window.top !== window) return;
  globalThis.__xSuiteInteractionsContent = true;
  let owner = null, route = '', epoch = 0, view = null, note = '等待识别账号', phase = 'waiting', timer, timerAt = 0, busy = false, dirty = false, lastQuery = 0, retryAt = 0, failures = 0, highestGeneration = -1, hookSession = null;
  const slots = new Map(), batches = [], handled = new Set();
  const viewer = () => { const links = document.querySelectorAll('[data-testid="AppTabBar_Profile_Link"]'); return links.length === 1 ? profileHandle(links[0].getAttribute('href')) : null; };
  const eligible = () => /^\/home\/?$/.test(location.pathname) || /^\/i\/lists\/\d+\/?$/.test(location.pathname);
  const profileHandle = value => {
    if (typeof value !== 'string' || !value.trim()) return null;
    try { const u = new URL(value, location.origin); return u.origin === location.origin && !u.username && !u.password && !u.search && !u.hash ? C.handle(u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1]) : null; } catch { return null; }
  };
  // A quote card or repost context may have its own name and body. Neither is
  // evidence of the containing post's author or a place for its interaction badge.
  function mainNode(node, article) {
    if (node.closest('article[data-testid="tweet"]') !== article) return false;
    for (let n = node; n && n !== article; n = n.parentElement) {
      if (n.matches('[data-testid="socialContext"], [data-testid="quoteTweet"], [data-testid="quotedTweet"], [data-testid="tweetQuote"], [data-testid="card.wrapper"], blockquote') || n.matches('[role="link"]') && n.querySelector('[data-testid="User-Name"]')) return false;
    }
    return true;
  }
  const visible = node => { const r = node.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !['hidden', 'collapse'].includes(getComputedStyle(node).visibility); };
  function author(article) {
    const headers = [...article.querySelectorAll('[data-testid="User-Name"]')].filter(n => mainNode(n, article) && visible(n));
    if (headers.length !== 1) return null;
    const handles = new Set([...headers[0].querySelectorAll('a[href]')].map(a => profileHandle(a.getAttribute('href'))).filter(Boolean));
    return handles.size === 1 ? { handle: [...handles][0], header: headers[0] } : null;
  }
  function syncScope() {
    const next = viewer(); if (next === owner && route === location.href) return false;
    owner = next; route = location.href; epoch++; view = null; phase = owner ? 'loading' : 'waiting'; note = owner ? '正在核对当前账号和本机记录' : '账号导航尚未出现，等待页面加载'; batches.length = 0; handled.clear(); dirty = true; lastQuery = 0; retryAt = 0; failures = 0;
    for (const slot of slots.values()) slot.node.remove(); slots.clear(); return true;
  }
  const text = (tag, value, className) => { const e = document.createElement(tag); e.textContent = value; if (className) e.className = className; return e; };
  const known = n => n === null || n === undefined ? '未知' : String(n);
  function paint(slot) {
    const sample = view?.byHandle?.[slot.handle], state = sample?.unknown ? null : sample;
    const empty = state?.outgoingTotal == null && state?.incomingTotal == null;
    const summary = !view ? (phase === 'error' ? '互动 · 读取失败' : phase === 'loading' ? '互动 · 正在读取' : owner ? '互动 · 账号信息未就绪' : '互动 · 等待识别账号') : empty ? '互动 · 暂无本机记录' : `已见互动 我→他 ${known(state?.outgoingTotal)} · 他→我 ${known(state?.incomingTotal)}`;
    const sig = JSON.stringify([summary, state, note, view?.owner, view?.updatedAt, view?.capacityReached, view?.truncated]);
    if (sig === slot.signature) return; slot.signature = sig;
    const wasOpen = slot.node.open, heading = text('summary', summary); heading.title = note || summary; heading.setAttribute('aria-label', `@${slot.handle} ${summary}，展开明细`);
    const body = text('div', '', 'xsi-detail');
    body.append(text('p', `本机页面观察 · ${view?.owner ? '@' + view.owner.handle : note}`));
    if (sample?.conflict) body.append(text('p', '该用户名对应多个账号 ID，身份待核实，未合并计数。'));
    const table = document.createElement('table'); table.innerHTML = '<thead><tr><th>类型</th><th>我→他</th><th>他→我</th></tr></thead>';
    const tbody = document.createElement('tbody');
    for (const [k, label] of [['like', '点赞'], ['reply', '回复'], ['repost', '转帖'], ['quote', '引用']]) { const row = document.createElement('tr'); row.append(text('th', label), text('td', known(state?.outgoing?.[k])), text('td', known(state?.incoming?.[k]))); tbody.append(row); }
    table.append(tbody); body.append(table);
    body.append(text('p', '只统计能识别账号后已加载帖子提供的证据，按账号 ID 和帖子去重；已观察到取消的点赞/转帖会扣除。未知表示未取得证据，不等于从未互动。对方点赞及通知历史未完整读取；首次打开时可能需继续浏览才会积累样本。'));
    if (view?.firstObservedAt) body.append(text('p', `首次记录 ${new Date(view.firstObservedAt).toLocaleString('zh-CN')} · 最近观察 ${new Date(view.updatedAt).toLocaleString('zh-CN')}。这是观察时间，不是实际互动日期。`));
    if (view?.capacityReached) body.append(text('p', '记录容量已满：保留已有记录，停止添加超限的新记录；这些次数不是完整统计。'));
    if (view?.truncated) body.append(text('p', '部分大响应或积压样本未完整处理；统计范围不完整。'));
    if (note && view) body.append(text('p', note));
    slot.node.replaceChildren(heading, body); slot.node.open = wasOpen;
  }
  const vertical = node => { const style = getComputedStyle(node); return ['block', 'flow-root'].includes(style.display) || style.display.includes('flex') && style.flexDirection === 'column'; };
  function anchor(article, header) {
    function climb(start, before) {
      for (let n = start; n && n !== article && n.parentElement; n = n.parentElement) {
        if (vertical(n.parentElement)) return { node: n, before };
      }
      return null;
    }
    const at = climb(header, false); if (at) return at;
    for (const node of article.querySelectorAll('[data-testid="tweetText"], [data-testid="tweetPhoto"], [data-testid="videoPlayer"], [data-testid="videoComponent"], [role="group"]')) {
      if (!mainNode(node, article) || !visible(node) || node.matches('[role="group"]') && !node.querySelector('[data-testid="reply"], [data-testid="retweet"], [data-testid="like"], [data-testid="unlike"]')) continue;
      const fallback = climb(node, true); if (fallback) return fallback;
    }
    return null;
  }
  function render() {
    syncScope();
    for (const [article, slot] of slots) if (!article.isConnected || !eligible() || author(article)?.handle !== slot.handle || !slot.node.isConnected || !vertical(slot.node.parentElement)) { slot.node.remove(); slots.delete(article); }
    if (!eligible()) return;
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      if (article.parentElement?.closest('article[data-testid="tweet"]')) continue;
      const identity = author(article), h = identity?.handle; if (!h || h === owner) continue;
      let slot = slots.get(article); if (!slot) { const at = anchor(article, identity.header); if (!at) continue; const node = document.createElement('details'); node.className = 'xsi-box'; if (at.before) at.node.before(node); else at.node.after(node); slot = { node, handle: h, signature: '' }; slots.set(article, slot); dirty = true; }
      paint(slot);
    }
  }
  async function work() {
    timer = null; timerAt = 0; render(); if (busy || !owner || document.hidden || !batches.length && (!eligible() || !slots.size)) return;
    if (!batches.length && !dirty && view) return;
    const delay = Math.max(retryAt, batches.length ? 0 : lastQuery + 500) - Date.now();
    if (delay > 0) { schedule(delay); return; }
    const pin = { owner, epoch, route }, batch = batches.shift(), handles = [...new Set([...slots.values()].map(s => s.handle))].slice(0, 100);
    busy = true; dirty = false; lastQuery = Date.now();
    try {
      const result = await chrome.runtime.sendMessage({ type: batch ? 'X_SUITE_INTERACTIONS_OBSERVE' : 'X_SUITE_INTERACTIONS_GET', viewer: pin.owner, handles, ...(batch ? { batch } : {}) });
      syncScope(); if (pin.epoch !== epoch || pin.owner !== owner || pin.route !== route) return;
      if (result?.ok && result.view?.owner?.handle === owner) { view = result.view; note = ''; phase = 'ready'; failures = 0; retryAt = 0; }
      else {
        view = null; note = result?.error || '互动读取暂不可用'; phase = result?.waiting ? 'waiting' : 'error'; batches.length = 0;
        failures++; retryAt = Date.now() + (result?.waiting ? [500, 1000, 2000, 4000][failures - 1] || 30000 : 30000);
        // Unresolved numeric identity is not permission to replay this batch for
        // a later account. Continue with freshly pinned page evidence instead.
      }
      render();
    } catch { if (pin.epoch === epoch) { view = null; phase = 'error'; note = '扩展暂不可用，请刷新页面'; batches.length = 0; retryAt = Date.now() + 30000; render(); } }
    finally { busy = false; if (batches.length || dirty || !view && owner) schedule(Math.max(250, retryAt - Date.now())); }
  }
  function schedule(delay = 250) { const at = Date.now() + Math.max(0, delay); if (timer && timerAt <= at) return; clearTimeout(timer); timerAt = at; timer = setTimeout(work, Math.max(0, delay)); }
  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || e.data?.source !== SOURCE || e.data?.type !== 'observations') return;
    syncScope(); const m = e.data;
    if (!owner || m.viewer !== owner || m.route !== route || typeof m.session !== 'string' || m.session.length > 80 || !Number.isSafeInteger(m.generation) || m.generation < 0) return;
    if (hookSession !== m.session) { hookSession = m.session; highestGeneration = -1; handled.clear(); }
    if (m.generation < highestGeneration) return; highestGeneration = m.generation;
    try { if (!Number.isSafeInteger(m.observationId) || m.observationId < 1) return; const batch = C.validateBatch(m.batch), fingerprint = `${m.session}:${m.generation}:${m.observationId}`; if (handled.has(fingerprint)) return;
      handled.add(fingerprint); if (handled.size > 40) handled.delete(handled.values().next().value);
      if (batches.length >= 8) { batch.truncated = true; batches.shift(); } batches.push(batch); schedule();
    } catch { /* Invalid MAIN-world data is not evidence. */ }
  });
  new MutationObserver(records => {
    const accountSelector = '[data-testid="AppTabBar_Profile_Link"], [data-testid="SideNav_AccountSwitcher_Button"], script:not([src])';
    const identityChanged = records.some(r => (r.type !== 'attributes' || r.attributeName === 'href') && ((r.target.nodeType === 3 ? r.target.parentElement : r.target)?.closest?.(accountSelector) || [...r.addedNodes || [], ...r.removedNodes || []].some(n => n.matches?.(accountSelector) || n.querySelector?.(accountSelector))));
    if (identityChanged) { if (!syncScope()) { epoch++; view = null; phase = owner ? 'loading' : 'waiting'; note = '账号证据已更新，正在重新核对'; batches.length = 0; } retryAt = 0; failures = 0; dirty = true; schedule(); }
    else if (records.some(r => !r.target.closest?.('.xsi-box') && (r.type !== 'attributes' || r.attributeName === 'href' || r.target.closest?.('article[data-testid="tweet"]') || r.target.querySelector?.('article[data-testid="tweet"]')))) { syncScope(); schedule(); }
  }).observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['href', 'class', 'style'] });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes['xSuite.interactions.v1']) { dirty = true; if (phase === 'error') retryAt = 0; schedule(); } });
  setInterval(() => { if (document.hidden) return; if (syncScope() || !view) dirty = true; if (dirty || batches.length) schedule(); }, 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncScope(); schedule(); } });
  syncScope(); schedule(); window.postMessage({ source: SOURCE, type: 'ready' }, location.origin);
})();
