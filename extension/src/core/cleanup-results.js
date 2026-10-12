import {refreshListTransitions} from './list-transitions.js';
// Local execution receipts are history, never executable authorizations.
export function normalizeCleanupResult(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('INVALID_CLEANUP_RESULT');
 const {accountId,taskId,personId,status,observedAt}=value;
 if(value.action!==undefined&&value.action!=='follow-back')throw Error('INVALID_CLEANUP_ACTION');
 const source=value.source??'cleanup-local';if(!['cleanup-local','user-import'].includes(source))throw Error('INVALID_CLEANUP_RESULT');
 if(typeof accountId!=='string'||!/^\d{1,25}$/.test(accountId)||typeof personId!=='string'||!/^\d{1,25}$/.test(personId)||accountId===personId||typeof taskId!=='string'||!/^[\w-]{1,100}$/.test(taskId)||!['succeeded','failed','skipped','uncertain','cancelled'].includes(status)||!Number.isSafeInteger(observedAt)||observedAt<0)throw Error('INVALID_CLEANUP_RESULT');
 if(value.reason!==undefined&&(!['ACCOUNT_RESTRICTED','PROFILE_NOT_FOUND','ACCOUNT_SUSPENDED'].includes(value.reason)||status!=='skipped'))throw Error('INVALID_CLEANUP_REASON');
 let relationCheck;
 if(value.relationCheck!==undefined){
  const r=value.relationCheck;
  if(status!=='skipped'||value.reason||!r||typeof r.following!=='boolean'||typeof r.followedBy!=='boolean'||!Number.isSafeInteger(r.observedAt)||r.observedAt<0||r.observedAt>observedAt||observedAt-r.observedAt>5000||Object.keys(r).some(k=>!['following','followedBy','observedAt'].includes(k)))throw Error('INVALID_CLEANUP_RELATION_CHECK');
  relationCheck={following:r.following,followedBy:r.followedBy,observedAt:r.observedAt};
 }
 let recheck;
 if(value.recheck!==undefined){
  const r=value.recheck;
  if(status!=='uncertain'||!r||typeof r.following!=='boolean'||!Number.isSafeInteger(r.observedAt)||r.observedAt<observedAt||(r.followedBy!==undefined&&typeof r.followedBy!=='boolean')||Object.keys(r).some(k=>!['following','followedBy','observedAt'].includes(k)))throw Error('INVALID_CLEANUP_RECHECK');
  recheck={following:r.following,...(typeof r.followedBy==='boolean'?{followedBy:r.followedBy}:{}),observedAt:r.observedAt};
 }
 return {accountId,taskId,personId,status,observedAt,source,...(value.reason?{reason:value.reason}:{}),...(value.action?{action:value.action}:{}),...(recheck?{recheck}:{}),...(relationCheck?{relationCheck}:{})};
}
export function isConfirmedUnfollowed(person){return person.cleanupUnfollowedAt!=null&&person.cleanupUnfollowedAt===person.relationObservedAt&&person.relation==='unknown'}
export function mergeCleanupResult(current,value){
 const receipt=normalizeCleanupResult(value);
 if(receipt.accountId!==current.accountId)throw Error('ACCOUNT_MISMATCH');
 if(!current.people[receipt.personId])throw Error('UNKNOWN_PERSON');
 const existing=(current.cleanupResults??[]).find(r=>r.taskId===receipt.taskId&&r.personId===receipt.personId);
 if(existing){
  const {recheck:oldCheck,...oldBase}=existing,{recheck:newCheck,...newBase}=receipt;
  if(JSON.stringify(oldBase)!==JSON.stringify(newBase))throw Error('CLEANUP_RESULT_CONFLICT');
  if(oldCheck&&newCheck&&JSON.stringify(oldCheck)!==JSON.stringify(newCheck))throw Error('CLEANUP_RESULT_CONFLICT');
  if(oldCheck||!newCheck)return structuredClone(current);
 }
 const next=structuredClone(current);next.cleanupResults??=[];
 const index=next.cleanupResults.findIndex(r=>r.taskId===receipt.taskId&&r.personId===receipt.personId);
 if(index<0)next.cleanupResults.push(receipt);else next.cleanupResults[index]=receipt;
 next.revision++;
 const person=next.people[receipt.personId];
 if(['ACCOUNT_RESTRICTED','PROFILE_NOT_FOUND','ACCOUNT_SUSPENDED'].includes(receipt.reason)&&receipt.observedAt>(person.relationObservedAt??-1)){
  if(person.relation!=='unknown')person.lastKnownRelation={relation:person.relation,observedAt:person.relationObservedAt};
  person.accountStatus=receipt.reason==='ACCOUNT_RESTRICTED'?'restricted':receipt.reason==='PROFILE_NOT_FOUND'?'profile-not-found':'account-suspended';person.relation='unknown';person.relationObservedAt=receipt.observedAt;delete person.relationEvidence;delete person.cleanupUnfollowedAt;
 }
 if(receipt.relationCheck&&receipt.relationCheck.observedAt>(person.relationObservedAt??-1)){
  const r=receipt.relationCheck;
  person.relation=r.following?(r.followedBy?'mutual':'outgoing'):(r.followedBy?'incoming':'none');
  person.relationObservedAt=r.observedAt;person.everMutual ||= person.relation==='mutual';
  delete person.cleanupUnfollowedAt;delete person.lastKnownRelation;delete person.accountStatus;delete person.relationEvidence;
  next.lastObservationAt=Math.max(next.lastObservationAt??0,r.observedAt);next.latestComplete=false;
 }
 // Success proves our outgoing action only, not the other person's current state.
 if(receipt.status==='succeeded'&&receipt.observedAt>(person.relationObservedAt??-1)){
  person.relation='unknown';person.relationObservedAt=receipt.observedAt;if(receipt.action==='follow-back')delete person.cleanupUnfollowedAt;else person.cleanupUnfollowedAt=receipt.observedAt;
  next.lastObservationAt=Math.max(next.lastObservationAt??0,receipt.observedAt);next.latestComplete=false;
 }
 if(receipt.recheck&&receipt.recheck.observedAt>(person.relationObservedAt??-1)){
  person.relation='unknown';person.relationObservedAt=receipt.recheck.observedAt;
  if(receipt.action!=='follow-back'&&receipt.recheck.following===false)person.cleanupUnfollowedAt=receipt.recheck.observedAt;else delete person.cleanupUnfollowedAt;
  if(typeof receipt.recheck.followedBy==='boolean'){
   const r=receipt.recheck;person.relation=r.following?(r.followedBy?'mutual':'outgoing'):(r.followedBy?'incoming':'none');
   delete person.cleanupUnfollowedAt;delete person.lastKnownRelation;delete person.accountStatus;delete person.relationEvidence;
   if(r.following)person.relationEvidence={kind:'component-fields-v1',following:r.following,followedBy:r.followedBy,observedAt:r.observedAt};
   person.everMutual ||= person.relation==='mutual';
  }else delete person.relationEvidence;
  next.lastObservationAt=Math.max(next.lastObservationAt??0,receipt.recheck.observedAt);next.latestComplete=false;
 }
 refreshListTransitions(next,[receipt.personId]);
 // Old receipts remain history and never overwrite newer relationship evidence.
 return next;
}
