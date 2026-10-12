// Owns one hidden cleanup page. This module never clicks a relationship control.
// Page identity/document and live target evidence must still be verified by the
// action adapter; expectedAccountId below is scope, not an observed identity.
const KEY='blue-friends:cleanup-page:v1',EPOCH='blue-friends:cleanup-page-session:v1';
export function createCleanupPage(api,tasks,{now=Date.now,uuid=()=>crypto.randomUUID(),setup=null,notice=async()=>{}}={}){
 let queue=Promise.resolve();
 const serial=fn=>{const result=queue.then(fn);queue=result.catch(()=>{});return result};
 const binding=async()=>(await api.storage.local.get(KEY))[KEY];
 const epoch=async()=>{let value=(await api.storage.session.get(EPOCH))[EPOCH];if(!value){value=uuid();await api.storage.session.set({[EPOCH]:value})}return value};
 const find=async id=>(await tasks.history()).tasks.find(t=>t.id===id);
 const revoke=async (b,errorCode)=>{
  // Remove authority first; cleanup must never close a page the user took over.
  await api.storage.local.set({[KEY]:null});
  try{if((await find(b.taskId))?.status==='running')await tasks.abort({id:b.taskId,reason:'EXECUTION_PAGE_UNAVAILABLE',errorCode})}
  finally{if(b.setup)await setup?.cleanup(b.setup)}
 };
 async function inspect(id){
  const b=await binding();if(!b||b.taskId!==id)throw Error('CLEANUP_PAGE_NOT_BOUND');
  if(b.epoch!==await epoch()){await revoke(b,'BROWSER_SESSION_CHANGED');throw Error('BROWSER_SESSION_CHANGED')}
  const tab=await api.tabs.get(b.tabId).catch(()=>null);
  if(!tab){await revoke(b,'CLEANUP_PAGE_CLOSED');throw Error('CLEANUP_PAGE_CLOSED')}
  const missing=tab.status==='loading'&&!tab.url&&!tab.pendingUrl&&!b.confirmed&&now()-b.createdAt<20000;
  const initial=missing||tab.status==='loading'&&tab.pendingUrl===b.url&&(!tab.url||tab.url==='about:blank');
  if((!initial&&tab.url!==b.url)||tab.pendingUrl&&tab.pendingUrl!==b.url){await revoke(b,'CLEANUP_PAGE_NAVIGATED');throw Error('CLEANUP_PAGE_TAKEN_OVER')}
  if(!initial&&!b.confirmed){b.confirmed=true;await api.storage.local.set({[KEY]:b})}
  return {b,tab};
 }
 return {
  recover:()=>serial(async()=>{
   const prior=await binding();if(!prior)return;
   // Task recovery precedes this call. Never revive a prior page or job.
   if((await find(prior.taskId))?.status==='running')throw Error('TASK_STILL_RUNNING');
   let checked;try{checked=await inspect(prior.taskId)}catch(error){
    // inspect revokes ownership on takeover, closure or a new browser session.
    if(await binding())throw error;return;
   }
   const {b}=checked;await api.storage.local.set({[KEY]:null});
   try{const tab=await api.tabs.get(b.tabId).catch(()=>null);if(tab&&!tab.active&&tab.url===b.url&&!tab.pendingUrl)await api.tabs.remove(tab.id)}
   finally{if(b.setup)await setup?.cleanup(b.setup)}
  }),
  open:args=>serial(async()=>{
   const {id,accountId,handle,profileTarget,verifiedFollowers=false}=args,task=await find(id);
   if(task?.status!=='running'||task.accountId!==accountId)throw Error('TASK_NOT_RUNNING');
   if(typeof handle!=='string'||!/^[A-Za-z0-9_]{1,15}$/.test(handle))throw Error('INVALID_ACCOUNT_HANDLE');
   if(!await api.permissions.contains({origins:['https://x.com/*']}))throw Error('PERMISSION_REQUIRED');
   if(await binding())throw Error('CLEANUP_PAGE_ALREADY_BOUND');
   if(profileTarget&&(!(!task.items.some(i=>i.status==='inflight')&&task.items.find(i=>i.status==='queued')?.personId===profileTarget.personId)||!/^\d{1,25}$/.test(profileTarget.personId)||!/^[A-Za-z0-9_]{1,15}$/.test(profileTarget.handle)))throw Error('INVALID_PROFILE_TARGET');
   if(verifiedFollowers&&(profileTarget||task.preview?.action!=='follow-back'||!task.verifiedFallback||task.items.some(i=>i.status==='inflight')))throw Error('INVALID_VERIFIED_FALLBACK');
   const listKind=verifiedFollowers?'verified_followers':task.preview?.action==='follow-back'?'followers':'following';
   const session=await epoch(),fallbackUrl=`https://x.com/${handle}/${listKind}?bf_cleanup=${encodeURIComponent(id)}&bf_page=${encodeURIComponent(uuid())}`;
   let tab,prepared,url=profileTarget?`https://x.com/${profileTarget.handle}?bf_cleanup=${encodeURIComponent(id)}`:fallbackUrl;
   try{
    if(setup&&!profileTarget&&!verifiedFollowers){prepared=await setup.prepare({id,accountId,handle,...(listKind==='followers'?{listKind}:{})});url=prepared.url;}
    if((await find(id))?.status!=='running')throw Error('TASK_NOT_RUNNING');
    tab=await api.tabs.create({url,active:false});
    await api.storage.local.set({[KEY]:{taskId:id,accountId,handle,tabId:tab.id,url,epoch:session,createdAt:now(),confirmed:false,...(verifiedFollowers?{kind:'verified-followers'}:{}),...(profileTarget?{kind:'profile',personId:profileTarget.personId,targetHandle:profileTarget.handle}:{}),...(prepared?{setup:prepared}:{})}});
    if((await find(id))?.status!=='running')throw Error('TASK_NOT_RUNNING');
    return {tabId:tab.id};
   }catch(error){
    if(tab){const actual=await api.tabs.get(tab.id).catch(()=>null);const ours=actual?.url===url||actual?.status==='loading'&&actual?.pendingUrl===url&&(!actual.url||actual.url==='about:blank');if(actual&&!actual.active&&ours)await api.tabs.remove(tab.id)}
    await api.storage.local.set({[KEY]:null});if(prepared)await setup.cleanup(prepared);throw error;
   }
  }),
  check:({id})=>serial(async()=>{
   const {b,tab}=await inspect(id),task=await find(id);
   if(task?.status!=='running'||task.accountId!==b.accountId)throw Error('TASK_NOT_RUNNING');
   if(tab.url===b.url&&tab.status!=='unloaded')try{await notice(tab.id,b.url,task.preview?.action==='follow-back'?'回关':'取关')}catch(error){if(tab.status!=='loading')throw error}
   return {tabId:tab.id,url:b.url,handle:b.handle,active:tab.active,...(b.kind==='profile'?{kind:b.kind,personId:b.personId,targetHandle:b.targetHandle}:b.kind==='verified-followers'?{kind:b.kind}:{}),expectedAccountId:b.accountId,loading:['loading','unloaded'].includes(tab.status),...(b.setup?{setup:b.setup}:{})};
  }),
  release:({id})=>serial(async()=>{
   if(!await binding())return;
   const {b}=await inspect(id);await api.storage.local.set({[KEY]:null});
   const tab=await api.tabs.get(b.tabId).catch(()=>null);
   try{if(tab&&!tab.active&&tab.url===b.url&&!tab.pendingUrl)await api.tabs.remove(tab.id)}finally{if(b.setup)await setup?.cleanup(b.setup)}
  }),
  authorizeSender:sender=>serial(async()=>{
   const b=await binding();if(sender?.id!==api.runtime.id||sender.frameId!==0||!b||sender.tab?.id!==b.tabId||sender.url!==b.url)throw Error('UNTRUSTED_CLEANUP_PAGE');
   await inspect(b.taskId);const task=await find(b.taskId);return {taskId:b.taskId,status:task?.status??'stopped'};
  }),
  onActivated:()=>Promise.resolve(),
  onRemoved:tabId=>serial(async()=>{const b=await binding();if(b?.tabId===tabId)await revoke(b,'CLEANUP_PAGE_CLOSED')}),
  onUpdated:(tabId,change)=>serial(async()=>{
   const b=await binding();if(b?.tabId!==tabId||!change.url)return;
   // Events can queue while open persists ownership. Re-read live tab metadata:
   // a stale loading event is not proof that the current owned page navigated.
   try{await inspect(b.taskId)}catch(error){if(await binding())throw error;}
  })
 };
}
