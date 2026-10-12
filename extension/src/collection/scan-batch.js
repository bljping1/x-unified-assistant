import {readComponentRelations} from './component-relations.js';
import {readFollowingRows} from './list-reader.js';
import {resolveAccountIdentity} from './account-identity.js';
// Internal adapter, not exposed to website/content-script messages.
export async function collectScanBatch({tasks,tabs,api,id,size=20,timeoutMs=10000,allowEmpty=false}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('INVALID_TIMEOUT');
 const task=await tasks.status();if(task?.id!==id||task.status!=='running')throw Error('TASK_NOT_RUNNING');
 const {tabId}=await tabs.check({id});
 try{
  let documentId=null;
  const verify=async()=>{
   await tabs.check({id});
   const results=await api.scripting.executeScript({target:{tabId,...(documentId?{documentIds:[documentId]}:{})},world:'ISOLATED',func:resolveAccountIdentity,args:[null,task.handle]});
   const frame=results.find(r=>r.frameId===0),identity=frame?.result;
   if(typeof frame?.documentId!=='string'||!frame.documentId||documentId&&frame.documentId!==documentId)throw Error('DOCUMENT_CHANGED');
   documentId=frame.documentId;
   if(identity?.status!=='resolved'||identity.accountId!==task.accountId||identity.handle?.toLowerCase()!==task.handle.toLowerCase())throw Error('ACCOUNT_MISMATCH');
   await tabs.check({id});
  };
  await verify();
  const batch=await tasks.claim({id,accountId:task.accountId,size});
  const results=await api.scripting.executeScript({target:{tabId,documentIds:[documentId]},world:'ISOLATED',func:readFollowingRows,args:[{handle:task.handle,afterId:task.cursor??null,budget:batch.lease.budget,allowAmbiguous:true,deadline:Date.now()+timeoutMs}]});
  await tabs.check({id});
  const frame=results.find(r=>r.frameId===0);
  if(frame?.documentId!==documentId)throw Error('DOCUMENT_CHANGED');
  const result=frame?.result;
  if(!result||!['batch-end','budget'].includes(result.reason))throw Error(result?.reason||'NO_READ_RESULT');
  if(!Number.isSafeInteger(result.attempted)||result.attempted<0||result.attempted>batch.lease.budget||!Array.isArray(result.rows)||result.rows.length>result.attempted)throw Error('INVALID_READ_RESULT');
  if(!result.attempted&&!allowEmpty)throw Error('LIST_NOT_READY');
  const active=await tasks.status();if(active?.id!==id||active.status!=='running')throw Error('STALE_BATCH');
  if(result.rows.length){
   const started=Date.now();
   const componentFrames=await api.scripting.executeScript({target:{tabId,documentIds:[documentId]},world:'MAIN',func:readComponentRelations,args:[{handle:task.handle,targets:result.rows.map(r=>({id:r.id,...(r.handle?{handle:r.handle}:{})})),deadline:started+timeoutMs}]});
   await tabs.check({id});
   const componentFrame=componentFrames.find(r=>r.frameId===0);
   if(componentFrame?.documentId!==documentId)throw Error('DOCUMENT_CHANGED');
   const component=componentFrame.result;
   if(component?.reason!=='read'||!Array.isArray(component.rows)||component.rows.length!==result.rows.length)throw Error('INVALID_COMPONENT_RESULT');
   result.rows=result.rows.map((row,i)=>{
    const evidence=component.rows[i];
    if(evidence?.id!==row.id)throw Error('INVALID_COMPONENT_RESULT');
    if(evidence.reason==='account-restricted')return {...row,incoming:'unknown',outgoing:'unknown',accountStatus:'restricted',unverifiedListKind:'following',observedAt:Date.now()};
    if(evidence.reason==='explicit-fields'){
     if(evidence.following!==true||typeof evidence.followedBy!=='boolean'||typeof evidence.handle!=='string'||!Number.isSafeInteger(evidence.observedAt)||evidence.observedAt<started||evidence.observedAt>Date.now()||row.handle&&evidence.handle.toLowerCase()!==row.handle.toLowerCase())throw Error('INVALID_COMPONENT_RESULT');
     if(row.incoming==='yes'&&!evidence.followedBy)throw Error('RELATION_CHANGED');
     return {...row,handle:evidence.handle,...(evidence.verification?{verification:evidence.verification}:{}),blue:typeof evidence.blue==='boolean'?evidence.blue:null,incoming:evidence.followedBy?'yes':'no',observedAt:evidence.observedAt,relationEvidence:{kind:'component-fields-v1',...(evidence.verification?{verification:evidence.verification}:{}),following:true,followedBy:evidence.followedBy,observedAt:evidence.observedAt,...(typeof evidence.blue==='boolean'?{blue:evidence.blue}:{})}};
    }
    if(!row.handle)throw Error('UNRESOLVED_ROW_IDENTITY');
    return {...row,incoming:'unknown'};
   });
  }
  await verify();
  const committed=await tasks.commit({id,accountId:task.accountId,token:batch.lease.token,rows:result.rows,attempted:result.attempted});
  return {...committed,batchReason:result.reason};
 }catch(error){
  const current=await tasks.status();if(current?.id===id&&current.status==='running')await tasks.pause({id,reason:['ACCOUNT_MISMATCH','account-mismatch'].includes(error.message)?'ACCOUNT_CHANGED':'PAGE_ERROR'});
  throw error;
 }
}
