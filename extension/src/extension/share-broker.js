import {navigateToComposer} from '../sharing/wait-composer.js';
import {attachXCard} from '../sharing/x-composer.js';
const JOURNAL='blue-friends:attachment-journal:v1';
const SESSION='blue-friends:attachment-session:v1';
const pending=new Set(['preparing','executing','needs_review']);
const error=reason=>({status:'failed',reason,published:false});
export function createShareBroker(api){
 let queue=Promise.resolve();
 async function run(request,sender){
  // Accept only our top-level share UI, never a content script, website or other extension.
  if(sender?.id!==api.runtime.id||sender.url?.split('#')[0]!==api.runtime.getURL('ui/index.html'))return error('UNTRUSTED_SENDER');
  if(request?.type!=='blue-friends:attach'||!/^[-\w]{1,100}$/.test(request.operationId??'')||!/^[-\w]{1,100}$/.test(request.accountId??'')||!/^\w{1,15}$/.test(request.handle??'')||typeof request.caption!=='string'||request.caption.length>2000||typeof request.base64!=='string'||request.base64.length>11200000||!request.base64.length||!/^[A-Za-z0-9+/]+={0,2}$/.test(request.base64))return error('INVALID_REQUEST');
  if(!await api.permissions.contains({origins:['https://x.com/*']}))return error('PERMISSION_REQUIRED');
  const bytes=Uint8Array.from(atob(request.base64),c=>c.charCodeAt(0));
  if(bytes.length>8*1024*1024||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return error('INVALID_PNG');
  const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value)),n=>n.toString(16).padStart(2,'0')).join('');
  const imageDigest=await hash(bytes);
  const fingerprint=await hash(new TextEncoder().encode(JSON.stringify([request.accountId,request.handle.toLowerCase(),request.caption,imageDigest])));
  let epoch=(await api.storage.session.get(SESSION))[SESSION];
  if(!epoch){epoch=crypto.randomUUID();await api.storage.session.set({[SESSION]:epoch})}
  const journal=(await api.storage.local.get(JOURNAL))[JOURNAL]??{};
  const previous=journal[request.operationId];
  // Browser restarts can recycle numeric tab IDs. Never inspect or focus an old-session tab ID.
  if(previous&&previous.epoch!==epoch)return error('BROWSER_SESSION_CHANGED');
  const closedAttempt=async record=>{
   if((!pending.has(record.status)&&record.status!=='attached')||!record.tabId)return false;
   const tab=await api.tabs.get(record.tabId).catch(e=>/^No tab with id:/.test(e.message)?null:{unconfirmed:true});
   if(tab)return false;
   record.status='failed';record.reason='PREVIOUS_TAB_CLOSED';
   await api.storage.local.set({[JOURNAL]:journal});return true;
  };
  if(previous){if(previous.fingerprint!==fingerprint)return error('OPERATION_CONFLICT');await closedAttempt(previous);if(previous.tabId)await api.tabs.update(previous.tabId,{active:true}).catch(()=>{});return {status:pending.has(previous.status)?'needs_review':previous.status==='attached'?'previous_attempt':previous.status,reason:previous.reason??'ALREADY_ATTEMPTED',tabId:previous.tabId,published:false}}
  // Preserve uncertain attempts across worker restarts and UI reloads, including a changed operation ID.
  for(const previous of Object.values(journal))if(previous.epoch===epoch&&previous.accountId===request.accountId&&pending.has(previous.status)&&!await closedAttempt(previous)){
   if(previous.tabId)await api.tabs.update(previous.tabId,{active:true}).catch(()=>{});
   return {status:'needs_review',reason:'PREVIOUS_ATTEMPT_UNRESOLVED',tabId:previous.tabId,published:false};
  }
  for(const previous of Object.values(journal))if(previous.epoch===epoch&&previous.accountId===request.accountId&&previous.status==='attached'){
   const tab=await api.tabs.get(previous.tabId).catch(e=>/^No tab with id:/.test(e.message)?null:{unconfirmed:true});
   if(tab?.unconfirmed)return {status:'needs_review',reason:'PREVIOUS_ATTEMPT_UNRESOLVED',tabId:previous.tabId,published:false};
   if(tab?.url==='https://x.com/compose/post'){
    await api.tabs.update(previous.tabId,{active:true}).catch(()=>{});
    return {status:'previous_attempt',reason:'EXISTING_SHARE_TAB',tabId:previous.tabId,published:false};
   }
  }
  if(Object.keys(journal).length>=100)return error('JOURNAL_LIMIT');
  const record={fingerprint,accountId:request.accountId,epoch,createdAt:Date.now(),status:'preparing'};
  journal[request.operationId]=record;
  const save=()=>api.storage.local.set({[JOURNAL]:journal});
  // Write before creating a tab or touching X. A failed journal write must block the external action.
  await save();
  let executionStarted=false;
  try{
   // Sharing is a user-started foreground flow. Background tabs can be unloaded.
   // Persist the tab binding before navigation, so an interrupted start is traceable.
   const tab=await api.tabs.create({url:'about:blank',active:true});record.tabId=tab.id;await save();
   await navigateToComposer(api,tab.id);
   record.status='executing';await save();
   executionStarted=true;
   const results=await api.scripting.executeScript({target:{tabId:tab.id},world:'ISOLATED',func:attachXCard,args:[{operationId:request.operationId,handle:request.handle,caption:request.caption,base64:request.base64,digest:imageDigest}]});
   const result=results.find(r=>r.frameId===0)?.result;
   if(!result||!['attached','failed','needs_review'].includes(result.status))throw Error('MISSING_RESULT');
   Object.assign(record,{status:result.status,reason:result.reason,caption:result.caption});await save();
   // Bringing the draft forward is convenience only; focus failure cannot change upload status.
   await api.tabs.update(tab.id,{active:true}).catch(()=>{});
   return {...result,tabId:tab.id};
  }catch(e){
   record.status=executionStarted?'needs_review':'failed';record.reason=e.message;
   try{await save()}catch{return {status:'needs_review',reason:'JOURNAL_WRITE_FAILED',tabId:record.tabId,published:false}}
   return {status:record.status,reason:record.reason,tabId:record.tabId,published:false};
  }
 }
 return (request,sender)=>{const task=queue.then(()=>run(request,sender)).catch(()=>error('LOCAL_STORAGE_OR_BRIDGE_FAILED'));queue=task.catch(()=>{});return task};
}
