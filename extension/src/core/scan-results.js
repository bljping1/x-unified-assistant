import {normalizeListObservation,observedListRelation} from '../collection/observation.js';
// Project persisted evidence without converting an incomplete read to a snapshot.
export function projectScanResults(batches,{accountId,taskId=null}){
 const order=scanListOrder(batches.filter(b=>!taskId||b.taskId===taskId),accountId);
 const people=new Map();let latestAt=null,fullRequested=false,listEndObserved=false,listKind='following';
 for(const batch of batches){
  if(batch.accountId!==accountId||taskId&&batch.taskId!==taskId)continue;
  if(batch.listKind==='followers')listKind='followers';
  if(taskId&&batch.scanMode==='full'){fullRequested=true;listEndObserved||=batch.endOfList===true;}
  for(const raw of batch.rows){
   const row=normalizeListObservation(raw);
   if(!Number.isSafeInteger(row.observedAt))continue;
   const old=people.get(row.id),firstRecordedAt=Math.min(old?.firstRecordedAt??row.observedAt,row.observedAt);
   latestAt=Math.max(latestAt??0,row.observedAt);
   if(old&&old.observedAt>row.observedAt){old.firstRecordedAt=firstRecordedAt;continue}
   const conflict=old?.observedAt===row.observedAt&&(old.handle!==row.handle||old.incoming!==row.incoming||old.outgoing!==row.outgoing);
   people.set(row.id,{...row,firstRecordedAt,relation:conflict||old?.conflict&&old.observedAt===row.observedAt?'unknown':observedListRelation(row),conflict:!!(conflict||old?.conflict&&old.observedAt===row.observedAt)});
  }
 }
 return {accountId,taskId,latestAt,...(listKind==='followers'?{listKind}:{}),...(fullRequested?{fullRequested,listEndObserved}:{}),people:[...people.values()].sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity)||a.id.localeCompare(b.id))};
}

// Missing coverage is not negative relationship evidence. Use only the frozen task scope.
export function projectCoverage(model,scope){
 if(!scope||scope.accountId!==model.accountId||scope.taskId!==model.taskId)return null;
 const covered=new Set(model.people.map(p=>p.id)),targets=[...new Set(scope.targetIds)];
 return {total:targets.length,covered:targets.filter(id=>covered.has(id)).length,missingIds:targets.filter(id=>!covered.has(id)),window:scope.window};
}

/** Latest scan first, preserving captured page/row order within each task.
 * This is presentation order only, never a claim about real follow timestamps.
 */
export function scanListOrder(batches,accountId,batchKeys=[]){
 const commits=new Map(batchKeys.map((key,i)=>[key,i])),groups=new Map();
 for(const batch of batches){
  if(batch.accountId!==accountId||!batch.rows?.length)continue;
  const times=batch.rows.map(r=>r.observedAt).filter(Number.isSafeInteger);if(!times.length)continue;
  const start=times.reduce((a,b)=>Math.min(a,b),Infinity),end=times.reduce((a,b)=>Math.max(a,b),0);
  let group=groups.get(batch.taskId);if(!group){group={id:batch.taskId,end:0,batches:[]};groups.set(batch.taskId,group)}
  group.end=Math.max(group.end,end);group.batches.push({batch,start});
 }
 const order=new Map();
 for(const group of [...groups.values()].sort((a,b)=>b.end-a.end||String(a.id).localeCompare(String(b.id)))){
  group.batches.sort((a,b)=>commits.has(a.batch.key)&&commits.has(b.batch.key)?commits.get(a.batch.key)-commits.get(b.batch.key):a.start-b.start||String(a.batch.key??a.batch.batchId??'').localeCompare(String(b.batch.key??b.batch.batchId??'')));
  for(const {batch} of group.batches)for(const row of batch.rows)if(!order.has(row.id))order.set(row.id,order.size);
 }
 return order;
}

// Preserve X order inside each scan; independently added profiles join by their
// first local record, never by profile refresh or favorite-toggle time.
export function relationListOrder(batches,accountId,batchKeys,people){
 const order=scanListOrder(batches,accountId,batchKeys);
 const seen=new Map();
 for(const b of batches)if(b.accountId===accountId)for(const r of b.rows??[])if(Number.isSafeInteger(r.observedAt))seen.set(r.id,Math.max(seen.get(r.id)??0,r.observedAt));
 const rows=[...order.keys()].filter(id=>people[id]);
 const extra=Object.values(people).filter(p=>!order.has(p.id)).sort((a,b)=>(b.firstRecordedAt??0)-(a.firstRecordedAt??0)||a.id.localeCompare(b.id));
 for(const p of extra){let at=rows.findIndex(id=>(seen.get(id)??people[id]?.firstRecordedAt??0)<(p.firstRecordedAt??0));if(at<0)at=rows.length;rows.splice(at,0,p.id);}
 return new Map(rows.map((id,i)=>[id,i]));
}
