import {createFollowingSession} from './following-session.js';
import {parseFollowingResponse} from './following-response.js';
import {commitFollowingPacket} from './commit-following-packet.js';
// Transport supplies verified, document-bound browser operations. No overlapping run.
export function createFollowingRunner({tasks,transport,authorize=async()=>{},now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms)),clock=()=>performance.now()}){
 let busy=false;const contexts=new Map();let timings=null;
 const add=(stage,start)=>{const ms=clock()-start;if(timings&&Number.isFinite(ms)&&ms>=0){const t=timings[stage]??={count:0,totalMs:0,maxMs:0};t.count++;t.totalMs+=ms;t.maxMs=Math.max(t.maxMs,ms)}};
 const timed=async(stage,fn)=>{const start=clock();try{return await fn()}finally{add(stage,start)}};
 const rawTransport=transport;
 transport=Object.fromEntries(['retryRateLimit','bind','verify','renew','arm','acknowledge','close','advance','status','take'].map(name=>[name,(...args)=>timed(name,()=>rawTransport[name](...args))]));
 const rawWait=wait;wait=ms=>timed('wait',()=>rawWait(ms));
 const parse=(...args)=>{const start=clock();try{return parseFollowingResponse(...args)}finally{add('parse',start)}};
 const commitTasks={status:(...args)=>tasks.status(...args),pause:(...args)=>tasks.pause(...args),commit:(...args)=>timed('commit',()=>tasks.commit(...args))};
 const resumable=t=>t?.status==='paused'&&['UPDATE_REQUIRED','FEATURE_EMERGENCY_DISABLED','FEATURE_NOT_OPEN','USER_PAUSED','TAB_FOREGROUND','USER_INTERACTION','RATE_LIMITED','RUN_SLICE_ENDED'].includes(t.reason);
 async function discard(id){const c=contexts.get(id);c?.session.close('discarded');contexts.delete(id);await transport.close({id});}
 async function renew(id,task,documentId){
  await transport.verify({id});
  const prepared=await tasks.beginRenewal({id,documentId,nextExpiresAt:task.pendingRenewal?.nextExpiresAt??now()+300000});
  const p=prepared.pendingRenewal;
  const result=await transport.renew({id,token:p.token,previousExpiresAt:p.previousExpiresAt,nextExpiresAt:p.nextExpiresAt});
  if(result?.expiresAt!==p.nextExpiresAt)throw Error('RENEWAL_NOT_CONFIRMED');
  await transport.verify({id});
  return tasks.completeRenewal({id,documentId,nextExpiresAt:p.nextExpiresAt});
 }
 async function settle(id,task){if(!resumable(task))await discard(id);return task;}
 return {
  discard:({id})=>discard(id),
  async run({id,maxBatches=20,pauseAtLimit=true}){
   if(busy)throw Error('RUNNER_ALREADY_ACTIVE');if(!Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>100)throw Error('INVALID_RUN_SLICE');busy=true;timings={};
   const current=async()=>{const task=await tasks.status();if(task?.id!==id)throw Error('TASK_NOT_FOUND');return task;};
   try{
    let task=await current();if(task.status!=='running')return await settle(id,task);
    let c=contexts.get(id);
    if(!c){
     let bound;for(let i=0;i<80;i++){task=await current();if(task.status!=='running')return await settle(id,task);bound=await transport.bind({id});if(!bound.loading)break;if(i===79)throw Error('PAGE_LOAD_TIMEOUT');await wait(250);}
     const {setup,documentId}=bound;task=await current();
     if(task.pendingRenewal)task=await renew(id,task,documentId);
     const saved=task.responseCheckpoint,expiresAt=saved?.session.expiresAt??setup.expiresAt;
     if(task.lease?.response){
      const reservation=task.lease.response;
      if(reservation.documentId!==documentId||reservation.expiresAt!==expiresAt||saved&&(saved.attempted+task.lease.budget!==task.attempted||reservation.cursor!==saved.session.cursor)||!saved&&((task.lease.receiptToken??task.lease.token)!==setup.token||reservation.cursor!==null))throw Error('RESPONSE_RESERVATION_MISMATCH');
      const session=createFollowingSession({accountId:task.accountId,documentId,expiresAt,now,parse,checkpoint:saved?.session??null});
      session.reserve({token:task.lease.token,budget:task.lease.budget});
      c={session,documentId,expiresAt,token:task.lease.token,receiptToken:task.lease.receiptToken,budget:task.lease.budget,cursor:reservation.cursor,stage:reservation.phase==='rate-limited'?'retry':reservation.phase==='invoking'?'awaiting':'arm',checkpoint:{}};
      // Validates an existing matching receipt, without issuing a request.
      await transport.arm({id,token:c.receiptToken,cursor:c.cursor});
     }else if(saved&&!task.lease){
      if(saved.attempted!==task.attempted||saved.session.documentId!==documentId)throw Error('RESPONSE_CHECKPOINT_MISMATCH');
      const session=createFollowingSession({accountId:task.accountId,documentId,expiresAt,now,parse,checkpoint:saved.session});
      await transport.acknowledge({id,token:saved.receiptToken});
      if(session.snapshot().state!=='ready'){await transport.close({id});return await tasks.pause({id,reason:'NO_PROGRESS'});}
      c={session,documentId,expiresAt,stage:'reserve',checkpoint:{}};
     }else{
      if(!task.lease||(task.lease.receiptToken??task.lease.token)!==setup.token||task.lease.budget!==setup.budget)throw Error('RESPONSE_SESSION_UNAVAILABLE');
      const session=createFollowingSession({accountId:task.accountId,documentId,expiresAt,now,parse});
      session.reserve({token:task.lease.token,budget:setup.budget});
      if(task.lease.retainOnPause)await tasks.prepareResponse({id,token:task.lease.token,documentId,expiresAt,phase:'invoking'});
      c={session,documentId,expiresAt,token:task.lease.token,receiptToken:setup.token,budget:setup.budget,stage:'awaiting',checkpoint:{}};
     }
     contexts.set(id,c);
    }
    for(let batch=0;batch<maxBatches;batch++){
     task=await current();if(task.status!=='running')return await settle(id,task);
     if(!c.checkpoint.committed&&task.lease&&task.lease.token!==c.token){
      await transport.verify({id});if(task.lease.receiptToken!==c.receiptToken||task.lease.budget!==c.budget)throw Error('RESUME_RECEIPT_MISMATCH');
      c.session.rebindReservation({previousToken:c.token,token:task.lease.token,budget:c.budget});c.token=task.lease.token;
     }
     if(c.stage==='retry'){
      const result=await transport.retryRateLimit({id,token:c.receiptToken,cursor:c.cursor??null});
      c.packet=null;c.checkpoint={};c.stage=result.state==='armed'?'advance':'awaiting';
     }
     if(c.stage==='reserve'){
      if((await transport.status({id})).paginationConflict)throw Error('PAGINATION_CONFLICT');
      await authorize('scan');
      if(task.pendingRenewal||c.expiresAt-now()<=60000){
       task=await renew(id,task,c.documentId);c.expiresAt=task.responseCheckpoint.session.expiresAt;
       c.session=createFollowingSession({accountId:task.accountId,documentId:c.documentId,expiresAt:c.expiresAt,now,parse,checkpoint:task.responseCheckpoint.session});
      }
      await transport.verify({id});const claimed=await tasks.claim({id,accountId:task.accountId,size:50,retainOnPause:true});
      const reservation=c.session.reserve({token:claimed.lease.token,budget:claimed.lease.budget});
      await tasks.prepareResponse({id,token:claimed.lease.token,documentId:c.documentId,expiresAt:c.expiresAt,cursor:reservation.cursor});
      Object.assign(c,{token:reservation.token,receiptToken:claimed.lease.receiptToken,budget:reservation.budget,cursor:reservation.cursor,stage:'arm'});
     }
     task=await current();if(task.status!=='running')return await settle(id,task);
     if(c.stage==='arm'){await transport.arm({id,token:c.receiptToken,cursor:c.cursor});c.stage='advance';}
     if(c.stage==='advance'){
      for(let i=0;i<80;i++){
       task=await current();if(task.status!=='running')return await settle(id,task);
       // If the post-invocation check fails, don't blindly invoke a second time.
       await tasks.prepareResponse({id,token:c.token,documentId:c.documentId,expiresAt:c.expiresAt,cursor:c.cursor,phase:'invoking'});
       c.stage='awaiting';let advance;
       try{advance=await transport.advance({id});}catch(error){if(error.advanceState==='not-invoked')c.stage='advance';throw error;}
       if(advance.invoked)break;c.stage='advance';
       if(advance.error!=='NO_CELL'||i===79)throw Error(advance.error||'PAGE_ADVANCE_FAILED');await wait(250);
      }
     }
     if(c.stage==='awaiting'){
      for(let i=0;i<120;i++){
       task=await current();if(task.status!=='running')return await settle(id,task);
       const status=await transport.status({id});if(status.state==='closed')throw Error(status.error||'RESPONSE_CAPTURE_CLOSED');
       if(status.state==='buffered'){
        const packet=await transport.take({id,token:c.receiptToken});if(packet.token!==c.receiptToken)throw Error('RESPONSE_RECEIPT_MISMATCH');
        c.packet=packet;c.stage='processing';break;
       }
       if(status.paginationConflict)throw Error('PAGINATION_CONFLICT');
       if(i===119)throw Error('RESPONSE_TIMEOUT');await wait(250);
      }
     }
     const result=await commitFollowingPacket({id,documentId:c.documentId,packet:{...c.packet,token:c.token},tasks:commitTasks,session:c.session,checkpoint:c.checkpoint,
      verify:()=>transport.verify({id}),acknowledgePacket:()=>transport.acknowledge({id,token:c.receiptToken}),closePacket:()=>transport.close({id})});
     if(!result.canAdvance){if(!result.paused)contexts.delete(id);return result.task;}
     c.stage='reserve';c.checkpoint={};c.packet=null;
    }
    task=await current();if(pauseAtLimit&&task.status==='running')return await tasks.pause({id,reason:'RUN_SLICE_ENDED'});return task;
   }catch(error){
    if(error.message==='RATE_LIMITED'){
     const latest=await tasks.status();
     if(latest?.id===id&&latest.status==='running'){
      await tasks.recordFailure?.({id,code:'RATE_LIMITED',stage:'processing'});
      const paused=await tasks.pause({id,reason:'RATE_LIMITED'});const c=contexts.get(id);if(c){c.stage='retry';c.packet=null;}return paused;
     }
    }
    if(['UPDATE_REQUIRED','FEATURE_EMERGENCY_DISABLED','FEATURE_NOT_OPEN'].includes(error.message)){
     const latest=await tasks.status();if(latest?.id===id&&latest.status==='running')return await tasks.pause({id,reason:error.message});return latest;
    }
    const task=await tasks.status().catch(()=>null);if(task?.id===id&&resumable(task))return task;
    // Record the original failure before cleanup can obscure it; diagnosis cannot block cleanup.
    try{await tasks.recordFailure?.({id,code:error.message,stage:contexts.get(id)?.stage??'binding'})}catch{}
    try{await discard(id);}finally{const latest=await tasks.status().catch(()=>null);if(latest?.id===id&&latest.status==='running')await tasks.pause({id,reason:['UPDATE_REQUIRED','FEATURE_EMERGENCY_DISABLED','FEATURE_NOT_OPEN'].includes(error.message)?error.message:'PAGE_ERROR'});}
    throw error;
   }finally{try{await tasks.recordTiming?.({id,stages:timings})}catch{}finally{timings=null;busy=false;}}
  }
 };
}
