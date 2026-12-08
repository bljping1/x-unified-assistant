export const RECHECK_TASK_KEY='blue-friends:cleanup-recheck-task:v1';
const errorCode=error=>/^[A-Z_]{1,80}$/.test(error?.message)?error.message:'RECHECK_FAILED';
// One worker-owned controller. Wire isRunning into the shared gate's recheckBusy
// callback and checkActive into both coordinator and reader. No automatic resume.
export function createCleanupRecheckController({storage,operationGate,verifyAccount,run,recover,now=Date.now,uuid=()=>crypto.randomUUID()}){
 if(!operationGate||[verifyAccount,run,recover].some(f=>typeof f!=='function'))throw Error('INVALID_RECHECK_CONTROLLER_CONFIGURATION');
 let state=null,recovering=true,live=false,cancelled=false,fatal=false,flight=Promise.resolve(),writes=Promise.resolve();
 const save=next=>{const action=writes.then(async()=>{await storage.set({[RECHECK_TASK_KEY]:structuredClone(next)});state=next});writes=action.catch(()=>{fatal=true});return action};
 const loaded=(async()=>{
  state=(await storage.get(RECHECK_TASK_KEY))[RECHECK_TASK_KEY]??null;
  if(state?.status==='running')await save({...state,status:'interrupted',reason:'WORKER_RESTARTED',finishedAt:now()});
 })();
 const ready=loaded.then(recover).catch(error=>{fatal=true;throw error}).finally(()=>{recovering=false});
 return {
  ready,isRunning:()=>recovering||live||fatal,
  checkActive:async({accountId})=>!fatal&&live&&!cancelled&&state?.status==='running'&&state.accountId===accountId,
  status:async()=>{await loaded;return structuredClone(state)},
  settled:()=>flight,
  async start({accountId,maxTargets,durationMs}){
   await ready;
   if(typeof accountId!=='string'||!/^[1-9]\d{0,24}$/.test(accountId)||!Number.isSafeInteger(maxTargets)||maxTargets<1||!Number.isSafeInteger(durationMs)||durationMs<1||durationMs>900000)throw Error('INVALID_RECHECK_SCOPE');
   return operationGate.start('recheck',async()=>{
    if(live||fatal)throw Error('RECHECK_TASK_ACTIVE');live=true;cancelled=false;
    try{
     const observer=await verifyAccount();if(observer?.accountId!==accountId)throw Error('ACCOUNT_MISMATCH');
     const startedAt=now();await save({id:uuid(),accountId,maxTargets,startedAt,deadline:startedAt+durationMs,status:'running'});
     const initial=structuredClone(state);
     flight=Promise.resolve().then(()=>run({accountId,maxTargets,deadline:initial.deadline})).then(async report=>{
      await save({...initial,status:cancelled||report.stopped?'stopped':'completed',finishedAt:now(),report});
     },async error=>{await save({...initial,status:cancelled?'stopped':'failed',finishedAt:now(),reason:errorCode(error)})}).finally(()=>{live=false});
     // Keep rejected persistence visible through settled() without an unhandled
     // promise; fatal remains latched so the gate cannot admit another task.
     void flight.catch(()=>{});return initial;
    }catch(error){live=false;throw error;}
   });
  },
  async stop({id}){
   await ready;if(state?.id!==id)throw Error('RECHECK_TASK_NOT_FOUND');
   if(live)cancelled=true;
   return {...structuredClone(state),stopRequested:cancelled&&live};
  }
 };
}
