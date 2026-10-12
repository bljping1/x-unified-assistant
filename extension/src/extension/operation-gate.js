// One shared instance in the background worker. Reads durable state inside the
// serialized admission check; it neither resumes work nor edits another task.
export function createOperationGate({readScan,readCleanup,scanBusy=()=>false,cleanupBusy=()=>false,recheckBusy=()=>false,ready=()=>Promise.resolve(),authorize=async()=>{}}){
 let chain=Promise.resolve();
 const exclusive=fn=>{const result=chain.then(fn);chain=result.catch(()=>{});return result};
 return {
  exclusive,
  async start(kind,fn){
   // Recovery itself uses exclusive(); wait outside that queue to avoid deadlock.
   try{await ready()}catch{throw Error('TASK_RECOVERY_FAILED')}
   return exclusive(async()=>{
   if(!['scan','cleanup','recheck'].includes(kind))throw Error('INVALID_OPERATION_KIND');
   if(recheckBusy())throw Error('RECHECK_TASK_ACTIVE');
   if(kind!=='scan'){
    const task=await readScan();
    if(task&&!['running','paused','interrupted','completed','stopped'].includes(task.status))throw Error('INVALID_SCAN_STATE');
    if(scanBusy()||task&&['running','paused','interrupted'].includes(task.status))throw Error('SCAN_TASK_ACTIVE');
   }
   if(kind!=='cleanup'){
    const ledger=await readCleanup();
    if(ledger&&(!Array.isArray(ledger.tasks)||ledger.tasks.some(t=>!['running','completed','interrupted','stopped'].includes(t.status))))throw Error('INVALID_CLEANUP_STATE');
    if(cleanupBusy()||ledger?.tasks.some(t=>t.status==='running'))throw Error('CLEANUP_TASK_ACTIVE');
    if(kind==='scan'&&ledger?.tasks.some(t=>!t.resultsRecorded))throw Error('CLEANUP_RESULTS_PENDING');
   }
   await authorize(kind);
   return fn();
  })}
 };
}
