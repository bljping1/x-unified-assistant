import {remainingCleanupIds} from '../core/cleanup-continuation.js';
import {paginationHint} from '../core/following-locations.js';
import {checkPreview,checkExecutionPreview,matchesCleanupRelation} from '../core/relations.js';

// Internal durable ledger, not a website/UI command handler or an X executor.
// Dependencies must supply a background-owned confirmed preview and live evidence.
export const CLEANUP_TASK_KEY='blue-friends:cleanup-tasks:v1';
const fail=code=>{throw Error(code)};
const copy=value=>structuredClone(value);
export function createCleanupTasks(storage,{loadAccount,loadConfirmedPreview,loadExecutionConfirmation,now=Date.now,uuid=()=>crypto.randomUUID()}={}){
 let chain=Promise.resolve(),fatal=null;
 const serial=fn=>{const result=chain.then(()=>{if(fatal)throw fatal;return fn()});chain=result.catch(()=>{});return result};
 const read=async()=>copy((await storage.get(CLEANUP_TASK_KEY))[CLEANUP_TASK_KEY]??{version:1,tasks:[]});
 const write=async ledger=>{try{await storage.set({[CLEANUP_TASK_KEY]:ledger})}catch(error){fatal=error;throw error}};
 const find=(ledger,id)=>ledger.tasks.find(t=>t.id===id)??fail('TASK_NOT_FOUND');
 const finish=task=>{if(!task.items.some(i=>['queued','inflight'].includes(i.status))){task.status=task.items.some(i=>i.status==='cancelled')?'interrupted':'completed';if(task.status==='interrupted')task.reason='TARGETS_UNAVAILABLE';task.finishedAt=now()}};
 const interrupt=(task,reason)=>{
  task.status='interrupted';task.reason=reason;task.finishedAt=now();
  for(const item of task.items){
   if(item.status==='inflight'){item.status='uncertain';item.reason=reason;item.observedAt=task.finishedAt;delete item.token}
   else if(item.status==='queued'){item.status='cancelled';item.reason=reason;item.observedAt=task.finishedAt}
  }
 };
 const ready=serial(async()=>{
  try{
   const ledger=await read();let changed=false;
   for(const task of ledger.tasks)if(task.status==='running'){interrupt(task,'WORKER_RESTARTED');changed=true}
   if(changed)await write(ledger);
  }catch(error){fatal=error;throw error}
 });
 return {
  ready,
  history:()=>serial(read),
  dismiss:({id,accountId})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.accountId!==accountId)fail('ACCOUNT_MISMATCH');
   if(task.status==='running')fail('TASK_ALREADY_ACTIVE');
   task.continuationDismissed=true;task.continuationDismissedAt=now();await write(ledger);return copy(task);
  }),
  start:({previewId,activeAccountId})=>serial(async()=>{
   if(typeof loadConfirmedPreview!=='function'||typeof loadAccount!=='function')fail('CLEANUP_ADAPTER_UNAVAILABLE');
   const ledger=await read();
   if(ledger.tasks.some(t=>t.status==='running'))fail('TASK_ALREADY_ACTIVE');
   const confirmed=await loadConfirmedPreview(previewId);
   if(!confirmed||confirmed.preview?.id!==previewId||confirmed.confirmed!==true)fail('CONFIRMATION_REQUIRED');
   const preview=confirmed.preview,account=await loadAccount(activeAccountId);
   if(!account)fail('ACCOUNT_UNAVAILABLE');
   const checked=checkPreview(account,preview,activeAccountId,now());
   if(!checked.ok)fail(checked.reason);
   if(!checked.ids.length||new Set(checked.ids).size!==checked.ids.length)fail('INVALID_SELECTION');
   if(ledger.tasks.some(t=>t.accountId===activeAccountId&&t.previewId===previewId))fail('PREVIEW_ALREADY_USED');
   if(ledger.tasks.some(t=>t.accountId===activeAccountId&&t.status!=='running'&&!t.resultsRecorded))fail('RESULTS_NOT_RECORDED');
   // A new preview cannot quietly retry an action whose outcome is still unknown.
   if(ledger.tasks.some(t=>t.accountId===activeAccountId&&t.items.some(i=>i.status==='uncertain'&&!i.recheck&&checked.ids.includes(i.personId))))fail('UNRESOLVED_ACTION');
   if(ledger.tasks.some(t=>t.accountId===activeAccountId&&t.items.some(i=>i.recheck&&checked.ids.includes(i.personId)&&preview.createdAt<=i.recheck.observedAt)))fail('PREVIEW_BEFORE_RECHECK');
   if(preview.sourceTaskId){
    const parent=ledger.tasks.find(t=>t.id===preview.sourceTaskId),remaining=new Set(remainingCleanupIds(parent,ledger.tasks));
    if(parent?.accountId!==activeAccountId||parent.preview?.instanceId!==preview.instanceId||(parent.preview?.action??'unfollow-selected')!==(preview.action??'unfollow-selected')||checked.ids.some(id=>!remaining.has(id)))fail('CONTINUATION_ALREADY_HANDLED');
   }
   const task={id:uuid(),accountId:activeAccountId,previewId,preview:copy(preview),status:'running',createdAt:now(),items:checked.ids.map(personId=>({personId,status:'queued'}))};
   ledger.tasks.push(task);await write(ledger);return copy(task);
  }),
  // Worker-only routing: reorder the same confirmed set before any claim exists.
  configureRoutes:({id,groups})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.status!=='running'||task.items.some(i=>i.status!=='queued')||task.locationPlan)fail('ROUTE_NOT_READY');
   if(!Array.isArray(groups)||!groups.length)fail('INVALID_ROUTE');
   const ids=groups.flatMap(g=>g.personIds??[]),known=new Set(task.items.map(i=>i.personId));
   if(ids.length!==known.size||new Set(ids).size!==ids.length||ids.some(id=>!known.has(id))||new Set(groups.map(g=>g.key)).size!==groups.length)fail('INVALID_ROUTE');
   const clean=groups.map(g=>{if(typeof g.key!=='string'||!g.key||g.key.length>512||!Array.isArray(g.personIds)||!g.personIds.length||!['profile','bookmark'].includes(g.kind))fail('INVALID_ROUTE');const bookmark=g.kind==='bookmark'?paginationHint(g.bookmark):null;if(g.kind==='bookmark'&&(!bookmark||bookmark.listKind!==(task.preview.action==='follow-back'?'followers':'following')))fail('INVALID_ROUTE');return {key:g.key,kind:g.kind,personIds:[...g.personIds],...(bookmark?{bookmark}:{})}});
   const byId=new Map(task.items.map(i=>[i.personId,i]));task.locationPlan=clean;task.items=ids.map(personId=>byId.get(personId));await write(ledger);return copy(task);
  }),
  useVerifiedFallback:({id,accountId,personId})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.status!=='running'||task.accountId!==accountId||task.preview?.action!=='follow-back'||task.verifiedFallback||task.items.some(i=>i.status==='inflight')||task.items.find(i=>i.status==='queued')?.personId!==personId)fail('INVALID_VERIFIED_FALLBACK');
   const account=await loadAccount(accountId);
   if(account?.instanceId!==task.preview.instanceId)fail('RESTORED_ACCOUNT');
   const pending=task.items.filter(i=>i.status==='queued');
   if(!pending.length)fail('INVALID_VERIFIED_FALLBACK');
   for(const item of pending){const p=account.people?.[item.personId];item.executionRoute=p?.blue===true&&(!p.verification||p.verification==='blue')?'verified':'profile';}
   task.items=[...task.items.filter(i=>i.status!=='queued'),...pending.filter(i=>i.executionRoute==='verified'),...pending.filter(i=>i.executionRoute==='profile')];
   task.verifiedFallback={at:now(),personId,source:'followers',destination:'verified_followers'};
   await write(ledger);return copy(task);
  }),
  deferToProfile:({id,accountId,personId,reason})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id),item=task.items.find(i=>i.status==='queued');
   if(task.status!=='running'||task.accountId!==accountId||!task.verifiedFallback||task.items.some(i=>i.status==='inflight')||item?.personId!==personId||item.executionRoute!=='verified')fail('INVALID_ROUTE_DEFERRAL');
   item.executionRoute='profile';item.locationFailure=reason;task.items=task.items.filter(i=>i!==item);task.items.push(item);
   task.verifiedFallback.failures=(task.verifiedFallback.failures??0)+1;
   if(task.verifiedFallback.failures>=3){interrupt(task,'EXECUTION_ERROR');task.errorCode='VERIFIED_ROUTE_UNAVAILABLE';}
   await write(ledger);return copy(task);
  }),
  failQueued:({id,accountId,personId,errorCode})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id),item=task.items.find(i=>i.status==='queued');
   if(task.status!=='running'||task.accountId!==accountId||task.items.some(i=>i.status==='inflight')||item?.personId!==personId)fail('TARGET_NOT_QUEUED');
   if(!['TARGET_NOT_RENDERED','PROFILE_VIEW_CONFLICT','PROFILE_EVIDENCE_UNCONFIRMED','TARGET_HANDLE_REQUIRED'].includes(errorCode))fail('INVALID_TARGET_FAILURE');
   item.status='cancelled';item.reason=errorCode;item.observedAt=now();finish(task);await write(ledger);return copy(task);
  }),
  locating:({id,accountId,personId,phase})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.status!=='running'||task.accountId!==accountId||task.items.some(i=>i.status==='inflight')||task.items.find(i=>i.status==='queued')?.personId!==personId)return false;
   if(!['locating-batch','locating-profile','profile-fallback','locating-verified'].includes(phase))fail('INVALID_LOCATION_PHASE');
   task.locationProgress={personId,phase};await write(ledger);return true;
  }),
  // Called by a future trusted executor after fresh per-person revalidation.
  // A persisted claim is mandatory before a click; it does not itself click anything.
  claim:({id,activeAccountId,evidence})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.status!=='running')fail('TASK_NOT_RUNNING');
   if(task.items.some(i=>i.status==='inflight'))fail('ACTION_ALREADY_INFLIGHT');
   const item=task.items.find(i=>i.status==='queued');if(!item)fail('NO_PENDING_ACTION');
   let authorization;
   try{authorization=await (loadExecutionConfirmation?loadExecutionConfirmation(copy(task)):loadConfirmedPreview(task.previewId))}catch(error){
    task.errorCode=error.message;interrupt(task,'CONFIRMATION_UNAVAILABLE');await write(ledger);return {task:copy(task),claim:null};
   }
   if(authorization?.confirmed!==true||JSON.stringify(authorization.preview)!==JSON.stringify(task.preview)){
    interrupt(task,'CONFIRMATION_REVOKED');await write(ledger);return {task:copy(task),claim:null};
   }
   const account=await loadAccount(task.accountId);
   const checked=account?checkExecutionPreview(account,task.preview,activeAccountId,task,now()):{ok:false,reason:'ACCOUNT_UNAVAILABLE'};
   if(!checked.ok){interrupt(task,checked.reason);await write(ledger);return {task:copy(task),claim:null}}
   const at=now();
   const issue=!evidence?'missing':evidence.accountId!==task.accountId?'account-mismatch':evidence.personId!==item.personId?'target-mismatch':!Number.isSafeInteger(evidence.observedAt)?'invalid-time':evidence.observedAt>at?'future':at-evidence.observedAt>5000?'stale':null;
   if(issue){
    // Keep the actual failure dimension, without copying profile/user payloads.
    task.evidenceDiagnostic={stage:'claim',issue,ageMs:Number.isSafeInteger(evidence?.observedAt)?at-evidence.observedAt:null,at};
    await write(ledger);
    const error=Error('INVALID_LIVE_EVIDENCE');error.evidenceIssue=issue;throw error;
   }
   const mutualApproved = task.preview.action === 'audit-unfollow' && task.preview.mutualIds.includes(item.personId);
   if(!matchesCleanupRelation(task.preview.action,evidence,mutualApproved)){
    if(!evidence.accountStatus&&typeof evidence.following==='boolean'&&typeof evidence.followedBy==='boolean')item.relationCheck={following:evidence.following,followedBy:evidence.followedBy,observedAt:evidence.observedAt};
    item.status='skipped';item.observedAt=at;item.reason=evidence.accountStatus==='restricted'?'ACCOUNT_RESTRICTED':evidence.accountStatus==='profile-not-found'?'PROFILE_NOT_FOUND':evidence.accountStatus==='account-suspended'?'ACCOUNT_SUSPENDED':'RELATION_NOT_CONFIRMED';finish(task);await write(ledger);return {task:copy(task),claim:null};
   }
   if(task.verifiedFallback)task.verifiedFallback.failures=0;
   item.status='inflight';item.token=uuid();item.claimedAt=at;item.evidenceObservedAt=evidence.observedAt;
   await write(ledger);return {task:copy(task),claim:{taskId:id,accountId:task.accountId,personId:item.personId,token:item.token,...(mutualApproved?{mutualApproved:true}:{}),...(task.preview.action?{action:task.preview.action}:{})}};
  }),
  // Revalidate an already persisted claim immediately before each destructive click.
  authorize:({id,token,accountId,personId,evidence})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id),item=task.items.find(i=>i.personId===personId);
   if(task.status!=='running'||task.accountId!==accountId||item?.status!=='inflight'||item.token!==token)return false;
   let reason=null;
   try{
    const confirmation=await (loadExecutionConfirmation?loadExecutionConfirmation(copy(task)):loadConfirmedPreview(task.previewId));
    if(confirmation?.confirmed!==true||JSON.stringify(confirmation.preview)!==JSON.stringify(task.preview))reason='CONFIRMATION_REVOKED';
    else {
     const account=await loadAccount(task.accountId);
     const checked=account?checkExecutionPreview(account,task.preview,accountId,task,now()):{ok:false,reason:'ACCOUNT_UNAVAILABLE'};
     if(!checked.ok)reason=checked.reason;
    }
   }catch(error){task.errorCode=error.message;reason='CONFIRMATION_UNAVAILABLE'}
   const at=now();
   if(evidence!==undefined){
    // Only the trusted executor supplies a NEW observation. Never re-date a claim.
    if(evidence?.accountId!==accountId||evidence?.personId!==personId||!Number.isSafeInteger(evidence?.observedAt)||evidence.observedAt<item.claimedAt||evidence.observedAt>at||at-evidence.observedAt>5000)reason??='INVALID_LIVE_EVIDENCE';
    else if(!matchesCleanupRelation(task.preview.action,evidence,task.preview.mutualIds?.includes(personId)))reason??='RELATION_NOT_CONFIRMED';
   }else{
    if(at<item.claimedAt||at-item.claimedAt>5000)reason??='CLAIM_EXPIRED';
    if(!Number.isSafeInteger(item.evidenceObservedAt)||at<item.evidenceObservedAt||at-item.evidenceObservedAt>5000)reason='EVIDENCE_EXPIRED';
   }
   if(reason){interrupt(task,reason);await write(ledger);return false}
   if(evidence!==undefined){item.evidenceObservedAt=evidence.observedAt;item.authorizedAt=at;await write(ledger)}
   return true;
  }),
  observing:({id,token,accountId,personId,phase='verifying-result'})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id),item=task.items.find(i=>i.personId===personId);
   if(task.status!=='running'||task.accountId!==accountId||item?.status!=='inflight'||item.token!==token)return false;
   if(!['verifying-result','rechecking-result'].includes(phase))fail('INVALID_RESULT_PHASE');
   item.phase=phase;await write(ledger);return true;
  }),
  settle:({id,token,accountId,personId,outcome,observedAt,errorCode})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   const item=task.items.find(i=>i.personId===personId);
   if(task.accountId!==accountId||item?.status!=='inflight'||item.token!==token)fail('STALE_ACTION_RESULT');
   if(!['succeeded','failed','uncertain'].includes(outcome))fail('INVALID_ACTION_RESULT');
   if(!Number.isSafeInteger(observedAt)||observedAt<item.claimedAt||observedAt>now())fail('INVALID_ACTION_RESULT');
   item.status=outcome;item.observedAt=observedAt;delete item.token;
   if(outcome==='uncertain'&&typeof errorCode==='string'&&/^[A-Z_]{1,80}$/.test(errorCode))task.errorCode=errorCode;
   // Failure can include limits/challenges. Do not continue or retry automatically.
   if(outcome!=='succeeded')interrupt(task,'ACTION_'+outcome.toUpperCase());else finish(task);
   await write(ledger);return copy(task);
  }),
  // Internal trusted read-only adapter result; never accepts absence as false.
  recheck:({id,personId,activeAccountId,evidence})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id),item=task.items.find(i=>i.personId===personId);
   if(task.status==='running'||item?.status!=='uncertain')fail('NOT_UNCERTAIN_RESULT');
   if(activeAccountId!==task.accountId||evidence?.accountId!==task.accountId||evidence?.personId!==personId)fail('ACCOUNT_MISMATCH');
   const account=await loadAccount(task.accountId);if(account?.instanceId!==task.preview.instanceId)fail('RESTORED_ACCOUNT');
   const at=now();
   if(typeof evidence.following!=='boolean'||!Number.isSafeInteger(evidence.observedAt)||evidence.observedAt<item.observedAt||evidence.observedAt<at-5000||evidence.observedAt>at)fail('INVALID_LIVE_EVIDENCE');
   const result={following:evidence.following,...(typeof evidence.followedBy==='boolean'?{followedBy:evidence.followedBy}:{}),observedAt:evidence.observedAt};
   if(item.recheck){if(JSON.stringify(item.recheck)!==JSON.stringify(result))fail('RECHECK_ALREADY_RECORDED');return copy(task)}
   item.recheck=result;task.resultsRecorded=false;await write(ledger);return copy(task);
  }),
  // Internal acknowledgment, called only after the account database commits.
  markResultsRecorded:({id})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.status==='running'||task.items.some(i=>['queued','inflight'].includes(i.status)))fail('TASK_NOT_TERMINAL');
   task.resultsRecorded=true;await write(ledger);return copy(task);
  }),
  abort:({id,reason='EXECUTION_ERROR',errorCode,interaction})=>serial(async()=>{
   if(!['EXECUTION_ERROR','EXECUTION_PAGE_UNAVAILABLE'].includes(reason))fail('INVALID_ABORT_REASON');
   const ledger=await read(),task=find(ledger,id);
   if(task.status!=='running')return copy(task);
   interrupt(task,reason);if(['LIST_SCROLL','RELATION_CONTROL'].includes(interaction))task.interaction={kind:interaction,at:now()};if(typeof errorCode==='string'&&/^[A-Z_]{1,80}$/.test(errorCode))task.errorCode=errorCode;await write(ledger);return copy(task);
  }),
  stop:({id})=>serial(async()=>{
   const ledger=await read(),task=find(ledger,id);
   if(task.status!=='running')fail('TASK_NOT_RUNNING');
   interrupt(task,'USER_STOPPED');task.status='stopped';await write(ledger);return copy(task);
  })
 };
}
