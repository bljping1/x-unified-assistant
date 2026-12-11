import {refreshListTransitions} from './list-transitions.js';
/** Local observation rules. No network access; no public identity attestation. */
export const DAY = 86_400_000;
export const RECENT_PROTECTION_HOURS = 24;
export const SCHEMA_VERSION = 1;
export class DomainError extends Error {
  constructor(code) { super(code); this.name = 'DomainError'; this.code = code; }
}
const fail = code => { throw new DomainError(code); };
const id = value => typeof value === 'string' && /^[0-9]{1,25}$/.test(value) ? value : fail('INVALID_ACCOUNT_ID');
const time = value => Number.isSafeInteger(value) && value >= 0 ? value : fail('INVALID_TIME');
const clone = value => structuredClone(value);

export function createAccount(accountId) {
  return { schemaVersion: SCHEMA_VERSION, accountId: id(accountId), instanceId: crypto.randomUUID(), revision: 0,
    lastObservationAt: null, lastCompleteAt: null, latestComplete: false,
    people: {}, favorites: [], events: [], observations: [],
    preferences: { kind: 'pending', days: 7, waitHours: RECENT_PROTECTION_HOURS, blueOnly: true, motion: true, protectRecent: true } };
}

function normalizePeople(list) {
  if (!Array.isArray(list)) fail('INVALID_LIST');
  const result = new Map();
  for (const item of list) {
    if (!item || typeof item !== 'object') fail('INVALID_PERSON');
    const personId = id(item.id);
    if (result.has(personId)) fail('DUPLICATE_PERSON');
    if (item.handle != null && !/^[a-zA-Z0-9_]{1,15}$/.test(item.handle)) fail('INVALID_HANDLE');
    if (item.name != null && (typeof item.name !== 'string' || item.name.length > 200)) fail('INVALID_NAME');
    if (item.blue != null && typeof item.blue !== 'boolean') fail('INVALID_BLUE_STATE');
    result.set(personId, { id: personId, handle: item.handle ?? null, name: item.name ?? null,
      blue: item.blue ?? null });
  }
  return result;
}

function relationship(outgoing, incoming) {
  return outgoing && incoming ? 'mutual' : outgoing ? 'outgoing' : incoming ? 'incoming' : 'none';
}

