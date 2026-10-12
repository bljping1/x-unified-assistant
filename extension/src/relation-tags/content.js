(function renderFollowStatus() {
  const MESSAGE_SOURCE = "x-follow-status-extension";
  const NAME = '[data-testid="User-Name"]';
  const CELL = '[data-testid="UserCell"]';
  const QUOTE = '[data-testid="quoteTweet"],[data-testid="card.wrapper"],blockquote,[role="blockquote"],[data-testid="socialContext"]';
  const relationships = new Map(), rendered = new Map(), evidenceNodes = new WeakMap();
  let refreshQueued = false, observedViewer = "";

  function normalizeHandle(handle) {
    const value = typeof handle === "string" ? handle.trim().replace(/^@/, "").toLowerCase() : "";
    return /^[a-z0-9_]{1,15}$/.test(value) ? value : "";
  }

  function handleFromProfileLink(link) {
    try {
      const url = new URL(link.getAttribute("href"), location.origin);
      const match = url.origin === location.origin && /^\/([A-Za-z0-9_]{1,15})\/?$/.exec(url.pathname);
      const handle = normalizeHandle(match?.[1]);
      return ["home", "explore", "notifications", "messages", "settings", "compose", "search", "i"].includes(handle) ? "" : handle;
    } catch { return ""; }
  }

  function viewerHandle() {
    const link = document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
    return link ? handleFromProfileLink(link) : "";
  }

  function authorHandle(root) {
    const handles = new Set([...root.querySelectorAll("a[href]")].filter(link => !link.closest(QUOTE)).map(handleFromProfileLink).filter(Boolean));
    return handles.size === 1 ? [...handles][0] : "";
  }

  function quoted(root, article) {
    for (let node = root; node && node !== article; node = node.parentElement) {
      if (node.matches(QUOTE) || node.getAttribute("role") === "link") return true;
    }
    return false;
  }

  function surfaces() {
    const result = new Set();
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      // Only the main author: quoted tweets and retweet attribution are distinct.
      const name = [...article.querySelectorAll(NAME)].find(root => root.closest('article[data-testid="tweet"]') === article && !quoted(root, article));
      if (name) result.add(name);
    }
    for (const root of document.querySelectorAll(NAME)) {
      if (root.closest('article[data-testid="tweet"]') || root.closest(QUOTE)) continue;
      const scope = root.closest(CELL) || root.closest('[data-testid="notification"]');
      if (scope && !quoted(root, scope)) result.add(root);
    }
    for (const cell of document.querySelectorAll(CELL)) {
      if (!cell.querySelector(NAME) && !cell.closest('article[data-testid="tweet"]') && !cell.closest(QUOTE)) result.add(cell);
    }
    return result;
  }

  function visible(node) {
    const css = getComputedStyle(node);
    return !!node.getClientRects().length && css.visibility !== "hidden" && css.display !== "none";
  }

  function pageEvidence(root, record) {
    // A UserCell is an explicit single-author surface; never search the whole
    // tweet/notification where another author's follow controls can be present.
    const cell = root.closest(CELL), scope = cell && authorHandle(cell) === authorHandle(root) ? cell : root;
    const following = new Set(); let followedBy = null;
    for (const node of scope.querySelectorAll('[data-testid$="-follow"],[data-testid$="-unfollow"],[data-testid="userFollowIndicator"]')) {
      if (!visible(node) || node.closest(QUOTE)) continue;
      const id = node.getAttribute("data-testid");
      const signature = id + "|" + node.textContent, previous = evidenceNodes.get(node);
      // Reused controls can still belong to the preceding account/author while
      // React updates the surrounding href. Wait for new evidence in that case.
      if (previous && previous.record !== record && previous.signature === signature) continue;
      evidenceNodes.set(node, { record, signature });
      if (id === "userFollowIndicator") followedBy = true;
      else if (/^\d+-unfollow$/.test(id)) following.add(true);
      else if (/^\d+-follow$/.test(id)) following.add(false);
    }
    return { following: following.size === 1 ? [...following][0] : null, followedBy };
  }

  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  function updateBadge(badge, handle, relation) {
    const mutual = relation.following === true && relation.followedBy === true;
    const direction = (value, subject) => value === true ? `${subject}已关注` : value === false ? `${subject}未关注` : `${subject}：未知`;
    const mine = direction(relation.following, "我"), theirs = direction(relation.followedBy, "他");
    const state = value => value === true ? "yes" : value === false ? "no" : "unknown";
    const signature = state(relation.following) + ":" + state(relation.followedBy);
    if (badge.dataset.relation !== signature) {
      if (mutual) setText(badge, "互关");
      else if (relation.following == null && relation.followedBy == null) setText(badge, "关系待识别");
      else {
        const span = (value, label) => { const node = document.createElement("span"); node.className = "x-follow-direction"; node.dataset.state = state(value); node.textContent = label; return node; };
        badge.replaceChildren(span(relation.following, mine), document.createTextNode(" · "), span(relation.followedBy, theirs));
      }
      badge.dataset.relation = signature;
    }
    badge.dataset.following = state(relation.following); badge.dataset.followedBy = state(relation.followedBy);
    badge.dataset.mutual = String(mutual); badge.dataset.handle = handle;
    const description = `@${handle}：${relation.following == null ? "我是否关注他：未知" : mine + "他"}，${relation.followedBy == null ? "他是否关注我：未知" : theirs + "我"}`;
    badge.setAttribute("aria-label", description);
    badge.title = description + (relation.following == null || relation.followedBy == null ? "。尚未观察到对应关系字段；未知不代表未关注。" : "。依据当前账号已观察到的关系信息。");
  }

  function placeBadge(root, badge) {
    const brand = root.querySelector("[data-bf-inline]");
    if (brand) {
      // The retired inline badge kept the icon last inside the nickname. Placing
      // before it avoids two observers repeatedly moving each other's nodes.
      // For verified authors the icon instead must stay immediately after the
      // verification anchor. Put our label before that pair, not between it.
      const verified = '[data-testid="icon-verified"],[data-icon="icon-verified-business-color"],[data-icon="icon-verified-premium-color"]';
      let previous = brand.previousElementSibling; if (previous === badge) previous = previous.previousElementSibling;
      const before = previous && (previous.matches(verified) || previous.querySelector(verified)) ? previous : brand;
      if (badge.parentElement !== before.parentElement || badge.nextSibling !== before) before.before(badge);
      return;
    }
    const link = [...root.querySelectorAll("a[href]")].find(node => handleFromProfileLink(node) && !node.textContent.trim().startsWith("@"));
    if (!link) return;
    // Preserve the nickname as the first text node so the existing icon's
    // nickname discovery never mistakes our relation text for the author.
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT, { acceptNode: node => node.textContent.trim() && !node.textContent.trim().startsWith("@") && !node.parentElement.closest('.x-follow-status,[data-bf-inline],script,style') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    const nickname = walker.nextNode()?.parentElement;
    if (nickname && (badge.parentElement !== nickname || nickname.lastChild !== badge)) nickname.append(badge);
  }

  function refresh() {
    refreshQueued = false;
    const viewer = viewerHandle();
    if (viewer !== observedViewer) { relationships.clear(); observedViewer = viewer; }
    const roots = surfaces();
    for (const [root, record] of rendered) {
      if (!root.isConnected || !roots.has(root)) { record.badge.remove(); rendered.delete(root); }
    }
    for (const root of roots) {
      const handle = authorHandle(root); let record = rendered.get(root);
      if (!viewer || !handle || handle === viewer) { record?.badge.remove(); rendered.delete(root); continue; }
      if (record && (record.handle !== handle || record.viewer !== viewer)) { record.badge.remove(); rendered.delete(root); record = null; }
      if (!record) {
        const badge = document.createElement("span"); badge.className = "x-follow-status"; badge.setAttribute("role", "note");
        record = { badge, handle, viewer }; rendered.set(root, record);
      }
      const cached = relationships.get(handle), evidence = pageEvidence(root, record);
      updateBadge(record.badge, handle, { following: cached?.following ?? evidence.following ?? null, followedBy: cached?.followedBy ?? evidence.followedBy ?? null });
      // Remove stale/cloned badges only within this exact author surface.
      for (const other of root.querySelectorAll(".x-follow-status")) if (other !== record.badge && other.closest(NAME + "," + CELL) === root) other.remove();
      placeBadge(root, record.badge);
    }
  }

  function queueRefresh() {
    if (refreshQueued) return;
    refreshQueued = true; queueMicrotask(refresh);
  }

  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const message = event.data;
    if (message?.source === MESSAGE_SOURCE && message.type === "hook-ready") { window.postMessage({ source: MESSAGE_SOURCE, type: "ready" }, location.origin); return; }
    if (!message || message.source !== MESSAGE_SOURCE || message.type !== "relationships" || !Array.isArray(message.relationships)) return;
    const viewer = viewerHandle();
    if (!viewer || message.viewer !== viewer) return;
    if (observedViewer !== viewer) { relationships.clear(); observedViewer = viewer; }
    for (const relationship of message.relationships.slice(0, 500)) {
      const handle = normalizeHandle(relationship?.handle); if (!handle) continue;
      const previous = relationships.get(handle);
      relationships.set(handle, { handle,
        following: typeof relationship.following === "boolean" ? relationship.following : previous?.following ?? null,
        followedBy: typeof relationship.followedBy === "boolean" ? relationship.followedBy : previous?.followedBy ?? null });
    }
    while (relationships.size > 2000) relationships.delete(relationships.keys().next().value);
    queueRefresh();
  });

  new MutationObserver(mutations => {
    if (mutations.some(mutation => !(mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement)?.closest(".x-follow-status"))) queueRefresh();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["href", "data-testid", "hidden", "style", "class"] });
  window.addEventListener("popstate", queueRefresh);
  window.addEventListener("pageshow", queueRefresh);
  queueRefresh();
  window.postMessage({ source: MESSAGE_SOURCE, type: "ready" }, location.origin);
})();
