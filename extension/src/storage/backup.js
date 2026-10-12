import {setInlineFavorite} from '../core/inline-favorites.js';
import {mergeCleanupResult,normalizeCleanupResult} from '../core/cleanup-results.js';
import { createAccount, applyObservation, setFavorite, setPreferences, DomainError } from '../core/relations.js';
import {mergeListObservations} from '../core/merge-list-observations.js';
const error = code => { throw new DomainError(code); };
const object = v => v && typeof v === 'object' && !Array.isArray(v);
function keys(value, allowed) {
  if (!object(value) || Object.keys(value).some(k => !allowed.includes(k))) error('INVALID_BACKUP_FIELDS');
}
export function exportBackup(account, now = Date.now()) {
  if (!Number.isSafeInteger(now) || now < (account.lastObservationAt ?? 0)) error('INVALID_EXPORT_TIME');
  if((account.cleanupResults??[]).some(r=>r.observedAt>now||r.recheck?.observedAt>now))error('INVALID_EXPORT_TIME');
  const protectedProfiles=account.favorites.map(id=>account.people[id]).filter(p=>p?.profileOnly).map(p=>({id:p.id,handle:p.handle,name:p.name,firstRecordedAt:p.firstRecordedAt}));
  if(protectedProfiles.some(p=>p.firstRecordedAt>now))error('INVALID_EXPORT_TIME');
  const availability=account.listObservations?.some(r=>r.accountStatus||r.unverifiedListKind)||account.cleanupResults?.some(r=>r.reason||r.relationCheck||r.recheck?.followedBy!==undefined);
  const extendedFilters=account.preferences.unverifiedOnly!==undefined||account.preferences.days==='all';
  // Export source observations, not derived reputation or executable plans.
  return JSON.stringify({ format: 'blue-friends-local-backup', version: account.preferences.unverifiedOnly!==undefined||account.preferences.days==='all'?15:account.preferences.protectRecent!==undefined?14:account.cleanupResults?.some(r=>r.recheck?.followedBy!==undefined)?13:account.cleanupResults?.some(r=>r.relationCheck)?12:availability?11:protectedProfiles.length?10:account.listObservations?.some(r=>r.followingCount!=null||r.followersCount!=null)?9:(account.cleanupResults?.some(r=>r.action==='follow-back')||account.listObservations?.some(r=>r.relationEvidence?.kind==='followers-response-v1'))?8:account.listObservations?.some(r=>r.verification)?7:account.listObservations?.some(r=>r.bioCoverage==='response-text')?6:account.listObservations?.some(r=>r.relationEvidence?.kind==='following-response-v1')?5:account.listObservations?.some(r=>r.relationEvidence)?4:account.cleanupResults?.length?3:account.listObservations?.length?2:1, exportedAt: now,
    accountId: account.accountId, observations: account.observations,
    favorites: account.favorites,...((extendedFilters||account.preferences.protectRecent!==undefined||availability||protectedProfiles.length)?{protectedProfiles}:{}), preferences: account.preferences,
    ...((extendedFilters||account.preferences.protectRecent!==undefined||availability||protectedProfiles.length||account.listObservations?.length||account.cleanupResults?.length)?{listObservations:account.listObservations??[]}:{}) ,
    ...((extendedFilters||account.preferences.protectRecent!==undefined||availability||protectedProfiles.length||account.cleanupResults?.length||account.listObservations?.some(r=>r.relationEvidence||r.followingCount!=null||r.followersCount!=null))?{cleanupResults:account.cleanupResults??[]}:{}) }, null, 2);
}

