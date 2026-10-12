// Trusted adapter contract: checkPage verifies ownership and
// account; readRelation reads explicit per-target evidence; execute must await
// guard immediately before EACH click and recheck same-card ID in that document.
// No default live-X adapter exists. This module never selects DOM or navigates.
export function createCleanupRunner({tasks,adapter,authorize=async()=>{},now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 let busy=false;
 const current=async id=>(await tasks.history()).tasks.find(t=>t.id===id)??null;
 async function check(task){
  const page=await adapter.checkPage({taskId:task.id,accountId:task.accountId});
  if(page?.owned!==true||page.accountId!==task.accountId)throw Error('EXECUTION_PAGE_UNAVAILABLE');
 }
 return {async run({id,delayMs=1000}){
  if(busy)throw Error('RUNNER_ALREADY_ACTIVE');
  if(!Number.isSafeInteger(delayMs)||delayMs<1000)throw Error('INVALID_EXECUTION_DELAY');
  if(!adapter||['checkPage','readRelation','execute'].some(k=>typeof adapter[k]!=='function'))throw Error('CLEANUP_ADAPTER_UNAVAILABLE');
  busy=true;let consecutiveFailures=0,reschedules=0;
  try{
   await tasks.ready;
   while(true){
    const task=await current(id);if(!task)throw Error('TASK_NOT_FOUND');
    if(task.status!=='running')return task;
    if(task.items.some(i=>i.status==='inflight'))throw Error('UNRESOLVED_ACTION');
    const item=task.items.find(i=>i.status==='queued');if(!item)throw Error('NO_PENDING_ACTION');
    await authorize('cleanup');
    let evidence;
    try{
     if(adapter.prepareTarget)await adapter.prepareTarget({taskId:id,accountId:task.accountId,personId:item.personId});
     await check(task);
     evidence=await adapter.readRelation({taskId:id,accountId:task.accountId,personId:item.personId});
    }catch(error){
     if((await current(id))?.status!=='running')return await current(id);
     const isolated=['TARGET_NOT_RENDERED','PROFILE_VIEW_CONFLICT','PROFILE_EVIDENCE_UNCONFIRMED','TARGET_HANDLE_REQUIRED'];
     if(!isolated.includes(error.message)||typeof tasks.failQueued!=='function')throw error;
     await tasks.failQueued({id,accountId:task.accountId,personId:item.personId,errorCode:error.message});
     if(++consecutiveFailures>=3){if((await current(id))?.status==='running')await tasks.abort({id,reason:'EXECUTION_ERROR',errorCode:'CONSECUTIVE_TARGET_FAILURES'});return await current(id)}
     await wait(delayMs);continue;
    }
    if(evidence?.rescheduled===true){if(++reschedules>task.items.length+1)throw Error('ROUTE_RESCHEDULE_LIMIT');continue;}
    if(evidence?.accountStatus||typeof evidence?.following!=='boolean'||typeof evidence?.followedBy!=='boolean')consecutiveFailures++;else consecutiveFailures=0;
    await check(task);
    if((await current(id))?.status!=='running')return await current(id);
    await authorize('cleanup');
    let admitted;
    try{admitted=await tasks.claim({id,activeAccountId:task.accountId,evidence})}
    catch(error){
     // Only stale evidence BEFORE a claim can be refreshed, once. Never replay
     // a click, accept mismatched identity, or manufacture a new timestamp.
     if(error.message!=='INVALID_LIVE_EVIDENCE'||error.evidenceIssue!=='stale')throw error;
     await check(task);await authorize('cleanup');
     if((await current(id))?.status!=='running')return await current(id);
     evidence=await (adapter.readCurrentRelation??adapter.readRelation)({taskId:id,accountId:task.accountId,personId:item.personId});
     if((await current(id))?.status!=='running')return await current(id);
     admitted=await tasks.claim({id,activeAccountId:task.accountId,evidence});
    }
    const {claim}=admitted;
    if(claim){
     let guardPassed=false;
     const guard=async()=>{
      await check(task);
      // Read outside the ledger serialization: the reader checks task ownership.
      const fresh=await (adapter.readCurrentRelation??adapter.readRelation)({taskId:id,accountId:claim.accountId,personId:claim.personId});
      const allowed=await tasks.authorize({id,...claim,evidence:fresh});guardPassed=allowed;return allowed;
     };
     if(!await guard())return await current(id);
     guardPassed=false; // The adapter must invoke the guard again at its click boundary.
     let result,receivedAt;
     try{result=await adapter.execute({...claim,guard,onResultCheck:phase=>tasks.observing({id,...claim,phase})});receivedAt=now()}catch(error){
      const failed=await current(id);if(failed?.status==='running')await tasks.abort({id,reason:'EXECUTION_ERROR',errorCode:error.message});
      return await current(id);
     }
     // A stopped claim stays uncertain; late completion must not revive it.
     const after=await current(id);
     if(after?.status!=='running')return after;
     const at=receivedAt;
     const matched=result?.accountId===claim.accountId&&result?.personId===claim.personId&&result?.token===claim.token;
     const fresh=Number.isSafeInteger(result?.observedAt)&&result.observedAt>=evidence.observedAt&&result.observedAt<=at&&at-result.observedAt<=5000;
     const verified=guardPassed&&matched&&fresh&&result?.actionDispatched===true;
     const success=verified&&(claim.action==='follow-back'?result.following===true&&result.followedBy===true:result.following===false);
     const unchanged=verified&&result.unchanged===true&&(claim.action==='follow-back'?result.following===false:result.following===true);
     const outcome=success?'succeeded':unchanged?'failed':'uncertain';
     const errorCode=outcome==='uncertain'?(!result?'ACTION_RESULT_MISSING':!guardPassed?'ACTION_GUARD_UNCONFIRMED':!matched?'ACTION_RESULT_MISMATCH':!fresh?'ACTION_RESULT_STALE':result.actionDispatched!==true?'ACTION_DISPATCH_UNCONFIRMED':'POSTCONDITION_UNCONFIRMED'):undefined;
     await tasks.settle({id,...claim,outcome,observedAt:at,errorCode});
    }
    const after=await current(id);if(after?.status!=='running')return after;
    if(consecutiveFailures>=3){await tasks.abort({id,reason:'EXECUTION_ERROR',errorCode:'CONSECUTIVE_TARGET_FAILURES'});return await current(id)}
    // Conservative local pacing, not a claim about platform rate limits.
    await wait(delayMs);
   }
  }catch(error){
   // Do not retry either navigation or a click. Preserve an inflight uncertainty.
   const task=await current(id);
   if(task?.status==='running')await tasks.abort({id,reason:error.message==='EXECUTION_PAGE_UNAVAILABLE'?'EXECUTION_PAGE_UNAVAILABLE':'EXECUTION_ERROR',errorCode:error.message});
   throw error;
  }finally{busy=false}
 }};
}