/** Strictly ordered snapshots. Completeness is adapter-reported, never server proof. */
export function applyObservation(current, observation) {
  if (observation.accountId !== current.accountId) fail('ACCOUNT_MISMATCH');
  const at = time(observation.observedAt);
  if (current.lastObservationAt !== null && at <= current.lastObservationAt) fail('OUT_OF_ORDER_OBSERVATION');
  if (typeof observation.followingComplete !== 'boolean' || typeof observation.followersComplete !== 'boolean') fail('MISSING_COMPLETENESS');
  const following = normalizePeople(observation.following);
  const followers = normalizePeople(observation.followers);
  if (following.has(current.accountId) || followers.has(current.accountId)) fail('SELF_RELATION');
  // Different list pages must not silently disagree about identity or certification.
  for (const [personId, a] of following) {
    const b = followers.get(personId);
    if (b && ['name', 'handle', 'blue'].some(k => a[k] !== null && b[k] !== null && a[k] !== b[k])) fail('CONFLICTING_PROFILE');
  }
  const next = clone(current);
  const complete = observation.followingComplete && observation.followersComplete;
  const source = ['fixture', 'user-import', 'adapter'].includes(observation.source) ? observation.source : fail('UNKNOWN_SOURCE');
  next.revision++;
  next.lastObservationAt = at;
  next.latestComplete = complete;
  // Keep observed lists for local history; nothing is uploaded or auto-pruned here.
  next.observations.push({ observedAt: at, source, followingComplete: observation.followingComplete,
    followersComplete: observation.followersComplete, following: [...following.values()], followers: [...followers.values()] });
  const event = (personId, type, detail = {}) => next.events.push({
    id: `${current.accountId}:${at}:${personId}:${type}`, personId, type, observedAt: at,
    intervalStart: current.lastCompleteAt, source, independentProof: false, ...detail
  });
  const allIds = new Set([...Object.keys(next.people), ...following.keys(), ...followers.keys()]);
  for (const personId of allIds) {
    const a = following.get(personId), b = followers.get(personId);
    const observed = a || b;
    const old = next.people[personId];
    const person = old || { id: personId, name: null, handle: null, blue: null,
      profileObservedAt: null, relation: 'unknown', relationObservedAt: null,
      firstObservedFollowingAt: null, baselineFollowing: false,
      everMutual: false, lostAt: null, returnedAt: null, orderEvidence: 'unknown' };
    if (observed) {
      const merged = { name: a?.name ?? b?.name ?? null, handle: a?.handle ?? b?.handle ?? null,
        blue: a?.blue ?? b?.blue ?? null };
      if (person.handle && merged.handle && person.handle !== merged.handle) event(personId, 'renamed', { before: person.handle, after: merged.handle });
      Object.assign(person, merged, { profileObservedAt: at });
    }
    if (complete) {
      const was = person.relation;
      const now = relationship(following.has(personId), followers.has(personId));
      const initial = current.lastCompleteAt === null;
      if (initial) {
        person.baselineFollowing = following.has(personId);
      } else {
        const beforeOutgoing = was === 'mutual' || was === 'outgoing';
        if (!beforeOutgoing && following.has(personId)) {
          person.firstObservedFollowingAt = at;
          person.baselineFollowing = false;
          event(personId, 'following_observed');
        }
        if (was !== 'mutual' && now === 'mutual') {
          if (person.everMutual) { person.returnedAt = at; event(personId, 'mutual_returned'); }
          else event(personId, 'mutual_observed');
        }
        if (was === 'mutual' && now !== 'mutual') {
          person.lostAt = at;
          person.returnedAt = null;
          // A snapshot interval does not prove which action happened first.
          person.orderEvidence = 'unknown';
          event(personId, 'mutual_lost', { currentRelation: now, actionOrder: 'unknown' });
        }
      }
      person.relation = now;
      person.relationObservedAt = at;
      person.everMutual ||= now === 'mutual';
    }
    next.people[personId] = person;
  }
  if (complete) next.lastCompleteAt = at;
  refreshListTransitions(next,Object.keys(next.people));
  return next;
}

export function setFavorite(current, personId, enabled) {
  id(personId);
  if (!current.people[personId]) fail('UNKNOWN_PERSON');
  if (typeof enabled !== 'boolean') fail('INVALID_FAVORITE');
  const next = clone(current), set = new Set(next.favorites);
  enabled ? set.add(personId) : set.delete(personId);
  next.favorites = [...set].sort();
  next.revision++;
  return next;
}

export function labelFor(account, personId) {
  const p = account.people[personId];
  if (!p || !account.latestComplete || p.relation === 'unknown') return '先别冤枉 ta';
  if (p.relation === 'mutual') return p.returnedAt ? '恢复互关' : '互关';
  // Negative nickname requires stronger order evidence than local snapshots provide.
  if (p.relation === 'outgoing') return p.everMutual ? '曾互关，现已取关我' : '对方未回关我';
  return p.relation === 'none' ? '已无关注关系' : '对方关注我';
}

export function normalizeFilter(filter, now) {
  time(now);
  if (!['pending', 'lost'].includes(filter.kind)) fail('INVALID_FILTER_KIND');
  if (!Number.isFinite(filter.waitHours) || filter.waitHours < 0 || filter.waitHours > 8760) fail('INVALID_WAIT');
  let from, to;
  if ([1, 3, 7].includes(filter.days)) { from = Math.max(0, now - filter.days * DAY); to = now; }
  else if (filter.days === 'all') { from = 0; to = now; }
  else if (filter.days === 'custom') { from = time(filter.from); to = time(filter.to); }
  else fail('INVALID_RANGE');
  if (from > to || to > now) fail('INVALID_RANGE');
  return { kind: filter.kind, from, to, waitHours: filter.waitHours, blueOnly: filter.blueOnly === true, ...(filter.unverifiedOnly?{unverifiedOnly:true}:{}), ...(filter.days==='all'?{allTime:true}:{}) };
}

