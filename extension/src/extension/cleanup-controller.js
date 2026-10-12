// Trusted worker orchestration. A prepared, document-owned confirmation is
// required before creating a task; only the adapter may perform page actions.
export function createCleanupController({tasks,previews,workflow,pages,verifyAccount,resolveRequestedAccount,loadAccount,planTask,onError=()=>{}}){
 let execution=null,starting=false;
 const find=async id=>(await tasks.history()).tasks.find(t=>t.id===id);
 const release=async id=>{try{await pages.release({id})}catch(error){onError(error)}};
 function launch(id){
  execution=(async()=>{
   try{await workflow.run({id})}catch(error){onError(error)}
   finally{await release(id);execution=null;}
  })();
 }
 return {
  isExecuting:()=>starting||execution!==null,
  settled:async()=>{await execution},
  status:()=>tasks.history(),
  dismiss:args=>tasks.dismiss(args),
  async confirmAndStart({previewId,owner}){
   return this.start({previewId,owner},true);
  },
  async start({previewId,owner},confirmOnAdmission=false){
   if(starting||execution)throw Error('RUNNER_ALREADY_ACTIVE');
   starting=true;let task=null;
   try{
    await tasks.ready;
    // Ownership check precedes any navigation or task admission.
    const confirmed=await (confirmOnAdmission?previews.loadOwnedPreview({id:previewId,owner}):previews.loadOwnedConfirmed({id:previewId,owner}));
    if(!confirmed)throw Error('CONFIRMATION_REQUIRED');
    const actual=await (resolveRequestedAccount?resolveRequestedAccount(confirmed.preview.accountId):verifyAccount());
    if(actual?.accountId!==confirmed.preview.accountId)throw Error('ACCOUNT_MISMATCH');
    task=await workflow.start({previewId,activeAccountId:actual.accountId},confirmOnAdmission?{beforeAdmission:()=>previews.confirm({id:previewId,owner})}:{});
    if(planTask)task=await planTask(task);
    let profileTarget;
    if(loadAccount&&task.items?.length>=1&&(!task.locationPlan||task.locationPlan[0]?.kind==='profile')){
     const personId=task.items[0].personId,account=await loadAccount(actual.accountId),handle=account?.people?.[personId]?.handle;
     if(!/^[A-Za-z0-9_]{1,15}$/.test(handle||''))throw Error('TARGET_HANDLE_REQUIRED');
     profileTarget={personId,handle};
    }
    await pages.open({id:task.id,accountId:actual.accountId,handle:actual.handle,...(profileTarget?{profileTarget}:{})});
    const current=await find(task.id);
    // A stop during page preparation cannot revive the task.
    if(current?.status!=='running'){await release(task.id);return current;}
    launch(task.id);return task;
   }catch(error){
    if(task){
     try{await tasks.abort({id:task.id,reason:'EXECUTION_PAGE_UNAVAILABLE',errorCode:error.message});await workflow.recover()}catch(recoveryError){onError(recoveryError)}
     await release(task.id);
    }
    throw error;
   }finally{starting=false}
  },
  async stop({id}){
   const result=await workflow.stop({id});
   // Let the running adapter finish its guarded result handling before release.
   // If no execution exists (e.g. preparing), the start path also checks status.
   if(!execution)await release(id);
   return result.task;
  }
 };
}
