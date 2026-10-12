/* Only reads the displayed post's own timestamp and analytics count. No network or storage. */
(() => {
  'use strict';
  const C = globalThis.XSuitePostSpeed, ARTICLE = 'article[data-testid="tweet"]';
  if (!C || globalThis.__xSuitePostSpeed || !['https://x.com', 'https://twitter.com'].includes(location.origin) || window.top !== window) return;
  globalThis.__xSuitePostSpeed = true;
  const slots = new Map(); let timer;
  function own(node, article) {
    if (node.closest(ARTICLE) !== article) return false;
    for (let n = node; n && n !== article; n = n.parentElement) {
      if (n.matches('[data-testid="socialContext"], [data-testid="quoteTweet"], [data-testid="quotedTweet"], [data-testid="tweetQuote"], [data-testid="card.wrapper"], blockquote') || n.matches('[role="link"]') && n.querySelector('[data-testid="User-Name"]')) return false;
    }
    return true;
  }
  function status(value, analytics = false) {
    try {
      const u = new URL(value, location.origin);
      if (u.origin !== location.origin || u.username || u.password) return null;
      return u.pathname.match(analytics ? /^\/[A-Za-z0-9_]{1,15}\/status\/(\d+)\/analytics\/?$/ : /^\/[A-Za-z0-9_]{1,15}\/status\/(\d+)\/?$/)?.[1] || null;
    } catch { return null; }
  }
  function read(article) {
    const times = [...article.querySelectorAll('time[datetime]')].filter(n => own(n, article) && status(n.closest('a[href]')?.getAttribute('href')));
    if (times.length !== 1) return null;
    const id = status(times[0].closest('a').getAttribute('href'));
    const analytics = [...article.querySelectorAll('a[href*="/analytics"]')].find(n => own(n, article) && status(n.getAttribute('href'), true) === id);
    if (!analytics) return null;
    // aria-label often contains the unrounded count; text is a rounded fallback.
    const views = C.count(analytics.getAttribute('aria-label')) ?? C.count(analytics.textContent);
    const value = C.calculate(views, times[0].getAttribute('datetime'));
    return value ? { id, ...value } : null;
  }
  const vertical = node => { const s = getComputedStyle(node); return ['block', 'flow-root'].includes(s.display) || s.display.includes('flex') && s.flexDirection === 'column'; };
  function anchor(article) {
    const headers = [...article.querySelectorAll('[data-testid="User-Name"]')].filter(n => own(n, article));
    if (headers.length !== 1) return null;
    for (let n = headers[0]; n && n !== article && n.parentElement; n = n.parentElement) {
      if (vertical(n.parentElement)) return { node: n, before: false };
    }
    for (const n of article.querySelectorAll('[data-testid="tweetText"], [data-testid="tweetPhoto"], [data-testid="videoPlayer"]')) {
      if (own(n, article) && vertical(n.parentElement)) return { node: n, before: true };
    }
    return null;
  }
  function render() {
    timer = null;
    for (const [article, slot] of slots) if (!article.isConnected || !slot.isConnected || !vertical(slot.parentElement)) { slot.remove(); slots.delete(article); }
    for (const article of document.querySelectorAll(ARTICLE)) {
      if (article.parentElement?.closest(ARTICLE)) continue;
      const data = read(article), at = data && anchor(article);
      let badge = slots.get(article);
      if (!data || !at) { badge?.remove(); slots.delete(article); continue; }
      if (!badge) {
        badge = document.createElement('span'); badge.className = 'xsv-badge'; badge.tabIndex = 0;
        if (at.before) at.node.before(badge); else at.node.after(badge);
        slots.set(article, badge);
      }
      const label = data.pending ? '流速 · 刚发布' : data.text;
      const description = data.pending ? '发布不足 1 分钟，暂不计算平均流速。' : `平均浏览量/小时：${Math.round(data.rate).toLocaleString('zh-CN')}。按页面浏览量 ${data.total.toLocaleString('zh-CN')} ÷ 发布至今时长计算；页面读数可能经过四舍五入。飙升与爆热是平均值分档，不表示最近一小时新增或实际加速度。页面浏览量变化时更新，每分钟重算时长；不会主动请求 X。`;
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.title !== description) { badge.title = description; badge.setAttribute('aria-label', `${label}。${description}`); }
      badge.dataset.tier = data.pending ? 'pending' : data.tier; badge.dataset.postId = data.id;
    }
  }
  function schedule() { if (!timer) timer = setTimeout(render, 120); }
  new MutationObserver(records => {
    if (records.some(r => {
      const node = r.target.nodeType === Node.ELEMENT_NODE ? r.target : r.target.parentElement;
      if (node?.closest('.xsv-badge')) return false;
      if (r.type === 'attributes' || r.type === 'characterData') return !!node?.closest(ARTICLE);
      if ([...r.removedNodes].some(n => n.nodeType === Node.ELEMENT_NODE && n.matches('.xsv-badge'))) return true;
      return [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === Node.ELEMENT_NODE && !n.matches('.xsv-badge') && (n.matches(ARTICLE) || n.querySelector(ARTICLE))) || !!node?.closest(ARTICLE) && ![...r.addedNodes, ...r.removedNodes].every(n => n.nodeType === Node.ELEMENT_NODE && n.matches('.xsv-badge'));
    })) schedule();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'datetime', 'aria-label', 'class', 'style'] });
  setInterval(() => { if (!document.hidden) schedule(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
  schedule();
})();
