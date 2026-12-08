// Trusted worker orchestration. A prepared, document-owned confirmation is
// required before creating a task; only the adapter may perform page actions.
export function createCleanupController({tasks,previews,workflow,pages,verifyAccount,resolveRequestedAccount,loadAccount,planTask,onError=()=>{}}){
 let execution=null,starting=false;
 const find=async id=>(await tasks.history()).tasks.find(t=>t.id===id);
 const release=async id=>{try{await pages.release({id})}catch(error){onError(error)}};
 async function prepare(task,actual){
  if((await find(task.id))?.status!=='running')return false;
  const planned=planTask?await planTask(task):task;
  let profileTarget;
  if(loadAccount&&planned.items?.length>=1&&(!planned.locationPlan||planned.locationPlan[0]?.kind==='profile')){
   const personId=planned.items[0].personId,account=await loadAccount(actual.accountId),handle=account?.people?.[personId]?.handle;
   if(!/^[A-Za-z0-9_]{1,15}$/.test(handle||''))throw Error('TARGET_HANDLE_REQUIRED');
   profileTarget={personId,handle};
  }
  if((await find(task.id))?.status!=='running')return false;
  await pages.open({id:task.id,accountId:actual.accountId,handle:actual.handle,...(profileTarget?{profileTarget}:{})});
  return (await find(task.id))?.status==='running';
 }
 function launch(task,actual){
  const id=task.id;
  execution=Promise.resolve().then(async()=>{
   let prepared;
   try{prepared=await prepare(task,actual)}
   catch(error){
    if((await find(id))?.status==='running'){
     await tasks.abort({id,reason:'EXECUTION_PAGE_UNAVAILABLE',errorCode:error?.message||'EXECUTION_PAGE_UNAVAILABLE'});
     await workflow.recover();
    }
    return;
   }
   if(prepared)await workflow.run({id});
  }).catch(onError).finally(async()=>{await release(id);execution=null});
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
   starting=true;
   try{
    await tasks.ready;
    // Ownership check precedes any navigation or task admission.
    const confirmed=await (confirmOnAdmission?previews.loadOwnedPreview({id:previewId,owner}):previews.loadOwnedConfirmed({id:previewId,owner}));
    if(!confirmed)throw Error('CONFIRMATION_REQUIRED');
    const actual=await (resolveRequestedAccount?resolveRequestedAccount(confirmed.preview.accountId):verifyAccount());
    if(actual?.accountId!==confirmed.preview.accountId)throw Error('ACCOUNT_MISMATCH');
    const task=await workflow.start({previewId,activeAccountId:actual.accountId},confirmOnAdmission?{beforeAdmission:()=>previews.confirm({id:previewId,owner})}:{});
    // The persisted task is the acknowledgment. Preparing an X page may take
    // longer than the originating document or its Chrome message channel lives.
    launch(task,actual);return task;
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
