export const lostBlueDetectedAt=person=>person?.lostBlueDetectedAt??person?.lostAt??(person?.cleanupUnfollowedAt&&person.relationEvidence?.followedBy===false?person.relationEvidence.observedAt:null);
export const isLostBlue=person=>!person?.accountStatus&&person?.blue===true&&person.everMutual===true&&person.relation!=='mutual'&&(person.relation==='outgoing'||Number.isSafeInteger(lostBlueDetectedAt(person)));
// Reconstruct display-only history for older installed records; no schema migration.
export function projectLostBlueHistory(account){
 if(!account)return account;const latest=new Map();
 for(const e of account.events??[])if(['mutual_lost','mutual_returned','mutual_observed'].includes(e.type)&&(!latest.has(e.personId)||latest.get(e.personId).observedAt<e.observedAt))latest.set(e.personId,e);
 for(const [id,e] of latest){const p=account.people[id];if(!p)continue;if(p.relation==='mutual'||e.type!=='mutual_lost')delete p.lostBlueDetectedAt;else p.lostBlueDetectedAt=e.observedAt;}
 return account;
}
export function chinaDayStart(now){const offset=8*3600000;return Math.floor((now+offset)/86400000)*86400000-offset}
/** Shared local observation metrics. Unknown coverage is null, never zero. */
export function relationshipStatistics(account,now=Date.now()){
 if(!Number.isSafeInteger(now)||now<0)throw Error('INVALID_STATISTICS_TIME');
 const from=chinaDayStart(now),at=account?.lastObservationAt;
 const known=account?.latestComplete===true&&Number.isSafeInteger(at)&&at<=now&&Number.isSafeInteger(account.lastCompleteAt)&&account.lastCompleteAt<=at;
 const todayKnown=known&&account.lastCompleteAt>=from;
 // Daily changes describe observed people; partial scans never establish account totals.
 const todayObserved=todayKnown||(Number.isSafeInteger(at)&&at<=now&&(account?.listObservations??[]).some(row=>row.relationEvidence&&row.observedAt>=from&&row.observedAt<=now));
 const dailyScope=todayKnown?'complete':todayObserved?'partial':'unknown';
 const people=Object.values(account?.people??{});
 const recorded=people.filter(p=>Number.isSafeInteger(p.relationObservedAt)&&p.relationObservedAt<=now);
 const recordedKnown=known||recorded.length>0;
 const currentPeople=known?people:recorded;
 const recordedCounts={known:recordedKnown,scope:known?'complete':recordedKnown?'partial':'unknown',mutual:recordedKnown?currentPeople.filter(p=>p.relation==='mutual'&&!p.cleanupUnfollowedAt).length:null,waiting:recordedKnown?currentPeople.filter(p=>p.relation==='outgoing'&&!p.everMutual&&!p.cleanupUnfollowedAt).length:null};
 recordedCounts.lost=recordedKnown?currentPeople.filter(p=>isLostBlue(p)).length:null;
 const countEvents=type=>new Set((account?.events??[]).filter(e=>e.type===type&&e.observedAt>=from&&e.observedAt<=now).map(e=>e.personId)).size;
 // Array.every on an empty full-snapshot list does not make real partial data a fixture.
 const snapshots=account?.observations??[];
 const fixture=snapshots.length>0&&snapshots.every(o=>o.source==='fixture')&&!(account.listObservations?.length)&&!(account.cleanupResults?.length);
 return {recorded:recordedCounts,from,to:now,observedAt:at??null,known,todayKnown,todayObserved,dailyScope,source:fixture?'fixture':'local',
  mutual:known?people.filter(p=>p.relation==='mutual').length:null,
  waiting:known?people.filter(p=>p.relation==='outgoing'&&!p.everMutual).length:null,
  newMutual:todayObserved?countEvents('mutual_observed'):null,
  returned:todayObserved?countEvents('mutual_returned'):null,gems:null};
}

export const METRIC_LABELS={mutual:'当前互关账号',waiting:'对方未回关我',lost:'曾互关、现对方未关注',newMutual:'今日新增互关',returned:'今日恢复互关'};
/** Drill-down uses the exact same coverage and predicates as the displayed count. */
export function statisticPersonIds(account,key,now=Date.now()){
 if(!Object.hasOwn(METRIC_LABELS,key))return [];
 const stats=relationshipStatistics(account,now);
 if(key==='newMutual'||key==='returned')return stats.todayObserved?[...new Set((account.events??[]).filter(e=>e.type===(key==='newMutual'?'mutual_observed':'mutual_returned')&&e.observedAt>=stats.from&&e.observedAt<=stats.to).map(e=>e.personId))]:[];
 if(!stats.recorded.known)return [];
 return Object.values(account.people).filter(p=>(stats.known||Number.isSafeInteger(p.relationObservedAt)&&p.relationObservedAt<=now)&&(key==='lost'||!p.cleanupUnfollowedAt)&&(key==='mutual'?p.relation==='mutual':key==='waiting'?p.relation==='outgoing'&&!p.everMutual:isLostBlue(p))).map(p=>p.id);
}
export function metricRoute(accountId,key){return /^\d{1,25}$/.test(accountId??'')&&Object.hasOwn(METRIC_LABELS,key)?'relations?account='+encodeURIComponent(accountId)+'&metric='+key:null}
