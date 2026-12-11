import './growth-core.js';
import {activity30Key,scanSummary} from './activity30-scan.js';
import {openDatabase} from '../src/storage/database.js';
import {auditRecentProtected,selectAuditUnfollowCandidates} from '../src/core/relations.js';
import {cachedDisplayProfile} from '../ui/account-display.js';

const G = globalThis.XSuiteGrowthCore;
const GROUPS = ['review', 'adult', 'inactive', 'old', 'unknown', 'all', 'quiet30', 'uncertain30'];
const PAGE_SIZE = 50;
const isFollowing = relation => ['mutual', 'outgoing', 'following'].includes(relation);

export function auditFollowing(account, relation, {days = 90, group = 'review', page = 0} = {}, now = Date.now(), report = null, allRows = false) {
  if (![30, 90, 180, 365].includes(days) || !GROUPS.includes(group) || !Number.isSafeInteger(page) || page < 0) throw Error('关注体检筛选条件无效');
  const since = now - days * G.DAY, fresh = now - 7 * G.DAY;
  const people = relation?.people ?? {}, users = account?.users ?? {};
  const favorites = new Set(relation?.favorites);
  const eligible = new Set(relation ? selectAuditUnfollowCandidates(relation,now) : []);
  const posts = new Map();
  for (const [id, p] of Object.entries(account?.posts ?? {})) {
    if (!p.t || p.t > now) continue;
    const item = posts.get(p.a) || {latest: 0, adultAt: 0};
    item.latest = Math.max(item.latest, p.t);
    if (p.adultMedia && p.t >= now - 90 * G.DAY && p.t > item.adultAt) {
      item.adultAt = p.t; item.adultId = id;
    }
    posts.set(p.a, item);
  }

  const counts = Object.fromEntries(GROUPS.map(key => [key, 0])), matches = [];
  for (const id of new Set([...Object.keys(people), ...Object.keys(users)])) {
    if (!G.id(id) || id === account?.meId || id === relation?.accountId) continue;
    const u = users[id] || {}, p = people[id], relAt = p?.relationObservedAt || 0;
    const useRelation = relAt > 0 && relAt >= (u.followAt || 0);
    if (useRelation ? !isFollowing(p.relation) : u.iFollow !== true) continue;
    const h = G.handle((p?.profileObservedAt || 0) > (u.seen || 0) ? p.handle || u.handle : u.handle || p?.handle);
    const sample = posts.get(id), latest = Math.max(u.activityAt || 0, sample?.latest || 0);
    const profileBioNewer = typeof p?.bio === 'string' && (p.profileObservedAt || 0) > (u.bioAt || 0);
    const adultTerm = profileBioNewer ? G.matchAdultBio(p.bio) : u.adultTerm;
    const adult = !!adultTerm || !!sample?.adultId;
    const protection = favorites.has(id) ? '特别关注' : p && auditRecentProtected(relation, p, now) ? '近期保护' : '';
    const reasons = [];
    if (adultTerm) reasons.push('简介含「' + adultTerm + '」');
    if (sample?.adultId) reasons.push('近 90 天有媒体明确标注为成人内容');
    let activity = 'unknown';
    if (latest >= since) activity = 'recent';
    else if (u.countAt >= fresh && u.pc === 0 && u.ca && u.ca <= since) {
      activity = 'inactive'; reasons.push('注册已满 ' + days + ' 天，本周读取的公开帖子数为 0');
    } else if (u.profileChecked >= fresh && u.profilePostAt && u.profilePostAt < since) {
      activity = 'inactive'; reasons.push('本周核看的个人主页首屏，最新可见帖子早于 ' + days + ' 天');
    } else if (u.countAt >= fresh && u.countSince && u.countAt - u.countSince >= days * G.DAY) {
      activity = 'inactive'; reasons.push('相隔至少 ' + days + ' 天的公开帖子数相同，最近一次在本周');
    } else if (latest) {
      activity = 'old'; reasons.push('已见帖子均早于 ' + days + ' 天，近期发帖情况待核实');
    }
    const check=report?.results[id];
    const freshCheck=check && check.checkedAt<=now && now-check.checkedAt<G.DAY;
    const recentPost=(sample?.latest || 0)>=now-30*G.DAY;
    const checked=freshCheck ? (recentPost?'recent':check.status) : null;
    const groups = ['all'];
    if (checked==='quiet') groups.push('quiet30');
    if (checked==='unknown') groups.push('uncertain30');
    if (days===30 && checked) {
      activity=checked==='quiet'?'inactive':checked==='recent'?'recent':'unknown';
      // Replace the passive inactivity explanation with the direct check.
      reasons.splice(Number(!!adultTerm)+Number(!!sample?.adultId));
      if (checked==='quiet') reasons.push(check.reason==='zero'?'检查时公开帖子数为 0，注册已满 30 天':'帖子与回复首屏中，最近可见发帖早于 30 天');
      if (checked==='unknown') reasons.push('本次未取得足够的公开发帖记录');
    }
    if (!protection) {
      if (adult) groups.push('adult');
      if (activity === 'inactive') groups.push('inactive');
      if (adult || activity === 'inactive') groups.push('review');
      if (activity === 'old' || activity === 'unknown') groups.push(activity);
    }
    for (const key of groups) counts[key]++;
    if (groups.includes(group)) matches.push({id, handle: h, name: u.name || p?.name || h || id, reasons, activity, protection, selectable:eligible.has(id), mutual:p?.relation==='mutual',
      latest:Math.max(latest, freshCheck ? check.latest || 0 : 0), checkedAt: freshCheck ? check.checkedAt : null, adultId: sample?.adultId || null, followAt: useRelation ? relAt : u.followAt, adult, bioAt: adultTerm ? (profileBioNewer ? p.profileObservedAt : u.bioAt) : null});
  }
  matches.sort((a, b) => Number(b.adult) - Number(a.adult) || b.followAt - a.followAt || a.id.localeCompare(b.id));
  const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  page = Math.min(page, lastPage);
  return {counts, page, lastPage, rows: allRows ? matches : matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)};
}

