import {readProfileRelation} from '../collection/profile-relation.js';
import {resolveAccountIdentity,accountIdentityError} from '../collection/account-identity.js';
import {readComponentRelations} from '../collection/component-relations.js';
// Read-only bridge for one selected target in a worker-owned cleanup document.
// No navigation, clicks, network requests, or runtime message entry point.
export function createCleanupEvidence({api,pages,tasks,now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 const documents=new Map();
 async function verifyOnce({taskId,accountId}){
  const page=await pages.check({id:taskId});
  if(page.loading)throw Error('PAGE_NOT_READY');
  if(page.expectedAccountId!==accountId)throw Error('ACCOUNT_MISMATCH');
  const prior=documents.get(taskId);
  if(prior&&(prior.tabId!==page.tabId||prior.url!==page.url||prior.handle!==page.handle))throw Error('PAGE_BINDING_CHANGED');
  const frames=await api.scripting.executeScript({target:{tabId:page.tabId,...(prior?{documentIds:[prior.documentId]}:{})},world:'ISOLATED',injectImmediately:true,func:resolveAccountIdentity,args:[null,page.handle]});
  const main=frames.filter(f=>f.frameId===0);
  if(main.length!==1||typeof main[0].documentId!=='string'||!main[0].documentId||prior&&main[0].documentId!==prior.documentId)throw Error('DOCUMENT_CHANGED');
  const identity=main[0].result;
  const after=await pages.check({id:taskId});
  if(after.loading||after.tabId!==page.tabId||after.url!==page.url||after.handle!==page.handle||after.expectedAccountId!==accountId)throw Error('PAGE_BINDING_CHANGED');
  const binding={...page,documentId:main[0].documentId};documents.set(taskId,binding);
  const reason=accountIdentityError(identity,accountId,page.handle);if(reason)throw Error(reason==='ACCOUNT_MISMATCH'?'EXECUTION_ACCOUNT_MISMATCH':reason);return binding;
 }
 async function verify(scope){
  for(let attempt=0;attempt<40;attempt++){
   try{return await verifyOnce(scope)}catch(error){
    if(error.message!=='ACCOUNT_IDENTITY_NOT_READY')throw error;
    if(attempt===39)throw Error('ACCOUNT_IDENTITY_TIMEOUT');
    await wait(250);
   }
  }
 }
 return {
  async checkPage(scope){
   // Loading is transient; identity changes and ownership loss are not retried.
   for(let attempt=0;attempt<80;attempt++){
    try{const page=await verify(scope);return {owned:true,background:page.active!==true,executionAllowed:true,kind:page.kind,accountId:scope.accountId,tabId:page.tabId,documentId:page.documentId,url:page.url,observerHandle:page.handle}}
    catch(error){if(error.message!=='PAGE_NOT_READY')throw error;if(attempt===79)throw Error('PAGE_LOAD_TIMEOUT');await wait(250)}
   }
  },
  async readRelation({taskId,accountId,personId}){
   if(typeof personId!=='string'||!/^\d{1,25}$/.test(personId)||personId===accountId)throw Error('INVALID_TARGET');
   const task=(await tasks.history()).tasks.find(t=>t.id===taskId);
   if(task?.status!=='running'||task.accountId!==accountId||!task.items.some(i=>i.personId===personId))throw Error('TARGET_NOT_IN_TASK');
   const page=await verify({taskId,accountId});
   if(page.kind==='profile'){
    if(page.personId!==personId)throw Error('TARGET_NOT_IN_TASK');
    for(let attempt=0;attempt<80;attempt++){
     if(attempt>0)await verify({taskId,accountId});
     const frames=await api.scripting.executeScript({target:{tabId:page.tabId,documentIds:[page.documentId]},world:'MAIN',injectImmediately:true,func:readProfileRelation,args:[{url:page.url,observerHandle:page.handle,personId,targetHandle:page.targetHandle,deadline:now()+1500}]});
     const main=frames.filter(f=>f.frameId===0);if(main.length!==1||main[0].documentId!==page.documentId)throw Error('DOCUMENT_CHANGED');
     await verify({taskId,accountId});const result=main[0].result;
     if(result?.reason==='explicit-profile-fields'){
      const at=now();if(result.personId!==personId||result.handle?.toLowerCase()!==page.targetHandle.toLowerCase()||typeof result.following!=='boolean'||!Number.isSafeInteger(result.observedAt)||result.observedAt>at||at-result.observedAt>5000)throw Error('PROFILE_EVIDENCE_UNCONFIRMED');
      return {accountId,personId,handle:result.handle,following:result.following,followedBy:typeof result.followedBy==='boolean'?result.followedBy:null,observedAt:result.observedAt};
     }
     if(['profile-not-found','account-suspended'].includes(result?.reason))return {accountId,personId,following:null,followedBy:null,accountStatus:result.reason,observedAt:now()};
     if(result?.reason==='account-restricted')return {accountId,personId,following:null,followedBy:null,accountStatus:'restricted',observedAt:now()};
     if(result?.reason==='view-conflict')throw Error('PROFILE_VIEW_CONFLICT');
     if(!['target-not-rendered','component-unavailable','explicit-fields-unavailable'].includes(result?.reason))throw Error('PROFILE_EVIDENCE_UNCONFIRMED');
     await wait(250);
    }
    throw Error('TARGET_NOT_RENDERED');
   }
   const frames=await api.scripting.executeScript({target:{tabId:page.tabId,documentIds:[page.documentId]},world:'MAIN',injectImmediately:true,func:readComponentRelations,args:[{handle:page.handle,targets:[{id:personId}],deadline:now()+1500,allowUnfollowed:true}]});
   const main=frames.filter(f=>f.frameId===0);
   if(main.length!==1||main[0].documentId!==page.documentId)throw Error('DOCUMENT_CHANGED');
   await verify({taskId,accountId});
   const result=main[0].result,row=result?.rows?.[0],at=now();
   if(result?.reason==='read'&&result.rows?.length===1&&row?.id===personId&&row.reason==='target-not-rendered')throw Error('TARGET_NOT_RENDERED');
   // Missing or detached cards remain unknown; no absence-based success.
   if(result?.reason!=='read'||result.rows?.length!==1||row?.id!==personId||row.reason!=='explicit-fields'||typeof row.following!=='boolean'||typeof row.followedBy!=='boolean'||!Number.isSafeInteger(row.observedAt)||row.observedAt>at||at-row.observedAt>5000)
    {if(page.kind==='verified-followers')throw Error('VERIFIED_RELATION_UNCONFIRMED');return {accountId,personId,following:null,followedBy:null,observedAt:at};}
   if(page.kind==='verified-followers'&&(row.blue!==true||row.verification&&row.verification!=='blue'))throw Error('VERIFIED_TARGET_NOT_BLUE');
   return {accountId,personId,following:row.following,followedBy:row.followedBy,observedAt:row.observedAt,...(typeof row.handle==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(row.handle)?{handle:row.handle}:{})};
  },
  forget:({taskId})=>documents.delete(taskId)
 };
}
