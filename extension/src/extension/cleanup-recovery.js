import {normalizeCleanupResult} from '../core/cleanup-results.js';

// Replays ONLY local receipts, never clicks, navigation or execution claims.
export async function reconcileCleanupResults({tasks,db}){
 await tasks.ready;
 const report={recorded:[],pending:[]};
 for(const task of (await tasks.history()).tasks){
  if(task.status==='running'||task.resultsRecorded)continue;
  try{
   if(!['completed','interrupted','stopped'].includes(task.status)||!task.preview?.instanceId||!task.items.length)throw Error('INVALID_TERMINAL_TASK');
   const receipts=task.items.map(item=>normalizeCleanupResult({accountId:task.accountId,taskId:task.id,personId:item.personId,status:item.status,observedAt:item.observedAt,...(['ACCOUNT_RESTRICTED','PROFILE_NOT_FOUND','ACCOUNT_SUSPENDED'].includes(item.reason)?{reason:item.reason}:{}),...(task.preview.action==='follow-back'?{action:task.preview.action}:{}),...(item.relationCheck?{relationCheck:item.relationCheck}:{}),...(item.recheck?{recheck:item.recheck}:{})}));
   await db.recordCleanupResults(receipts,{expectedInstanceId:task.preview.instanceId});
   await tasks.markResultsRecorded({id:task.id});
   report.recorded.push(task.id);
  }catch(error){report.pending.push({id:task.id,reason:error.message})}
 }
 return report;
}