export async function resolveAuditAccount(api, state, {viewer: requestedViewer, initialAccountId}) {
  const selectedId = requestedViewer === undefined ? G.id(initialAccountId) : null;
  const keys = ['blue-friends:last-profile'];
  if (selectedId) keys.push('blue-friends:profile:' + selectedId);
  const cache = await api.storage.local.get(keys);
  const cached = cachedDisplayProfile(cache, selectedId);
  const cachedHandle = G.handle(cached?.handle);
  const accounts = new Set(Object.keys(state.accounts));
  if (cachedHandle) accounts.add(cachedHandle);
  let viewer;
  if (requestedViewer !== undefined) {
    viewer = G.handle(requestedViewer);
    if (!viewer || !accounts.has(viewer)) throw Error('所选观察账号不存在');
  } else if (selectedId) {
    viewer = cachedHandle || Object.keys(state.accounts).find(h => state.accounts[h].meId === selectedId) || null;
  } else {
    viewer = cachedHandle || (accounts.size === 1 ? [...accounts][0] : null);
  }
  const expectedId = selectedId || (viewer && viewer === cachedHandle ? cached.accountId : null);
  let account = viewer && Object.hasOwn(state.accounts, viewer) ? state.accounts[viewer] : null;
  if (expectedId && account?.meId && account.meId !== expectedId) account = null;
  return {viewer, account, accountId: expectedId || account?.meId || null, accounts: [...accounts].sort()};
}

export async function readFollowingAudit(api, state, options, now, targetsOnly = false) {
  const {viewer, accountId, account, accounts} = await resolveAuditAccount(api, state, options);
  let relation = null, db;
  if (accountId) {
    try {
      const existing = await globalThis.indexedDB?.databases?.();
      if (existing?.some(d => d.name === 'blue-friends-next' && d.version === 3)) {
        db = await openDatabase();
        relation = await db.get(accountId);
      }
    } finally { db?.close(); }
  }
  if (targetsOnly) {
    const all=auditFollowing(account,relation,{group:'all'},now,null,true);
    return {viewer,accountId,targets:all.rows.map(({id,handle})=>({id,handle}))};
  }
  const key=activity30Key(viewer,accountId);
  const stored=(await api.storage.local.get(key))[key];
  const report=stored?.viewer===viewer && stored?.accountId===accountId ? stored : null;
  return {viewer, accountId, scan30:scanSummary(report), instanceId:relation?.instanceId ?? null, accounts, ...auditFollowing(account, relation, options, now, report)};
}
