import {scanResumeBlockReason} from '../core/scan-resume.js';
import {scanFailureMessage} from '../core/scan-failure.js';
// One owner per service worker. Never activate, focus, or navigate user-owned tabs.
const KEY='blue-friends:scan-tab:v1';
const EPOCH='blue-friends:scan-tab-session:v1';
export function createScanTab(api,tasks,{pageSetup=null,notice=async()=>{}}={}){
 let queue=Promise.resolve();
 const serial=fn=>{const r=queue.then(fn);queue=r.catch(()=>{});return r};
 const binding=async()=>(await api.storage.local.get(KEY))[KEY];
 const epoch=async()=>{let e=(await api.storage.session.get(EPOCH))[EPOCH];if(!e){e=crypto.randomUUID();await api.storage.session.set({[EPOCH]:e})}return e};
 const pause=async(id,reason,interaction)=>{const t=await tasks.status();if(t?.id===id&&t.status==='running')await tasks.pause({id,reason,interaction})};
 const invalidate=async(b,reason)=>{
  // Revoke ownership before pausing: later cleanup must not close a user-controlled page.
  await tasks.invalidatePage({id:b.taskId,reason});
  if(b.setup)await pageSetup?.cleanup(b.setup);
  await api.storage.local.set({[KEY]:null});
 };
 async function inspect(id){
  const b=await binding();if(!b||b.taskId!==id)throw Error('SCAN_TAB_NOT_BOUND');
  if(b.epoch!==await epoch()){await invalidate(b,'TAB_TAKEN_OVER');throw Error('BROWSER_SESSION_CHANGED')}
  let tab;
  try{tab=await api.tabs.get(b.tabId)}catch{
   // A rejected lookup is not evidence that Chrome closed the page. Confirm
   // presence independently; never substitute a different tab or reopen it.
   try{const open=await api.tabs.query({});tab=open.find(t=>t.id===b.tabId)}catch{throw Error('SCAN_TAB_UNAVAILABLE')}
  }
  if(!tab){await invalidate(b,'TAB_CLOSED');throw Error('SCAN_TAB_CLOSED')}
  const unavailableInitialURL=tab.status==='loading'&&!tab.url&&!tab.pendingUrl&&!b.confirmed&&Number.isSafeInteger(b.createdAt)&&Date.now()-b.createdAt<20000;
  const initialNavigation=unavailableInitialURL||tab.status==='loading'&&tab.pendingUrl===b.url&&(!tab.url||tab.url==='about:blank');
  if((!initialNavigation&&tab.url!==b.url)||tab.pendingUrl&&tab.pendingUrl!==b.url){await invalidate(b,'TAB_TAKEN_OVER');throw Error('SCAN_TAB_TAKEN_OVER')}
  if(!initialNavigation&&!b.confirmed){b.confirmed=true;await api.storage.local.set({[KEY]:b});}
  return {b,tab};
 }
 return {
  open:({id})=>serial(async()=>{
   const task=await tasks.status();if(task?.id!==id||task.status!=='running')throw Error('TASK_NOT_RUNNING');
   if(!await api.permissions.contains({origins:['https://x.com/*']}))throw Error('PERMISSION_REQUIRED');
   // Never silently orphan/reuse an old page. Explicit cleanup or takeover must resolve it.
   if(await binding())throw Error('SCAN_TAB_ALREADY_BOUND');
   const session=await epoch();let setup=null,tab=null,url=`https://x.com/${task.handle}/${task.listKind==='followers'?'followers':'following'}`;
   try{
    // The setup reserves the first read and registers document_start BEFORE navigation.
    if(pageSetup){setup=await pageSetup.prepare(task);url=setup.url;}
    const current=await tasks.status();if(current?.id!==id||current.status!=='running')throw Error('TASK_NOT_RUNNING');
    tab=await api.tabs.create({url,active:false});
    await api.storage.local.set({[KEY]:{taskId:id,tabId:tab.id,url,epoch:session,createdAt:Date.now(),confirmed:false,...(setup?{setup}:{})}});
    return {tabId:tab.id};
   }catch(error){
    try{if(setup)await pageSetup.cleanup(setup);}finally{
     try{if(tab){const actual=await api.tabs.get(tab.id).catch(()=>null);const ours=actual?.url===url||actual?.status==='loading'&&actual?.pendingUrl===url&&(!actual.url||actual.url==='about:blank');if(actual&&!actual.active&&ours)await api.tabs.remove(tab.id);}}finally{await pause(id,'PAGE_ERROR');}
    }
    throw error;
   }
  }),
  check:({id,allowInteractive=false})=>serial(async()=>{
   const {tab,b}=await inspect(id);let loading=tab.status==='loading'||tab.status==='unloaded',interactive=false;
   // Only the response collector opts in. A pending navigation is never ready.
   if(allowInteractive&&b.setup&&loading&&tab.status==='loading'&&tab.url===b.url&&!tab.pendingUrl){
    const frames=await api.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',func:url=>location.href===url&&['interactive','complete'].includes(document.readyState),args:[b.url]}).catch(()=>[]);
    const frame=frames.find(f=>f.frameId===0);
    const latest=await inspect(id);
    if(latest.tab.id===tab.id&&latest.tab.url===b.url&&!latest.tab.pendingUrl&&typeof frame?.documentId==='string'&&frame.result===true){loading=false;interactive=true;}
   }
   const task=await (tasks.controlStatus??tasks.status)();if(task?.id!==id||task.status!=='running')throw Error('TASK_NOT_RUNNING');
   if(!loading){await notice(tab.id,b.url);if(b.setup)await pageSetup?.cleanup(b.setup);}
   return {tabId:tab.id,loading,...(interactive?{interactive:true}:{}),...(b.setup?{setup:structuredClone(b.setup)}:{})};
  }),
  release:({id})=>serial(async()=>{
   const held=await binding(),task=await tasks.status();
   if(held?.taskId===id&&['completed','stopped'].includes(task?.status)){
    const tab=held.epoch===await epoch()?await api.tabs.get(held.tabId).catch(()=>null):null;
    if(tab?.active){if(held.setup)await pageSetup?.cleanup(held.setup);await api.storage.local.set({[KEY]:null});return;}
   }
   const {b}=await inspect(id);if(b.setup)await pageSetup?.cleanup(b.setup);await api.storage.local.set({[KEY]:null});
   // Only close our non-active, same-session, unchanged page. Events may invalidate ownership.
   const tab=await api.tabs.get(b.tabId).catch(()=>null);
   if(tab&&!tab.active&&tab.url===b.url&&!tab.pendingUrl)await api.tabs.remove(b.tabId);
  }),
  onActivated:()=>Promise.resolve(),
  message:(request,sender)=>serial(async()=>{
   const b=await binding();
   if(sender.id!==api.runtime.id||sender.frameId!==0||!b||sender.tab?.id!==b.tabId||sender.url!==b.url)throw Error('UNTRUSTED_SCAN_PAGE');
   await inspect(b.taskId);
   if(request.action==='pause')await pause(b.taskId,request.interaction?'USER_INTERACTION':'USER_PAUSED',request.interaction);
   else if(request.action==='return'){
    const url=api.runtime.getURL('ui/index.html'),tabs=await api.tabs.query({url:url+'*'}),existing=tabs.find(t=>t.url?.split('#')[0]===url);
    if(existing)await api.tabs.update(existing.id,{active:true});else await api.tabs.create({url:url+'#relations',active:true});
   }else if(request.action==='resume'){
    const t=await tasks.status();
    if(!['paused','interrupted'].includes(t?.status)||scanResumeBlockReason(t)||['TAB_CLOSED','TAB_TAKEN_OVER','TARGETS_NOT_COVERED'].includes(t.reason))throw Error('TASK_NOT_RESUMABLE');
    return {resumeTaskId:t.id};
   }else if(request.action!=='status')throw Error('INVALID_SCAN_PAGE_ACTION');
   const t=await tasks.status();return {status:t?.id===b.taskId?t.status:'stopped',canResume:['paused','interrupted'].includes(t?.status)&&!scanResumeBlockReason(t)&&!['TAB_CLOSED','TAB_TAKEN_OVER','TARGETS_NOT_COVERED'].includes(t.reason)&&(!!t.pausedLease||t.attempted<(t.readBudget??t.limit)),detail:scanFailureMessage(t,'')};
  }),
  onRemoved:tabId=>serial(async()=>{const b=await binding();if(b?.tabId===tabId)await invalidate(b,'TAB_CLOSED')}),
  onUpdated:(tabId,change)=>serial(async()=>{const b=await binding();if(b?.tabId===tabId&&change.url&&change.url!==b.url)await invalidate(b,'TAB_TAKEN_OVER')})
 };
}
