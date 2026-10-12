export const AUTO_CHECK_KEY='blue-friends:auto-check:v1',AUTO_CHECK_ALARM='blue-friends:auto-check';
export function autoCheckSettings(value){
 if(value?.enabled===false)return {enabled:false};
 if(value?.enabled!==true||typeof value.accountId!=='string'||!/^\d{1,25}$/.test(value.accountId)||typeof value.handle!=='string'||!/^[A-Za-z0-9_]{1,15}$/.test(value.handle)||!Number.isSafeInteger(value.intervalMinutes)||value.intervalMinutes<60||value.intervalMinutes>10080||!Number.isSafeInteger(value.limit)||value.limit<1)throw Error('INVALID_AUTO_CHECK_SETTINGS');
 return {enabled:true,accountId:value.accountId,handle:value.handle,intervalMinutes:value.intervalMinutes,limit:value.limit};
}
/** Durable, opt-in scheduler. start must honor canStart at its final admission
 * point; the production scan controller performs its own fresh identity check.
 * No missed-run replay, automatic resume, full scan or cleanup capability. */
export function createAutoCheck({storage,alarms,start,now=Date.now}){
 let state={version:1,settings:{enabled:false},nextAt:null,last:null},generation=0,queue=Promise.resolve(),initialized=false,startupPending=false;
 const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p};
 const save=async value=>{await storage.set({[AUTO_CHECK_KEY]:value});state=value};
 const arm=async()=>{if(state.settings.enabled)await alarms.create(AUTO_CHECK_ALARM,{when:state.nextAt});else await alarms.clear(AUTO_CHECK_ALARM)};
 const initialize=async()=>{
  const stored=(await storage.get(AUTO_CHECK_KEY))[AUTO_CHECK_KEY];
  if(stored){try{const settings=autoCheckSettings(stored.settings);if(stored.version!==1||settings.enabled&&(!Number.isSafeInteger(stored.nextAt)||stored.nextAt<0))throw Error('INVALID_AUTO_CHECK_STATE');state={version:1,settings,nextAt:settings.enabled?stored.nextAt:null,last:stored.last??null}}
   catch{await save({version:1,settings:{enabled:false},nextAt:null,last:{status:'error',reason:'INVALID_AUTO_CHECK_STATE',at:now()}})}}
  if(startupPending&&state.settings.enabled&&state.nextAt<=now())await save({...state,nextAt:now()+state.settings.intervalMinutes*60000,last:{status:'missed',at:now()}});
  await arm();initialized=true;startupPending=false;
 };
 const ensure=async()=>{if(!initialized||startupPending)await initialize()};
 const ready=serial(ensure);
 return {ready,recoverBrowser(){startupPending=true;return serial(ensure)},status:async()=>{await ready.catch(()=>{});if(!initialized||startupPending)await serial(ensure);return structuredClone(state)},
  configure(value){const settings=autoCheckSettings(value);generation++;return serial(async()=>{await ensure();await save({version:1,settings,nextAt:settings.enabled?now()+settings.intervalMinutes*60000:null,last:state.last});try{await arm()}catch{await save({...state,settings:{enabled:false},nextAt:null,last:{status:'error',reason:'TIMER_UNAVAILABLE',at:now()}});await alarms.clear(AUTO_CHECK_ALARM).catch(()=>{});throw Error('TIMER_UNAVAILABLE')}return structuredClone(state)})},
  onAlarm(alarm){return serial(async()=>{
   await ensure();if(alarm?.name!==AUTO_CHECK_ALARM||!state.settings.enabled||now()<state.nextAt)return {status:'ignored'};
   const ticket=generation,settings=structuredClone(state.settings),at=now();
   // Claim the occurrence before any network/identity work: worker death cannot
   // replay the same occurrence. A claim is not a completed detection.
   await save({...state,nextAt:at+settings.intervalMinutes*60000,last:{status:'checking',at}});await arm();
   const canStart=()=>generation===ticket&&state.settings.enabled;
   if(!canStart())return {status:'cancelled'};
   let last;
   try{const task=await start({accountId:settings.accountId,handle:settings.handle,limit:settings.limit},{canStart});last={status:'started',at,taskId:task.id}}
   catch(error){const allowed=['ACCOUNT_MISMATCH','OPEN_X_REQUIRED','PERMISSION_REQUIRED','SCAN_TASK_ACTIVE','CLEANUP_TASK_ACTIVE','CLEANUP_RESULTS_PENDING','RECHECK_TASK_ACTIVE','AUTO_CHECK_CANCELLED'];last={status:'skipped',at,reason:allowed.includes(error.message)?error.message:'CHECK_UNAVAILABLE'}}
   await save({...state,last});return structuredClone(last);
  })}
 };
}
