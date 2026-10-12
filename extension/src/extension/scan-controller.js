import {planScanWindow} from '../core/scan-window.js';
// Orchestrates a user-started task. Account verification must come from a trusted
// adapter, never from a website message or a caller-supplied account ID alone.
export function createScanController({tasks,tabs,runner,verifyAccount,loadAccount,operationGate,authorize=async()=>{},now=Date.now,onError=()=>{}}){
 let commands=Promise.resolve(),execution=null;
 const serial=fn=>{const result=commands.then(fn);commands=result.catch(()=>{});return result};
 const admit=fn=>operationGate?operationGate.start('scan',fn):fn();
 const exclusive=fn=>operationGate?operationGate.exclusive(fn):fn();
 async function verify(scope){
  if(typeof verifyAccount!=='function')throw Error('ACCOUNT_VERIFICATION_UNAVAILABLE');
  const actual=await verifyAccount(scope);
  if(!actual||actual.accountId!==scope.accountId||actual.handle?.toLowerCase()!==scope.handle?.toLowerCase())throw Error('ACCOUNT_MISMATCH');
 }
 async function failRunning(id){
  const task=await tasks.status();
  if(task?.id===id&&task.status==='running')await tasks.pause({id,reason:'PAGE_ERROR'});
 }
 function launch(id){
  if(execution)throw Error('RUNNER_ALREADY_ACTIVE');
  execution=(async()=>{
   try{
    // A live worker advances slices automatically. A replacement worker only
    // observes the interrupted durable task; it never calls launch itself.
    while(true){
     const current=await tasks.status();
     if(current?.id!==id||current.status!=='running')return;
     const result=await runner.run({id,pauseAtLimit:false});
     if(result?.id!==id||result.status!=='running')return;
    }
   }catch(error){
    try{await failRunning(id)}catch(storageError){onError(storageError)}
    onError(error);
   }finally{
    try{
     const task=await tasks.status();
     if(task?.id===id&&['completed','stopped'].includes(task.status))await tabs.release({id});
    }catch(error){onError(error)}
    execution=null;
   }
  })();
 }
 return {
  status:()=>tasks.status(),
  isExecuting:()=>execution!==null,
  settled:async()=>{await execution},
  start:(scope,{canStart=()=>true}={})=>serial(()=>admit(async()=>{
   await tasks.ready;
   if(execution)throw Error('RUNNER_ALREADY_ACTIVE');
   await verify(scope);
   if(scope.listKind!==undefined&&!['following','followers'].includes(scope.listKind))throw Error('INVALID_SCAN_SCOPE');
   if(scope.listKind==='followers'&&scope.window)throw Error('INVALID_SCAN_SCOPE');
   if(scope.mode!==undefined&&!['partial','full'].includes(scope.mode))throw Error('INVALID_SCAN_SCOPE');
   if(scope.mode==='full'&&scope.window)throw Error('INVALID_SCAN_SCOPE');
   // Full mode has no user quantity target: only a verified list-end completes it.
   let prepared=scope.mode==='full'?{...scope,limit:Number.MAX_SAFE_INTEGER,readBudget:Number.MAX_SAFE_INTEGER}:scope;
   if(scope.window){
    if(!Number.isSafeInteger(scope.limit)||scope.limit<1)throw Error('INVALID_SCAN_SCOPE');
    if(typeof loadAccount!=='function')throw Error('HISTORY_UNAVAILABLE');
    const account=await loadAccount(scope.accountId);
    if(account?.accountId!==scope.accountId)throw Error('HISTORY_UNAVAILABLE');
    const plan=planScanWindow(account,scope.window,now());
    prepared={...scope,...plan,limit:plan.targetIds.length,readBudget:scope.limit};
   }
   if(!canStart())throw Error('AUTO_CHECK_CANCELLED');
   await authorize('scan');
   const task=await tasks.start(prepared);
   if(!canStart()){await tasks.stop({id:task.id});throw Error('AUTO_CHECK_CANCELLED')}
   try{await tabs.open({id:task.id});if(!canStart()){await tasks.stop({id:task.id});await tabs.release({id:task.id});throw Error('AUTO_CHECK_CANCELLED')}launch(task.id)}catch(error){await failRunning(task.id);throw error}
   return task;
  })),
  resume:({id})=>serial(()=>admit(async()=>{
   await tasks.ready;
   if(execution)throw Error('RUNNER_ALREADY_ACTIVE');
   const task=await tasks.status();
   if(task?.id!==id)throw Error('TASK_NOT_FOUND');
   await verify(task);
   await authorize('scan');
   const resumed=await tasks.resume({id,accountId:task.accountId});
   // Reuse only a still-owned task page. Never reopen a taken-over page or
   // silently restart at the top when the old cursor can no longer be found.
   try{await tabs.check({id});launch(id)}catch(error){await failRunning(id);throw error}
   return resumed;
  })),
  pause:({id})=>tasks.pause({id}),
  stop:({id})=>exclusive(async()=>{
   const stopped=await tasks.stop({id});
   try{await runner?.discard?.({id})}catch(error){onError(error)}
   // Paused tasks may have no live runner/finally block left to release their tab.
   try{await tabs.release({id})}catch(error){
    if(!['SCAN_TAB_NOT_BOUND','SCAN_TAB_TAKEN_OVER','SCAN_TAB_CLOSED','BROWSER_SESSION_CHANGED'].includes(error.message))onError(error);
   }
   return stopped;
  })
 };
}
