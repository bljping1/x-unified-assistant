// Worker-only consumer of a successfully committed, identity-verified scan batch.
// Never accepts UI payloads, imported history, absence or an incomplete list end.
export function createCleanupScanRechecker({tasks,recover,now=Date.now}){
 return async batch=>{
  const report={rechecked:0,errors:[]};
  if(!batch||typeof batch.accountId!=='string'||!Array.isArray(batch.rows))throw Error('INVALID_RECHECK_BATCH');
  const at=now(),rows=new Map(),conflicts=new Set();
  for(const row of batch.rows){
   const e=row?.relationEvidence;
   if(!['following-response-v1','component-fields-v1'].includes(e?.kind)||typeof e.following!=='boolean'||typeof e.followedBy!=='boolean'||e.observedAt!==row.observedAt||!Number.isSafeInteger(row.observedAt)||row.observedAt>at||at-row.observedAt>5000||row.outgoing!==(e.following?'yes':'no')||row.incoming!==(e.followedBy?'yes':'no'))continue;
   const prior=rows.get(row.id);
   if(prior&&(prior.following!==e.following||prior.observedAt!==e.observedAt))conflicts.add(row.id);
   rows.set(row.id,e);
  }
  const ledger=await tasks.history();let attempted=ledger.tasks.some(t=>t.accountId===batch.accountId&&t.status!=='running'&&!t.resultsRecorded&&t.items.some(i=>i.recheck));
  for(const task of ledger.tasks){
   if(task.accountId!==batch.accountId||task.status==='running')continue;
   for(const item of task.items){
    const e=rows.get(item.personId);
    if(item.status!=='uncertain'||item.recheck||!e||conflicts.has(item.personId)||e.observedAt<=item.observedAt)continue;
    attempted=true;
    try{await tasks.recheck({id:task.id,personId:item.personId,activeAccountId:batch.accountId,evidence:{accountId:batch.accountId,personId:item.personId,following:e.following,...(typeof e.followedBy==='boolean'?{followedBy:e.followedBy}:{}),observedAt:e.observedAt}});report.rechecked++}
    catch(error){report.errors.push(/^[A-Z_]{1,80}$/.test(error.message)?error.message:'RECHECK_FAILED')}
   }
  }
  // The durable ledger can survive a failed projection. Recovery never replays X.
  if(attempted)try{const recovered=await recover();if(recovered?.pending?.length)report.errors.push('RECHECK_RESULT_PENDING')}catch{report.errors.push('RECHECK_RESULT_PENDING')}
  return report;
 };
}
