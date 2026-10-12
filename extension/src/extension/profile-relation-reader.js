import {resolveAccountIdentity,accountIdentityError} from '../collection/account-identity.js';
import {readProfileRelation} from '../collection/profile-relation.js';
const KEY='blue-friends:profile-recheck-page:v1',EPOCH='blue-friends:profile-recheck-epoch:v1';
// Owns one read-only page. No focus changes, relationship actions, request replay,
// or runtime message entry point. Caller supplies operation/cancellation guards.
export function createProfileRelationReader({api,checkActive,now=Date.now,uuid=()=>crypto.randomUUID(),wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(typeof checkActive!=='function')throw Error('INVALID_PROFILE_READER_CONFIGURATION');
 let busy=false,binding=null,events=Promise.resolve(),eventError=null;
 const epoch=async()=>{let value=(await api.storage.session.get(EPOCH))[EPOCH];if(!value){value=uuid();await api.storage.session.set({[EPOCH]:value})}return value};
 const revoke=(reason='PROFILE_PAGE_TAKEN_OVER')=>{if(!binding)return;binding.revoked=true;binding.reason=reason;const saved={...binding};events=events.then(()=>api.storage.local.set({[KEY]:saved})).catch(()=>{eventError='PAGE_OWNERSHIP_WRITE_FAILED'})};
 const activated=({tabId})=>{if(binding?.tabId!==tabId)return;binding.keepOpen=true;const saved={...binding};events=events.then(()=>api.storage.local.set({[KEY]:saved})).catch(()=>{eventError='PAGE_OWNERSHIP_WRITE_FAILED'})};
 const updated=(tabId,change)=>{if(binding?.tabId===tabId&&change.url&&change.url!==binding.url&&change.url!=='about:blank')revoke('PROFILE_PAGE_NAVIGATED')};
 const removed=tabId=>{if(binding?.tabId===tabId)revoke('PROFILE_PAGE_CLOSED')};
 api.tabs.onActivated.addListener(activated);api.tabs.onUpdated.addListener(updated);api.tabs.onRemoved.addListener(removed);
 async function cleanup(b){
  await events;if(eventError)throw Error(eventError);
  const tab=await api.tabs.get(b.tabId).catch(()=>null);
  if(!b.revoked&&!b.keepOpen&&b.epoch===await epoch()&&tab&&!tab.active&&!tab.pendingUrl&&tab.url===b.url)await api.tabs.remove(tab.id);
  await events;if(eventError)throw Error(eventError);
  await api.storage.local.set({[KEY]:null});
 }
 async function recover(){
  const prior=(await api.storage.local.get(KEY))[KEY];
  if(prior){binding=prior;try{await cleanup(prior)}finally{binding=null}}
 }
 return {
  async recover(){if(busy)throw Error('PROFILE_READER_BUSY');busy=true;try{await recover()}finally{busy=false}},
  async dispose(){if(busy)throw Error('PROFILE_READER_BUSY');await events;api.tabs.onActivated.removeListener(activated);api.tabs.onUpdated.removeListener(updated);api.tabs.onRemoved.removeListener(removed)},
  isRunning:()=>busy,
  async read({accountId,observerHandle,personId,targetHandle,deadline}){
   if(busy)throw Error('PROFILE_READER_BUSY');
   if(!/^[1-9]\d{0,24}$/.test(accountId||'')||!/^[1-9]\d{0,24}$/.test(personId||'')||accountId===personId||![observerHandle,targetHandle].every(h=>typeof h==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(h))||!Number.isSafeInteger(deadline)||deadline<=now())throw Error('INVALID_PROFILE_SCOPE');
   busy=true;let b,documentId,timeoutReason='PROFILE_PAGE_LOAD_TIMEOUT';const expiresAt=Math.min(deadline,now()+60000);
   const active=async()=>{if(now()>=expiresAt)throw Error(timeoutReason);if(await checkActive({accountId})!==true)throw Error('RECHECK_CANCELLED');};
   const inspect=async()=>{
    await events;if(eventError)throw Error(eventError);await active();
    const tab=await api.tabs.get(b.tabId).catch(()=>null);if(!tab)throw Error('PROFILE_PAGE_CLOSED');
    const initial=!documentId&&tab.status==='loading'&&tab.pendingUrl===b.url&&(!tab.url||tab.url==='about:blank');
    if(b.revoked)throw Error(b.reason||'PROFILE_PAGE_TAKEN_OVER');
    if(!initial&&tab.url!==b.url||tab.pendingUrl&&tab.pendingUrl!==b.url){revoke('PROFILE_PAGE_NAVIGATED');throw Error('PROFILE_PAGE_NAVIGATED')}
    return tab;
   };
   const identity=async()=>{
    const frames=await api.scripting.executeScript({target:{tabId:b.tabId,...(documentId?{documentIds:[documentId]}:{})},world:'ISOLATED',injectImmediately:true,func:resolveAccountIdentity,args:[null,observerHandle]});
    const main=frames.filter(f=>f.frameId===0);if(main.length!==1||typeof main[0].documentId!=='string'||documentId&&main[0].documentId!==documentId)throw Error('DOCUMENT_CHANGED');
    const value=main[0].result;
    documentId=main[0].documentId;
    const reason=accountIdentityError(value,accountId,observerHandle);
    if(reason==='ACCOUNT_IDENTITY_NOT_READY')return false;
    if(reason)throw Error(reason==='ACCOUNT_MISMATCH'?'RESULT_ACCOUNT_MISMATCH':reason);
    return true;
   };
   try{
    await recover();await active();
    if(!await api.permissions.contains({origins:['https://x.com/*']}))throw Error('PERMISSION_REQUIRED');
    const url=`https://x.com/${targetHandle}?bf_recheck=${encodeURIComponent(uuid())}`,session=await epoch();
    await active();const tab=await api.tabs.create({url,active:false});
    b=binding={tabId:tab.id,url,epoch:session,revoked:false};await api.storage.local.set({[KEY]:{...b}});
    for(let attempt=0;attempt<120;attempt++){
     const current=await inspect();
     // Wait for this navigation to commit, not for every image/post to load.
     // Identity and explicit relationship fields remain mandatory in this document.
     if(current.url!==b.url){timeoutReason='PROFILE_PAGE_LOAD_TIMEOUT';await wait(500);continue}
     timeoutReason='PROFILE_IDENTITY_TIMEOUT';
     if(!await identity()){await wait(500);continue}
     timeoutReason='PROFILE_FIELDS_TIMEOUT';
     await inspect();
     const frames=await api.scripting.executeScript({target:{tabId:b.tabId,documentIds:[documentId]},world:'MAIN',injectImmediately:true,func:readProfileRelation,args:[{url,observerHandle,personId,targetHandle,deadline:Math.min(expiresAt,now()+1500)}]});
     const main=frames.filter(f=>f.frameId===0);if(main.length!==1||main[0].documentId!==documentId)throw Error('DOCUMENT_CHANGED');
     await inspect();if(!await identity()){timeoutReason='PROFILE_IDENTITY_TIMEOUT';await wait(500);continue}await inspect();const result=main[0].result;
     if(result?.reason==='explicit-profile-fields')return {...result,accountId};
     if(result?.reason==='profile-not-found')throw Error('PROFILE_NOT_FOUND');
     if(result?.reason==='account-suspended')throw Error('ACCOUNT_SUSPENDED');
     if(result?.reason==='account-restricted')throw Error('ACCOUNT_RESTRICTED');
     if(!['target-not-rendered','component-unavailable','explicit-fields-unavailable'].includes(result?.reason))throw Error('PROFILE_EVIDENCE_UNCONFIRMED');
     timeoutReason=({'target-not-rendered':'PROFILE_TARGET_TIMEOUT','component-unavailable':'PROFILE_COMPONENT_TIMEOUT','explicit-fields-unavailable':'PROFILE_FIELDS_TIMEOUT'})[result?.reason]||'PROFILE_READ_TIMEOUT';
     await wait(500);
    }
    throw Error(timeoutReason);
   }finally{try{if(b)await cleanup(b)}finally{binding=null;busy=false}}
  }
 };
}