// Per-person evidence allows bounded scans; it does not authorize an external action.
function explicitOutgoing(person) {
 const e=person.relationEvidence;
 return person.relation==='outgoing'&&['component-fields-v1','following-response-v1'].includes(e?.kind)&&e.following===true&&e.followedBy===false&&Number.isSafeInteger(e.observedAt)&&e.observedAt===person.relationObservedAt;
}
function hasCandidateEvidence(account){return account.latestComplete||Object.values(account.people).some(explicitOutgoing)}

function candidatesInRange(account, filter, now) {
  if (!hasCandidateEvidence(account)) return [];
  const favorites=new Set(account.favorites);
  return Object.values(account.people).filter(p => {
    if (isRecentProtected(account,p,now) || p.accountStatus || favorites.has(p.id) || p.relation !== 'outgoing') return false;
    const explicit=explicitOutgoing(p);
    if(!account.latestComplete&&!explicit)return false;
    if(filter.unverifiedOnly&&(p.blue!==false||['blue','gold','grey'].includes(p.verification)))return false;
    if (filter.blueOnly && (p.blue !== true || (explicit?p.relationEvidence.blue!==true||p.profileObservedAt!==p.relationObservedAt:p.profileObservedAt !== account.lastCompleteAt))) return false;
    if (filter.kind === 'lost' && !p.everMutual) return false;
    const at = p.everMutual ? p.lostBlueDetectedAt??p.lostAt : p.firstObservedFollowingAt??(explicit?p.firstRecordedAt:null);
    if (!Number.isSafeInteger(at) || at < filter.from || at > filter.to) return false;
    return now - at >= filter.waitHours * 3_600_000;
  }).map(p => p.id).sort();
}

export function selectCandidates(account, filter, now) {
  return candidatesInRange(account, normalizeFilter(filter, now), now);
}

/** Frozen preview is a local plan, never an authorization to run external actions. */
export function createPreview(account, filter, selectedIds, now, previewId) {
  if (typeof previewId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(previewId)) fail('INVALID_PREVIEW_ID');
  if (!hasCandidateEvidence(account)) fail('INCOMPLETE_OBSERVATION');
  const normalized = normalizeFilter(filter, now);
  const eligible = new Set(candidatesInRange(account, normalized, now));
  if (!Array.isArray(selectedIds) || !selectedIds.length) fail('EMPTY_SELECTION');
  if (new Set(selectedIds).size !== selectedIds.length || selectedIds.some(v => !eligible.has(v))) fail('INELIGIBLE_SELECTION');
  return { schemaVersion: SCHEMA_VERSION, id: previewId, accountId: account.accountId,
    instanceId: account.instanceId, revision: account.revision, status: 'pending', createdAt: now, expiresAt: now + 300_000,
    filter: normalized, ids: [...selectedIds].sort() };
}