/** Parse and reconstruct in memory before any database transaction begins. */
export function prepareRestore(text, expectedAccountId, now = Date.now()) {
  let input;
  try { input = JSON.parse(text); } catch { error('INVALID_BACKUP_JSON'); }
  keys(input, ['format','version','exportedAt','accountId','observations','favorites','preferences',...(input?.version>=10?['protectedProfiles']:[]),...([2,3,4,5,6,7,8,9,10,11,12,13,14,15].includes(input?.version)?['listObservations']:[]),...([3,4,5,6,7,8,9,10,11,12,13,14,15].includes(input?.version)?['cleanupResults']:[])]);
  if (input.format !== 'blue-friends-local-backup' || ![1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].includes(input.version)) error('UNSUPPORTED_BACKUP');
  if (input.accountId !== expectedAccountId) error('ACCOUNT_MISMATCH');
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(input.exportedAt) || input.exportedAt < 0 || input.exportedAt > now) error('INVALID_EXPORT_TIME');
  if (!Array.isArray(input.observations) || !Array.isArray(input.favorites)) error('INVALID_BACKUP_LIST');
  let account = createAccount(expectedAccountId);
  let previousSnapshotAt = -1;
  const timeline=[];
  for (const observation of input.observations) {
    keys(observation, ['observedAt','source','followingComplete','followersComplete','following','followers']);
    if (observation.observedAt > input.exportedAt) error('FUTURE_OBSERVATION');
    if (!Number.isSafeInteger(observation.observedAt) || observation.observedAt <= previousSnapshotAt) error('OUT_OF_ORDER_OBSERVATION');
    previousSnapshotAt=observation.observedAt;
    timeline.push({at:observation.observedAt,observation});
  }
  if([2,3,4,5,6,7,8,9,10,11,12,13,14,15].includes(input.version)){
    if(!Array.isArray(input.listObservations))error('INVALID_BACKUP_LIST');
    for(const row of input.listObservations){
      keys(row,['id','handle','name','avatar','bio','bioCoverage','incoming','outgoing','observedAt',...(input.version>=11?['accountStatus','unverifiedListKind']:[]),...(input.version>=4?['relationEvidence','blue']:[]),...(input.version>=7?['verification']:[]),...(input.version>=9?['followingCount','followersCount']:[])]);
      if(input.version<6&&row.bioCoverage==='response-text')error('INVALID_BACKUP_PROFILE_VERSION');
      if(input.version<8&&row.relationEvidence?.kind==='followers-response-v1')error('INVALID_BACKUP_EVIDENCE_VERSION');
      if(input.version<5&&row.relationEvidence?.kind==='following-response-v1')error('INVALID_BACKUP_EVIDENCE_VERSION');
      if(!Number.isSafeInteger(row.observedAt)||row.observedAt>input.exportedAt)error('FUTURE_OBSERVATION');
    }
    for(const row of input.listObservations)timeline.push({at:row.observedAt,row});
  }
  if([3,4,5,6,7,8,9,10,11,12,13,14,15].includes(input.version)){
    if(!Array.isArray(input.cleanupResults))error('INVALID_BACKUP_LIST');
    for(const receipt of input.cleanupResults){
      keys(receipt,['accountId','taskId','personId','status','observedAt','source','recheck',...(input.version>=12?['relationCheck']:[]),...(input.version>=11?['reason']:[]),...(input.version>=8?['action']:[])]);
      const clean=normalizeCleanupResult({...receipt,source:'user-import'});if(clean.observedAt>input.exportedAt||clean.recheck?.observedAt>input.exportedAt)error('FUTURE_OBSERVATION');
      timeline.push({at:clean.recheck?.observedAt??clean.observedAt,receipt:clean});
    }
  }
  timeline.sort((a,b)=>a.at-b.at || (a.receipt?2:a.row?1:0)-(b.receipt?2:b.row?1:0));
  for(const item of timeline)account=item.receipt?mergeCleanupResult(account,item.receipt):item.row?mergeListObservations(account,[item.row]):applyObservation(account,{...item.observation,accountId:expectedAccountId});
  if (new Set(input.favorites).size !== input.favorites.length) error('DUPLICATE_FAVORITE');
  if(input.version>=10){
    if(!Array.isArray(input.protectedProfiles)||input.protectedProfiles.length>input.favorites.length)error('INVALID_PROTECTED_PROFILES');
    const seen=new Set();for(const p of input.protectedProfiles){
      keys(p,['id','handle','name','firstRecordedAt']);
      if(seen.has(p.id)||!input.favorites.includes(p.id)||typeof p.name!=='string'||p.name.length>200||!Number.isSafeInteger(p.firstRecordedAt)||p.firstRecordedAt<0||p.firstRecordedAt>input.exportedAt)error('INVALID_PROTECTED_PROFILES');seen.add(p.id);
      if(account.people[p.id])error('DUPLICATE_PROTECTED_PROFILE');
      account=setInlineFavorite(account,p,true,p.firstRecordedAt);
    }
  }
  for (const personId of input.favorites) account = setFavorite(account, personId, true);
  if(input.version<14&&input.preferences?.protectRecent!==undefined)error('INVALID_BACKUP_FIELDS');
  if(input.version<15&&(input.preferences?.unverifiedOnly!==undefined||input.preferences?.days==='all'))error('INVALID_BACKUP_FIELDS');
  account = setPreferences(account, input.preferences, now);
  return { account, summary: { accountId: account.accountId, people: Object.keys(account.people).length,
    observations: account.observations.length, events: account.events.length,
    favorites: account.favorites.length, latestObservationAt: account.lastObservationAt,
    exportedAt: input.exportedAt, restoredActions: 0, independentIdentityVerified: false } };
}
