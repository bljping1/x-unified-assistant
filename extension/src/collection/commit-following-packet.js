import {followersPageObservations} from './followers-observations.js';
import {followingPageObservations} from './following-observations.js';
// Internal worker transaction boundary. verify() derives identity/document from
// browser APIs; documentId comes from executeScript's frame, never page payload.
// The caller serializes this with page requests and supplies an already reserved session.
export async function commitFollowingPacket({id,documentId,packet,tasks,session,verify,acknowledgePacket,closePacket,checkpoint=null}){
 const phase=checkpoint??{};
 const userPaused=task=>checkpoint&&task?.id===id&&task.status==='paused'&&['USER_PAUSED','TAB_FOREGROUND','USER_INTERACTION'].includes(task.reason);
 const paused=task=>({task,canAdvance:false,paused:true,committed:phase.committed===true});
 async function scope(){
  const current=await tasks.status();if(current?.id!==id||current.status!=='running')throw Error('TASK_NOT_RUNNING');
  const actual=await verify();if(actual?.accountId!==current.accountId||actual.documentId!==documentId)throw Error('ACCOUNT_OR_DOCUMENT_CHANGED');
  return current;
 }
 async function close(reason){session.close(reason);await closePacket();}
 try{
  const task=await scope();
  if(!phase.committed){
   const lease=task.lease;if(!packet||!lease||packet.token!==lease.token)throw Error('STALE_BATCH');
   if(session.snapshot().state!=='buffered'){
    const received=session.receive({...packet,sourceDocumentId:documentId});if(!received.accepted)throw Error(received.reason);
   }
   const page=session.read({token:lease.token});
   const rows=(task.listKind==='followers'?followersPageObservations:followingPageObservations)(page,{accountId:task.accountId,budget:lease.budget});
   await scope();
   // Old lease tokens remain invalid if a pause races the durable commit.
   await tasks.commit({id,accountId:task.accountId,token:lease.token,rows,attempted:page.attempted,unavailable:page.unavailable??0,endOfList:page.endObserved===true,responseCheckpoint:{receiptToken:lease.receiptToken??lease.token,session:session.checkpointAfter({token:lease.token})}});
   phase.committed=true;phase.token=lease.token;
  }
  let current=await tasks.status();
  if(userPaused(current))return paused(current);
  if(current?.id!==id||current.status!=='running'){await close('task-ended');return {task:current,canAdvance:false};}
  // Never release the page's buffer on a failed or uncertain storage commit.
  await scope();
  if(!phase.pageAcknowledged){await acknowledgePacket({token:phase.token});phase.pageAcknowledged=true;}
  if(!phase.progress)phase.progress=session.acknowledge({token:phase.token});
  const progress=phase.progress;
  current=await tasks.status();
  if(userPaused(current))return paused(current);
  if(current?.id!==id||current.status!=='running'){await close('task-ended');return {task:current,canAdvance:false};}
  if(progress.state!=='ready'){
   await close(progress.reason);const paused=await tasks.pause({id,reason:'NO_PROGRESS'});
   return {task:paused,canAdvance:false,reason:progress.reason};
  }
  return {task:current,canAdvance:true};
 }catch(error){
  if(error.message==='RATE_LIMITED')throw error; // Keep receipt and reservation for an explicit same-page resume.
  const interrupted=await tasks.status().catch(()=>null);if(userPaused(interrupted))return paused(interrupted);
  try{await close('commit-interrupted');}finally{
   const task=await tasks.status().catch(()=>null);if(task?.id===id&&task.status==='running')await tasks.pause({id,reason:'PAGE_ERROR'});
  }
  throw error;
 }
}
