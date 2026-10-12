import {resolveAccountIdentity,accountIdentityError} from './account-identity.js';
import {advanceFollowingPage} from './advance-following-page.js';
// Privileged worker adapter; no runtime message exposes these methods to websites.
export function createFollowingTransport({api,tabs,tasks}){
 const bindings=new Map(),pendingBindings=new Map();
 async function verify({id}){
  const task=await (tasks.controlStatus??tasks.status)();if(task?.id!==id||task.status!=='running')throw Error('TASK_NOT_RUNNING');
  const page=await tabs.check({id,allowInteractive:true});if(page.loading)throw Error('PAGE_NOT_READY');if(!page.setup)throw Error('RESPONSE_SETUP_MISSING');
  const prior=bindings.get(id),pinned=prior??pendingBindings.get(id);if(pinned&&(pinned.tabId!==page.tabId||pinned.setup.key!==page.setup.key))throw Error('PAGE_BINDING_CHANGED');
  const frames=await api.scripting.executeScript({target:{tabId:page.tabId,...(pinned?{documentIds:[pinned.documentId]}:{})},world:'ISOLATED',func:resolveAccountIdentity,args:[null,task.handle]});
  const frame=frames.find(f=>f.frameId===0),identity=frame?.result;
  if(typeof frame?.documentId!=='string'||pinned&&pinned.documentId!==frame.documentId)throw Error('DOCUMENT_CHANGED');
  const identityError=accountIdentityError(identity,task.accountId,task.handle);
  // Chrome's complete status does not imply X has mounted its account UI.
  // Wait only before binding, and pin the same document throughout hydration.
  if(!prior&&identityError==='ACCOUNT_IDENTITY_NOT_READY'){
   pendingBindings.set(id,{tabId:page.tabId,documentId:frame.documentId,setup:page.setup});
   throw Error('PAGE_NOT_READY');
  }
  if(identityError)throw Error(identityError);
  await tabs.check({id,allowInteractive:true});const b={tabId:page.tabId,documentId:frame.documentId,setup:page.setup,handle:task.handle};bindings.set(id,b);pendingBindings.delete(id);return {accountId:identity.accountId,documentId:b.documentId};
 }
 async function call(id,method,args){
  await verify({id});const b=bindings.get(id);
  const frames=await api.scripting.executeScript({target:{tabId:b.tabId,documentIds:[b.documentId]},world:'MAIN',func:(key,method,args)=>{
   const tap=globalThis[key];if(!tap)throw Error('RESPONSE_TAP_MISSING');return tap[method](args);
  },args:[b.setup.key,method,args??null]});
  const frame=frames.find(f=>f.frameId===0);if(frame?.documentId!==b.documentId)throw Error('DOCUMENT_CHANGED');await verify({id});return frame.result;
 }
 return {
  verify,
  async bind({id}){
   // The runner already bounds startup waiting. A temporarily unreadable tab
   // may wait here, but must not authorize collection or replay an action.
   try{const page=await tabs.check({id,allowInteractive:true});if(page.loading)return {loading:true};await verify({id});return {...bindings.get(id),loading:false};}
   catch(error){if(['PAGE_NOT_READY','SCAN_TAB_UNAVAILABLE'].includes(error.message))return {loading:true};throw error;}
  },
  retryRateLimit:({id,...args})=>call(id,'retryRateLimit',args),
  renew:({id,...args})=>call(id,'renew',args),
  status:({id})=>call(id,'status'),take:({id,token})=>call(id,'take',{token}),
  arm:({id,token,cursor})=>call(id,'arm',{token,cursor}),acknowledge:({id,token})=>call(id,'acknowledge',{token}),
  async advance({id}){
   let advanceState='not-invoked';
   try{
    await verify({id});const b=bindings.get(id);advanceState='unknown';
    const frames=await api.scripting.executeScript({target:{tabId:b.tabId,documentIds:[b.documentId]},world:'MAIN',func:advanceFollowingPage,args:[{handle:b.handle,url:b.setup.url}]});
    const frame=frames.find(f=>f.frameId===0);if(frame?.documentId!==b.documentId)throw Error('DOCUMENT_CHANGED');
    advanceState=frame.result?.invoked?'invoked':'not-invoked';await verify({id});return frame.result;
   }catch(error){error.advanceState=advanceState;throw error;}
  },
  async close({id}){
   pendingBindings.delete(id);const b=bindings.get(id);if(!b)return;
   const tab=await api.tabs.get(b.tabId).catch(()=>null);if(!tab||tab.url!==b.setup.url||tab.pendingUrl){bindings.delete(id);return;}
   // Closing a task-local observer is safe after terminal state; no X action or navigation.
   await api.scripting.executeScript({target:{tabId:b.tabId,documentIds:[b.documentId]},world:'MAIN',func:key=>{globalThis[key]?.close('task-ended');},args:[b.setup.key]});bindings.delete(id);
  }
 };
}