// Follow-back requires an explicit incoming-only observation. Favorites protect
// against removal; they do not prevent following a person back.
export function selectFollowBackCandidates(account) {
 return Object.values(account.people).filter(p=>{
  const e=p.relationEvidence;
  return !p.accountStatus&&p.id!==account.accountId&&p.relation==='incoming'&&e?.kind==='followers-response-v1'&&e.following===false&&e.followedBy===true&&Number.isSafeInteger(e.observedAt)&&e.observedAt===p.relationObservedAt;
 }).map(p=>p.id).sort();
}
// Optional protection uses local first/change records, never the actual follow date.
// Older accounts without a saved preference receive the default protection.
export function isRecentProtectionEnabled(account) {
 return account.preferences.protectRecent!==false;
}
export function recentProtectionUntil(person) {
 const at=person.everMutual?(person.lostBlueDetectedAt??person.lostAt):(person.firstRecordedAt??person.firstObservedFollowingAt);
 return Number.isSafeInteger(at)?at+RECENT_PROTECTION_HOURS*3_600_000:null;
}
export function isRecentProtected(account,person,now=Date.now()) {
 if(!isRecentProtectionEnabled(account))return false;
 const until=recentProtectionUntil(person);
 return until===null||now<until;
}
// Explicit manual removal respects optional recent-record protection.
// It still excludes favorites and requires a proven outgoing-only relation.
export function selectManagedUnfollowCandidates(account,now=Date.now()) {
 const favorites=new Set(account.favorites),rechecked=new Map();
 for(const receipt of account.cleanupResults??[]){const r=receipt.recheck;if(r?.following===true&&r.followedBy===undefined)rechecked.set(receipt.personId,Math.max(rechecked.get(receipt.personId)??-1,r.observedAt))}
 // Manual preview only: the executor still requires fresh explicit non-mutual evidence.
 return Object.values(account.people).filter(p=>!p.accountStatus&&p.id!==account.accountId&&!favorites.has(p.id)&&!isRecentProtected(account,p,now)&&(p.relation==='outgoing'&&(explicitOutgoing(p)||account.latestComplete)||p.relation==='unknown'&&rechecked.has(p.id)&&rechecked.get(p.id)===p.relationObservedAt)).map(p=>p.id).sort();
}
// A mutual account has no loss date. Use its recorded start/return for this explicit review.
export function auditRecentProtected(account, person, now) {
 if (person.relation !== 'mutual') return isRecentProtected(account, person, now);
 const at = Math.max(person.firstRecordedAt || person.firstObservedFollowingAt || person.profileObservedAt || 0,
   person.returnedAt || 0, person.lostAt || 0);
 return isRecentProtectionEnabled(account) && (!at || now < at + RECENT_PROTECTION_HOURS * 3600000);
}
export function selectAuditUnfollowCandidates(account, now) {
 const favorites = new Set(account.favorites);
 return Object.values(account.people).filter(p => {
  if (p.id === account.accountId || p.accountStatus || favorites.has(p.id) || !/^[A-Za-z0-9_]{1,15}$/.test(p.handle || '')) return false;
  if (!['mutual', 'outgoing'].includes(p.relation) || auditRecentProtected(account, p, now)) return false;
  const e = p.relationEvidence;
  return account.latestComplete || (['following-response-v1','followers-response-v1','component-fields-v1'].includes(e?.kind)
    && e.observedAt === p.relationObservedAt && e.following === true && e.followedBy === (p.relation === 'mutual'));
 }).map(p => p.id);
}
export function directedCandidates(account, action, now) {
 if (action === 'follow-back') return selectFollowBackCandidates(account);
 if (action === 'audit-unfollow') return selectAuditUnfollowCandidates(account, now);
 if (action === 'unfollow-selected') return selectManagedUnfollowCandidates(account, now);
 fail('INVALID_ACTION');
}
export function matchesCleanupRelation(action, evidence, mutualApproved = false) {
 if (!evidence || evidence.accountStatus) return false;
 if (action === 'follow-back') return evidence.following === false && evidence.followedBy === true;
 return evidence.following === true && (evidence.followedBy === false ||
   (action === 'audit-unfollow' && mutualApproved && evidence.followedBy === true));
}
export function createManagedUnfollowPreview(account,selectedIds,now,previewId) {
 return createDirectedPreview(account,selectedIds,now,previewId,'unfollow-selected');
}
export function createFollowBackPreview(account,selectedIds,now,previewId) {return createDirectedPreview(account,selectedIds,now,previewId,'follow-back')}
export function createDirectedPreview(account,selectedIds,now,previewId,action) {
 time(now);
 if(typeof previewId!=='string'||!/^[a-zA-Z0-9_-]{8,80}$/.test(previewId))fail('INVALID_PREVIEW_ID');
 const eligible=new Set(directedCandidates(account,action,now));
 if(!Array.isArray(selectedIds)||!selectedIds.length)fail('EMPTY_SELECTION');
 if(new Set(selectedIds).size!==selectedIds.length||selectedIds.some(v=>!eligible.has(v)))fail('INELIGIBLE_SELECTION');
 return {schemaVersion:SCHEMA_VERSION,id:previewId,accountId:account.accountId,instanceId:account.instanceId,revision:account.revision,status:'pending',createdAt:now,expiresAt:now+300000,action,...(action==='audit-unfollow'?{mutualIds:selectedIds.filter(id=>account.people[id].relation==='mutual').sort()}:{}),ids:[...selectedIds].sort()};
}

