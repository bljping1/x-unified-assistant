// Extract only the evidence needed from the public profile and the first Posts & replies page.
(() => {
  const id = value => typeof value === 'string' && /^\d{1,25}$/.test(value);
  let owner, timeline, failure, route;
  function capture(url, payload, status, requestedRoute) {
    if (location.href !== requestedRoute || !/^\/\w{1,15}\/with_replies\/?$/.test(location.pathname)) return;
    const endpoint = new URL(url, location.origin);
    if (endpoint.origin !== location.origin) return;
    const op = endpoint.pathname.split('/').pop();
    if (!['UserByScreenName','UserTweetsAndReplies'].includes(op)) return;
    let vars;
    try { vars = JSON.parse(endpoint.searchParams.get('variables')); } catch { return; }
    if (!vars || vars.cursor) return;
    const handle = location.pathname.split('/')[1].toLowerCase();
    if (op === 'UserByScreenName' && vars.screen_name?.toLowerCase() !== handle) return;
    if (op === 'UserTweetsAndReplies' && !id(vars.userId)) return;
    if (route !== requestedRoute) { route = requestedRoute; owner = timeline = failure = null; }
    if (status === 429 || payload?.errors?.some(e => e.code === 88)) { failure = 'rate'; return; }
    if (status === 401 || payload?.errors?.some(e => [32,89,215].includes(e.code))) { failure = 'login'; return; }
    if (status !== 200 || payload?.errors?.length) { failure = 'unavailable'; return; }
    const u = payload?.data?.user?.result;
    if (op === 'UserByScreenName') {
      if (!id(u?.rest_id) || (u.core?.screen_name || u.legacy?.screen_name)?.toLowerCase() !== handle) {failure='unavailable';return;}
      owner = {id:u.rest_id, zero:u.legacy?.statuses_count === 0, created:Date.parse(u.core?.created_at || u.legacy?.created_at),
        private:u.privacy?.protected === true || u.legacy?.protected === true, unfollowed:u.relationship_perspectives?.following === false};
      return;
    }
    if (u?.rest_id && u.rest_id !== vars.userId) return;
    const instructions = (u?.timeline_v2?.timeline || u?.timeline?.timeline)?.instructions;
    if (!Array.isArray(instructions)) {failure='unavailable';return;}
    let latest = 0, pinnedAt = 0, incomplete = false;
    function tweet(item, pinned=false) {
      if (item?.promotedMetadata) return;
      const raw = item?.tweet_results?.result, post = raw?.tweet || raw, legacy = post?.legacy;
      const author = post?.core?.user_results?.result?.rest_id || legacy?.user_id_str;
      if (!legacy || !id(author)) {if (!pinned) incomplete=true;return;}
      if (author !== vars.userId || legacy.retweeted_status_result || post.retweeted_status_result) return;
      const date = Date.parse(legacy.created_at);
      if (Number.isFinite(date) && date > 0 && date <= Date.now()) {
        if (pinned) pinnedAt=Math.max(pinnedAt,date);
        else latest=Math.max(latest,date);
      } else if (!pinned) incomplete=true;
    }
    for (const inst of instructions) {
      if (inst.type === 'TimelinePinEntry') tweet(inst.entry?.content?.itemContent,true);
      if (inst.type === 'TimelineAddToModule' || inst.type === 'TimelineReplaceEntry') incomplete=true;
      if (inst.type !== 'TimelineAddEntries') continue;
      for (const entry of inst.entries || []) {
        if (/^tweet-\d+$/.test(entry.entryId)) tweet(entry.content?.itemContent, entry.content?.itemContent?.socialContext?.contextType==='Pin');
        else if (/^(profile-conversation|conversationthread)-/.test(entry.entryId)) {
          const items=entry.content?.items;
          if (!Array.isArray(items) || !items.length) incomplete=true;
          else for (const row of items) tweet(row.item?.itemContent);
        } else if (!/^(cursor-|who-to-follow-|promoted-|who-to-subscribe-|trends-)/.test(entry.entryId || '')) incomplete=true;
      }
    }
    timeline = {id:vars.userId, latest, pinnedAt, incomplete};
  }
  function read(targetId, cutoff) {
    if (route !== location.href) return null;
    if (failure === 'rate' || failure === 'login') return {status:failure};
    if (owner && (owner.id !== targetId || owner.unfollowed) || timeline && timeline.id !== targetId) return {status:'unknown',reason:'identity'};
    const positive=Math.max(timeline?.latest || 0,timeline?.pinnedAt || 0);
    if (positive>=cutoff) return {status:'recent',latest:positive};
    if (owner?.private || failure) return {status:'unknown',reason:'unavailable'};
    if (owner?.zero && owner.created > 0 && owner.created <= cutoff && !timeline?.latest) return {status:'quiet',reason:'zero'};
    if (timeline && owner) {
      if (timeline.latest && !timeline.incomplete) return {status:'quiet',reason:'timeline',latest:timeline.latest};
      return {status:'unknown',reason:'incomplete'};
    }
    return null;
  }
  globalThis.XSuiteActivity30Page = {capture,read};
})();
