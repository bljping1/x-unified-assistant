// Worker-only coordinator. readTarget must own a task page and verify observer
// identity/document before and after readProfileRelation. No UI evidence input.
// Caller holds the shared operation admission for the entire run; checkActive
// must also reject account switches, cancellation, or loss of that admission.
export function createCleanupTargetRechecker({authorize=async()=>{},tasks,loadAccount,verifyAccount,readTarget,recover,checkActive,now=Date.now}){
 if([loadAccount,verifyAccount,readTarget,recover,checkActive].some(fn=>typeof fn!=='function'))throw Error('INVALID_RECHECK_CONFIGURATION');
 let busy=false;
 const id=value=>typeof value==='string'&&/^\d{1,25}$/.test(value);
 const handle=value=>typeof value==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(value);
 const code=error=>/^[A-Z_]{1,80}$/.test(error?.message)?error.message:'RECHECK_FAILED';
 return {isRunning:()=>busy,async run({accountId,maxTargets,deadline}){
  if(busy)throw Error('RECHECK_ALREADY_RUNNING');
  if(!id(accountId)||!Number.isSafeInteger(maxTargets)||maxTargets<1||!Number.isSafeInteger(deadline)||deadline<=now()||deadline-now()>900000)throw Error('INVALID_RECHECK_SCOPE');
  busy=true;const report={attempted:0,rechecked:0,unresolved:[],errors:[],stopped:false};
  async function guard(){
   if(now()>=deadline)throw Error('RECHECK_DEADLINE');
   if(await checkActive({accountId})!==true)throw Error('RECHECK_CANCELLED');
   const ledger=await tasks.history();
   if(!Array.isArray(ledger.tasks)||ledger.tasks.some(t=>!['running','completed','interrupted','stopped'].includes(t.status)))throw Error('INVALID_CLEANUP_STATE');
   if(ledger.tasks.some(t=>t.status==='running'))throw Error('CLEANUP_TASK_ACTIVE');
   const observer=await verifyAccount();
   if(observer?.accountId!==accountId||!handle(observer.handle))throw Error('ACCOUNT_MISMATCH');
   const account=await loadAccount(accountId);if(!account?.instanceId)throw Error('ACCOUNT_UNAVAILABLE');
   if(now()>=deadline)throw Error('RECHECK_DEADLINE');
   if(await checkActive({accountId})!==true)throw Error('RECHECK_CANCELLED');
   return {ledger,observer,account};
  }
  const pending=(task,account)=>task.accountId===accountId&&['completed','interrupted','stopped'].includes(task.status)&&task.preview?.instanceId===account.instanceId;
  try{
   const first=await guard(),targets=new Set();
   for(const task of first.ledger.tasks)if(pending(task,first.account))for(const item of task.items)if(item.status==='uncertain'&&!item.recheck&&id(item.personId))targets.add(item.personId);
   for(const personId of targets){
    if(report.attempted>=maxTargets)break;
    await authorize('recheck');
    const before=await guard();
    if(before.account.instanceId!==first.account.instanceId)throw Error('RESTORED_ACCOUNT');
    // A concurrent scan may have already supplied the receipt: do not reread it.
    if(!before.ledger.tasks.some(t=>pending(t,before.account)&&t.items.some(i=>i.personId===personId&&i.status==='uncertain'&&!i.recheck)))continue;
    const person=before.account.people?.[personId];
    if(!handle(person?.handle)){report.unresolved.push({personId,reason:'TARGET_HANDLE_UNAVAILABLE'});continue}
    report.attempted++;
    let evidence;
    try{evidence=await readTarget({accountId,observerHandle:before.observer.handle,personId,targetHandle:person.handle,deadline})}
    catch(error){
     const reason=code(error);report.unresolved.push({personId,reason});
     // Ownership or identity loss ends this run, not merely this target. Do not
     // create more background pages after the user takes over the current one.
     if(['PROFILE_PAGE_TAKEN_OVER','PROFILE_PAGE_NAVIGATED','PROFILE_PAGE_CLOSED','ACCOUNT_MISMATCH','RESULT_ACCOUNT_MISMATCH','ACCOUNT_IDENTITY_CONFLICT','ACCOUNT_IDENTITY_SOURCE_LIMIT','DOCUMENT_CHANGED','PERMISSION_REQUIRED','PAGE_OWNERSHIP_WRITE_FAILED'].includes(reason))throw error;
     await guard();continue;
    }
    const after=await guard();
    if(after.account.instanceId!==first.account.instanceId)throw Error('RESTORED_ACCOUNT');
    const at=now();
    if(evidence?.reason!=='explicit-profile-fields'||evidence.accountId!==accountId||evidence.personId!==personId||typeof evidence.following!=='boolean'||!Number.isSafeInteger(evidence.observedAt)||evidence.observedAt<0||evidence.observedAt>at||at-evidence.observedAt>5000){report.unresolved.push({personId,reason:'RECHECK_EVIDENCE_UNCONFIRMED'});continue}
    for(const task of after.ledger.tasks){
     if(!pending(task,after.account))continue;
     const item=task.items.find(i=>i.personId===personId&&i.status==='uncertain'&&!i.recheck);
     if(!item||evidence.observedAt<=item.observedAt)continue;
     if(now()>=deadline||await checkActive({accountId})!==true)throw Error('RECHECK_CANCELLED');
     try{await tasks.recheck({id:task.id,personId,activeAccountId:accountId,evidence:{accountId,personId,following:evidence.following,...(typeof evidence.followedBy==='boolean'?{followedBy:evidence.followedBy}:{}),observedAt:evidence.observedAt}});report.rechecked++}
     catch(error){report.errors.push(code(error));}
    }
   }
  }catch(error){report.stopped=true;report.errors.push(code(error))}
  finally{
   // This is local projection only. It remains safe after cancellation and never
   // repeats a network read or a relationship action when a prior write failed.
   try{const r=await recover();if(r?.pending?.length)report.errors.push('RECHECK_RESULT_PENDING')}catch{report.errors.push('RECHECK_RESULT_PENDING')}
   busy=false;
  }
  return report;
 }};
}
