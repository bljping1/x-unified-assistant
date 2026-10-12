import {scanResumeBlockReason} from '../core/scan-resume.js';
import {paginationHint} from '../core/following-locations.js';
import {normalizeListObservation} from '../collection/observation.js';
// Durable read-only task coordinator. A collector must claim each batch before reading.
// No X navigation or relationship mutations are performed by this module.
export const SCAN_TASK_KEY='blue-friends:scan-task:v1';
const active=new Set(['running','paused','interrupted']);
// Store only fixed diagnostic categories, never browser messages, URLs or response data.
const diagnosticCodes=new Set('ACCOUNT_NAVIGATION_UNAVAILABLE PAGINATION_CONFLICT ACCOUNT_IDENTITY_NOT_READY ACCOUNT_IDENTITY_CONFLICT ACCOUNT_IDENTITY_SOURCE_LIMIT ACCOUNT_IDENTITY_UNAVAILABLE PAGE_LOAD_TIMEOUT PAGE_NOT_READY PAGE_SCOPE_CHANGED NO_CELL FIBER_UNAVAILABLE PAGINATION_CONTROLLER_UNCONFIRMED PAGE_ADVANCE_FAILED ACCOUNT_MISMATCH ACCOUNT_OR_DOCUMENT_CHANGED DOCUMENT_CHANGED PAGE_BINDING_CHANGED RESPONSE_SETUP_MISSING RESPONSE_TAP_MISSING RESPONSE_CAPTURE_CLOSED RESPONSE_TIMEOUT RESPONSE_RECEIPT_MISMATCH RESPONSE_RESERVATION_MISMATCH RESPONSE_CHECKPOINT_MISMATCH RESPONSE_SESSION_UNAVAILABLE RESUME_RECEIPT_MISMATCH RATE_LIMITED AUTH_REQUIRED RESPONSE_FAILED RESPONSE_ERRORS RESPONSE_TOO_LARGE INVALID_RESPONSE_JSON INVALID_RESPONSE_SCOPE INVALID_USER INVALID_USER_HANDLE MISSING_RELATION_FIELDS CONFLICTING_USER UNSUPPORTED_TIMELINE UNSUPPORTED_INSTRUCTION UNSUPPORTED_ENTRY UNSUPPORTED_ENTRIES AMBIGUOUS_CURSOR INVALID_CURSOR SESSION_EXPIRED SESSION_CLOSED TAP_CLOSED PACKET_UNAVAILABLE STALE_TAP_ACK STALE_BATCH SCAN_TAB_NOT_BOUND SCAN_TAB_CLOSED SCAN_TAB_TAKEN_OVER SCAN_TAB_UNAVAILABLE BROWSER_SESSION_CHANGED'.split(' '));
const fail=code=>{throw new Error(code)};
export function createScanTasks(storage,{now=Date.now,uuid=()=>crypto.randomUUID(),persistEvidence=async()=>{},persistScope=async()=>{},storageEvents=null}={}){
 let queue=Promise.resolve(),initializationError=null,control=null,controlEpoch=0;
 const controlView=task=>task?{id:task.id,accountId:task.accountId,handle:task.handle,status:task.status,revision:task.revision}:null;
 const invalidateControl=(changes,area)=>{if(area==='local'&&changes[SCAN_TASK_KEY]){control=null;controlEpoch++}};
 storageEvents?.addListener(invalidateControl);
 const serialized=fn=>{const task=queue.then(()=>{if(initializationError)throw initializationError;return fn()});queue=task.catch(()=>{});return task};
 const get=async()=>{const epoch=controlEpoch;const task=await recover(structuredClone((await storage.get(SCAN_TASK_KEY))[SCAN_TASK_KEY]??null));if(epoch===controlEpoch)control=controlView(task);return task;};
 const save=async task=>{control=null;controlEpoch++;task.updatedAt=now();task.revision++;await storage.set({[SCAN_TASK_KEY]:task});return structuredClone(task)};
 const requireTask=(task,id)=>{if(!task||task.id!==id)fail('TASK_NOT_FOUND')};
 const revoke=task=>{task.generation++;task.lease=null;delete task.pausedLease};
 // All operations reconcile an outstanding write intent before changing task state.
 // persistEvidence must be atomic and idempotent for the same batch identity.
 const recover=async task=>{
  const pending=task?.pendingCommit;if(!pending)return task;
  await persistEvidence(structuredClone(pending.evidence));
  const known=new Set(task.rows.map(r=>r.id));
  for(const row of pending.evidence.rows)if(!known.has(row.id)){task.rows.push(row);known.add(row.id)}
  task.attempted-=task.lease.budget-pending.consumed;
  if(pending.cursor)task.cursor=pending.cursor;
  if(pending.responseCheckpoint)task.responseCheckpoint={...pending.responseCheckpoint,attempted:task.attempted};
  if(pending.unavailable)task.unavailableCount=(task.unavailableCount??0)+pending.unavailable;
  task.lease=null;delete task.pendingCommit;
  task.evidenceRevision=(task.evidenceRevision??0)+1;
  if((pending.endOfList&&!task.targetIds)||task.mode!=='full'&&task.rows.length>=task.limit){task.status='completed';task.reason=pending.endOfList?'END_OF_LIST':'UNIQUE_TARGET_REACHED'}
  else if(pending.endOfList&&task.targetIds){task.status='paused';task.reason='TARGETS_NOT_COVERED'}
  else if(task.attempted>=(task.readBudget??task.limit)){task.status='paused';task.reason='READ_BUDGET_EXHAUSTED'}
  return save(task);
 };
 // A newly created worker never resumes unattended, including an uncertain in-flight batch.
 const ready=serialized(async()=>{try{const task=await get();if(task?.status==='running'){const pending=task.lease?.retainOnPause&&task.lease.response?structuredClone(task.lease):null;revoke(task);if(pending)task.pausedLease=pending;task.status='interrupted';task.reason='WORKER_RESTARTED';await save(task)}}catch(error){initializationError=error;throw error}});
 return {
  ready,
  status:()=>serialized(get),
  // Only the coordinator writes task state. Mutation paths always reread durable
  // storage; this small guard snapshot is invalidated by writes and storage events.
  controlStatus:()=>serialized(async()=>structuredClone(storageEvents&&control?control:controlView(await get()))),
  // One bounded aggregate per run slice. Diagnostics never replay pending commits.
  recordTiming:({id,stages})=>serialized(async()=>{
   const task=structuredClone((await storage.get(SCAN_TASK_KEY))[SCAN_TASK_KEY]??null);requireTask(task,id);
   if(task.pendingCommit)return task;
   const totals=task.timings?.stages??{},out={};
   for(const name of ['bind','verify','renew','arm','acknowledge','close','advance','status','take','wait','parse','commit']){
    const value=stages?.[name],old=totals[name];
    const valid=v=>v&&Number.isSafeInteger(v.count)&&v.count>0&&v.count<=1000000&&Number.isFinite(v.totalMs)&&v.totalMs>=0&&v.totalMs<=86400000&&Number.isFinite(v.maxMs)&&v.maxMs>=0&&v.maxMs<=v.totalMs;
    if(valid(old))out[name]={count:old.count,totalMs:old.totalMs,maxMs:old.maxMs};
    if(valid(value)){const a=out[name]??{count:0,totalMs:0,maxMs:0};out[name]={count:Math.min(1000000,a.count+value.count),totalMs:Math.min(86400000,a.totalMs+value.totalMs),maxMs:Math.max(a.maxMs,value.maxMs)}}
   }
   task.timings={version:1,stages:out};return save(task);
  }),
  recordFailure:({id,code,stage})=>serialized(async()=>{
   const task=await get();requireTask(task,id);
   if(!['running','paused','interrupted'].includes(task.status))return task;
   task.lastFailure={code:diagnosticCodes.has(code)?code:'UNCLASSIFIED_ERROR',stage:['binding','reserve','arm','advance','awaiting','processing'].includes(stage)?stage:'unknown',at:now(),attempted:task.attempted,rows:task.rows.length};
   return save(task);
  }),
  start:({accountId,handle,limit,readBudget=limit,targetIds=null,window=null,mode=undefined,listKind=undefined})=>serialized(async()=>{
   if(!/^\d+$/.test(accountId||'')||!/^[A-Za-z0-9_]{1,15}$/.test(handle||'')||!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(readBudget)||readBudget<1||(!targetIds&&readBudget<limit))fail('INVALID_SCAN_SCOPE');
   if(targetIds&&(!Array.isArray(targetIds)||targetIds.length!==limit||new Set(targetIds).size!==limit||targetIds.some(id=>typeof id!=='string'||!/^\d+$/.test(id)||id===accountId)))fail('INVALID_SCAN_SCOPE');
   if(listKind!==undefined&&!['following','followers'].includes(listKind)||listKind==='followers'&&(targetIds||window))fail('INVALID_SCAN_SCOPE');
   if(mode!==undefined&&!['partial','full'].includes(mode)||mode==='full'&&(targetIds||window||limit!==Number.MAX_SAFE_INTEGER||readBudget!==Number.MAX_SAFE_INTEGER))fail('INVALID_SCAN_SCOPE');
   const previous=await get();if(previous&&active.has(previous.status))fail('TASK_ALREADY_ACTIVE');
   const task={...(listKind==='followers'?{listKind}:{}),...(mode==='full'?{mode}:{}),version:1,id:uuid(),accountId,handle,limit,readBudget,status:'running',revision:0,evidenceRevision:0,generation:0,lease:null,rows:[],attempted:0,createdAt:now(),...(targetIds?{targetIds:[...targetIds],window}: {})};
   if(targetIds)await persistScope(task);
   return save(task);
  }),
  claim:({id,accountId,size,retainOnPause=false})=>serialized(async()=>{
   const task=await get();requireTask(task,id);
   if(task.accountId!==accountId)fail('ACCOUNT_MISMATCH');
   if(task.status!=='running')fail('TASK_NOT_RUNNING');
   if(task.lease)fail('BATCH_ALREADY_ACTIVE');
   if(task.pendingRenewal)fail('RENEWAL_PENDING');
   if(!Number.isSafeInteger(size)||size<1||typeof retainOnPause!=='boolean'||retainOnPause&&size>50)fail('INVALID_BATCH_SIZE');
   const remaining=Math.min((task.readBudget??task.limit)-task.attempted,task.targetIds?Number.MAX_SAFE_INTEGER:task.limit-task.rows.length);
   if(remaining<=0)fail('SCAN_LIMIT_REACHED');
   task.lease={token:uuid(),generation:task.generation,budget:Math.min(size,remaining)};
   if(retainOnPause)Object.assign(task.lease,{retainOnPause:true,receiptToken:task.lease.token});
   // Reserve BEFORE collection: crashes, duplicates and discarded late results still cost budget.
   task.attempted+=task.lease.budget;
   return save(task);
  }),
  beginRenewal:({id,documentId,nextExpiresAt})=>serialized(async()=>{
   const task=await get();requireTask(task,id);const c=task.responseCheckpoint;
   if(task.status!=='running'||task.lease||!c||c.session.state!=='ready'||c.session.documentId!==documentId||c.attempted!==task.attempted||task.attempted>=(task.readBudget??task.limit))fail('RENEWAL_NOT_READY');
   if(task.pendingRenewal)return structuredClone(task);
   const previousExpiresAt=c.session.expiresAt;
   if(previousExpiresAt<=now()||!Number.isSafeInteger(nextExpiresAt)||nextExpiresAt<=previousExpiresAt||nextExpiresAt-now()>300000)fail('INVALID_RENEWAL_TIME');
   task.pendingRenewal={documentId,token:c.receiptToken,previousExpiresAt,nextExpiresAt};return save(task);
  }),
  completeRenewal:({id,documentId,nextExpiresAt})=>serialized(async()=>{
   const task=await get();requireTask(task,id);const p=task.pendingRenewal,c=task.responseCheckpoint;
   if(task.status!=='running'||task.lease||!p||p.documentId!==documentId||p.nextExpiresAt!==nextExpiresAt||nextExpiresAt<=now()||c?.session.documentId!==documentId||c.session.expiresAt!==p.previousExpiresAt||c.receiptToken!==p.token||c.attempted!==task.attempted)fail('STALE_RENEWAL');
   c.session.expiresAt=nextExpiresAt;delete task.pendingRenewal;return save(task);
  }),
  prepareResponse:({id,token,documentId,expiresAt,cursor=null,phase='prepared'})=>serialized(async()=>{
   const task=await get();requireTask(task,id);
   if(task.status!=='running'||!task.lease||task.lease.token!==token||!task.lease.retainOnPause)fail('STALE_BATCH');
   if(typeof documentId!=='string'||!documentId||!Number.isSafeInteger(expiresAt)||expiresAt<=now()||expiresAt-now()>300000||!(cursor===null||typeof cursor==='string'&&cursor.length>0&&cursor.length<=4096)||!['prepared','invoking'].includes(phase))fail('INVALID_RESPONSE_RESERVATION');
   const prior=task.lease.response;
   if(prior&&(prior.documentId!==documentId||prior.expiresAt!==expiresAt||prior.cursor!==cursor||prior.phase==='invoking'&&phase!=='invoking'))fail('RESPONSE_RESERVATION_CHANGED');
   task.lease.response={documentId,expiresAt,cursor,phase};return save(task);
  }),
  commit:({id,token,accountId,rows,endOfList=false,attempted,unavailable=0,responseCheckpoint=null})=>serialized(async()=>{
   const task=await get();requireTask(task,id);
   if(task.accountId!==accountId)fail('ACCOUNT_MISMATCH');
   if(task.status!=='running'||!task.lease||task.lease.token!==token)fail('STALE_BATCH');
   if(!Array.isArray(rows)||rows.length>task.lease.budget||typeof endOfList!=='boolean')fail('INVALID_BATCH');
   const consumed=attempted??task.lease.budget;
   if(!Number.isSafeInteger(unavailable)||unavailable<0||unavailable>consumed-rows.length)fail('INVALID_UNAVAILABLE_COUNT');
   if(!Number.isSafeInteger(consumed)||consumed<rows.length||consumed>task.lease.budget)fail('INVALID_READ_COUNT');
   const clean=rows.map(normalizeListObservation).map(row=>({...row,observedAt:row.observedAt??task.updatedAt}));
   if(clean.some(row=>(task.listKind==='followers')!==(row.relationEvidence?.kind==='followers-response-v1'||row.unverifiedListKind==='followers')))fail('INVALID_LIST_DIRECTION');
   if(responseCheckpoint&&(responseCheckpoint.session?.accountId!==accountId||typeof responseCheckpoint.receiptToken!=='string'||responseCheckpoint.receiptToken!==(task.lease.receiptToken??token)))fail('INVALID_RESPONSE_CHECKPOINT');
   const targets=task.targetIds?new Set(task.targetIds):null;
   const covered=targets?clean.filter(row=>targets.has(row.id)):clean;
   // Write intent before the second store. Replays use identical rows/timestamps and
   // a stable batch identity, including pages with no matching target rows.
   // Only a verified Following response reservation can attach a location hint.
   const request=task.lease.response;
   const entry=request?.cursor===null?null:task.responseCheckpoint?.session?.cursorEntry;
   const pagination=request&&responseCheckpoint&&clean.length&&(request.cursor===null||entry?.content.value===request.cursor)?paginationHint({version:1,listKind:task.listKind??'following',ordinal:(task.evidenceRevision??0)+1,observedAt:Math.max(...clean.map(r=>r.observedAt)),requestEntry:entry}):null;
   task.pendingCommit={evidence:{...(pagination?{pagination}:{}),...(task.listKind==='followers'?{listKind:task.listKind}:{}),accountId:task.accountId,taskId:task.id,batchId:task.lease.receiptToken??token,rows:covered,...(task.mode==='full'?{scanMode:'full',endOfList}:{})},consumed,unavailable,endOfList,cursor:clean.at(-1)?.id??null,...(responseCheckpoint?{responseCheckpoint:structuredClone(responseCheckpoint)}:{})};
   await save(task);
   return recover(task);
  }),
  pause:({id,reason='USER_PAUSED',interaction})=>serialized(async()=>{
   const task=await get();requireTask(task,id);if(task.status!=='running')fail('TASK_NOT_RUNNING');
   if(!['UPDATE_REQUIRED','FEATURE_EMERGENCY_DISABLED','FEATURE_NOT_OPEN','USER_PAUSED','USER_INTERACTION','RATE_LIMITED','TAB_TAKEN_OVER','TAB_CLOSED','ACCOUNT_CHANGED','PAGE_ERROR','NO_PROGRESS','RUN_SLICE_ENDED'].includes(reason))fail('INVALID_REASON');
   const pending=['USER_PAUSED','USER_INTERACTION','RATE_LIMITED'].includes(reason)&&task.lease?.retainOnPause===true?structuredClone(task.lease):null;
   if(reason==='RATE_LIMITED'&&pending?.response)pending.response.phase='rate-limited';
   revoke(task);if(pending)task.pausedLease=pending;task.status='paused';task.reason=reason;if(['LIST_SCROLL','RELATION_CONTROL'].includes(interaction))task.interaction={kind:interaction,at:now()};return save(task);
  }),
  invalidatePage:({id,reason})=>serialized(async()=>{
   const task=await get();requireTask(task,id);
   if(!['TAB_TAKEN_OVER','TAB_CLOSED'].includes(reason))fail('INVALID_REASON');
   if(!active.has(task.status))return task;
   revoke(task);task.status='paused';task.reason=reason;return save(task);
  }),
  resume:({id,accountId})=>serialized(async()=>{
   const task=await get();requireTask(task,id);if(task.accountId!==accountId)fail('ACCOUNT_MISMATCH');
   if(!['paused','interrupted'].includes(task.status))fail('TASK_NOT_RESUMABLE');
   if(['TAB_TAKEN_OVER','TAB_CLOSED'].includes(task.reason))fail('TASK_PAGE_UNAVAILABLE');
   // An exhausted/uncertain budget is never silently replenished.
   // TAB_FOREGROUND is read-only compatibility for tasks saved by old versions.
   const pending=['USER_PAUSED','TAB_FOREGROUND','USER_INTERACTION','RATE_LIMITED','WORKER_RESTARTED'].includes(task.reason)?task.pausedLease:null;
   if(pending&&(!Number.isSafeInteger(pending.budget)||pending.budget<1||pending.budget>50||typeof pending.receiptToken!=='string'||!pending.receiptToken||pending.retainOnPause!==true||pending.budget>task.attempted))fail('INVALID_PAUSED_LEASE');
   if(!pending&&task.attempted>=(task.readBudget??task.limit))fail('SCAN_LIMIT_REACHED');
   const blocked=scanResumeBlockReason(task,now());if(blocked)fail(blocked);
   revoke(task);
   if(pending)task.lease={token:uuid(),generation:task.generation,budget:pending.budget,retainOnPause:true,receiptToken:pending.receiptToken,...(pending.response?{response:structuredClone(pending.response)}:{})};
   task.status='running';task.reason=null;delete task.interaction;delete task.lastFailure;return save(task);
  }),
  stop:({id})=>serialized(async()=>{const task=await get();requireTask(task,id);if(!active.has(task.status))fail('TASK_NOT_ACTIVE');revoke(task);task.status='stopped';task.reason='USER_STOPPED';return save(task)})
 };
}