function validatePreview(account, preview, activeAccountId, now, enforceExpiry=true) {
  time(now);
  if (preview.status !== 'pending') return { ok: false, reason: 'CANCELLED' };
  if (preview.accountId !== account.accountId || activeAccountId !== account.accountId) return { ok: false, reason: 'ACCOUNT_CHANGED' };
  if (now < preview.createdAt || enforceExpiry && now >= preview.expiresAt) return { ok: false, reason: 'EXPIRED' };
  if (preview.instanceId !== account.instanceId) return { ok: false, reason: 'RESTORED_ACCOUNT' };
  if (preview.revision !== account.revision) return { ok: false, reason: 'STATE_CHANGED' };
  if(preview.action!==undefined&&!['follow-back','unfollow-selected','audit-unfollow'].includes(preview.action))return {ok:false,reason:'INVALID_ACTION'};
  if (preview.action==='audit-unfollow') {
    const mutual=preview.ids.filter(id=>account.people[id]?.relation==='mutual').sort();
    if (JSON.stringify(preview.mutualIds)!==JSON.stringify(mutual)) return {ok:false,reason:'STATE_CHANGED'};
  }
  if (!preview.action&&!hasCandidateEvidence(account)) return { ok: false, reason: 'INCOMPLETE_OBSERVATION' };
  const eligible = new Set(preview.action?directedCandidates(account,preview.action,now):candidatesInRange(account, preview.filter, now));
  if (preview.ids.some(personId => !eligible.has(personId))) return { ok: false, reason: 'INELIGIBLE_SELECTION' };
  return { ok: true, ids: [...preview.ids], externalActionAuthorized: false };
}

export function checkPreview(account, preview, activeAccountId, now) {
  return validatePreview(account, preview, activeAccountId, now);
}

// Only an already-admitted, durable task can outlive the preview's start window.
// This neither admits a new task nor refreshes any per-click evidence or claim.
export function checkExecutionPreview(account, preview, activeAccountId, task, now) {
  if (task?.status!=='running'||task.previewId!==preview.id||task.accountId!==preview.accountId||
      !Number.isSafeInteger(task.createdAt)||task.createdAt<preview.createdAt||task.createdAt>=preview.expiresAt||
      now<task.createdAt||JSON.stringify(task.preview)!==JSON.stringify(preview))
    return {ok:false,reason:'INVALID_EXECUTION_CONFIRMATION'};
  return validatePreview(account, preview, activeAccountId, now, false);
}

/** Preference changes invalidate prior plans; they never start an action queue. */
export function setPreferences(account, patch, now) {
  const allowed = ['kind', 'days', 'from', 'to', 'waitHours', 'blueOnly', 'unverifiedOnly', 'motion', 'protectRecent'];
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).some(k => !allowed.includes(k))) fail('INVALID_PREFERENCE');
  for (const key of ['blueOnly', 'unverifiedOnly', 'motion', 'protectRecent']) {
    if (key in patch && typeof patch[key] !== 'boolean') fail('INVALID_PREFERENCE');
  }
  const next = clone(account);
  next.preferences = { ...next.preferences, ...patch };
  if(patch.blueOnly===true&&patch.unverifiedOnly===true)fail('INVALID_PREFERENCE');
  if(patch.blueOnly===true&&next.preferences.unverifiedOnly!==undefined)next.preferences.unverifiedOnly=false;
  if(patch.unverifiedOnly===true)next.preferences.blueOnly=false;
  normalizeFilter(next.preferences, now);
  next.revision++;
  return next;
}

export function cancelPreview(preview) {
  return { ...clone(preview), status: 'cancelled' };
}
