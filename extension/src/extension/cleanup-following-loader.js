import {parseFollowingResponse} from '../collection/following-response.js';
// Ephemeral loading index, never relationship evidence or an execution receipt.
// Lost worker memory cannot resume actions: cleanup task recovery interrupts them.
export function createCleanupFollowingLoader({transport,maxItems,now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms)),uuid=()=>crypto.randomUUID()}){
 if(!Number.isSafeInteger(maxItems)||maxItems<1)throw Error('INVALID_READ_LIMIT');
 const sessions=new Map();let busy=false;
 return {
  position:({taskId,personId})=>sessions.get(taskId)?.ids.get(personId)??null,
  forget:scope=>{sessions.delete(scope.taskId);transport.forget(scope)},
  async ensureLoaded(scope){
   const {check,deadline,personId}=scope;
   if(typeof check!=='function'||!Number.isSafeInteger(deadline)||deadline<=now()||!/^\d{1,25}$/.test(personId||''))throw Error('INVALID_LOAD_SCOPE');
   if(busy)throw Error('LOADER_ALREADY_ACTIVE');busy=true;let session;
   const guard=async()=>{if(now()>=deadline)throw Error('TARGET_LOAD_TIMEOUT');await check()};
   try{
    await guard();const page=await transport.bind(scope);
    session=sessions.get(scope.taskId);
    if(session&&(session.documentId!==page.documentId||session.key!==page.setup.key||session.accountId!==scope.accountId))throw Error('DOCUMENT_CHANGED');
    if(!session){session={documentId:page.documentId,key:page.setup.key,accountId:scope.accountId,token:page.setup.token,expiresAt:page.setup.expiresAt,cursor:null,ids:new Map(),cursors:new Set(),attempted:0,phase:'waiting',terminal:null};sessions.set(scope.taskId,session)}
    if(session.failed)throw Error('LOADER_INTERRUPTED');
    while(true){
     await guard();
     if(session.ids.has(personId))return true;
     if(session.terminal)throw Error(session.terminal);
     if(session.phase==='idle'){
      if(session.expiresAt-now()<=60000){
       const expiry=now()+300000;
       const renewed=await transport.renew(scope,{token:session.token,previousExpiresAt:session.expiresAt,nextExpiresAt:expiry});
       if(renewed?.expiresAt!==expiry)throw Error('RENEWAL_NOT_CONFIRMED');session.expiresAt=expiry;
      }
      session.token=uuid();await guard();await transport.arm(scope,{token:session.token,cursor:session.cursor});session.phase='advance';
     }
     if(session.phase==='advance'){
      await guard();const advanced=await transport.advance(scope);
      if(advanced?.invoked)session.phase='waiting';
      else if(advanced?.error!=='NO_CELL')throw Error(advanced?.error||'ADVANCE_FAILED');
      await wait(250);continue;
     }
     const state=await transport.status(scope);
     if(state?.state==='closed')throw Error('RESPONSE_CAPTURE_CLOSED');
     if(!['armed','receiving','buffered'].includes(state?.state))throw Error('INVALID_RESPONSE_STATE');
     if(state.state!=='buffered'){await wait(250);continue}
     await guard();const packet=await transport.take(scope,{token:session.token});
     if(packet?.token!==session.token||packet.requestedUserId!==scope.accountId||packet.requestCursor!==session.cursor)throw Error('RECEIPT_MISMATCH');
     const pageData=parseFollowingResponse(packet.text,{status:packet.status,observerId:scope.accountId,requestedUserId:packet.requestedUserId,observedAt:now(),maxRows:Math.min(200,maxItems-session.attempted)});
     await guard();
     // A lost acknowledge is terminal for this loader; it must never replay advance.
     await transport.acknowledge(scope,{token:session.token});await guard();
     let added=0;for(const row of pageData.rows)if(!session.ids.has(row.id)){session.ids.set(row.id,session.ids.size);added++}
     session.attempted+=pageData.attempted;session.phase='idle';
     if(pageData.endObserved)session.terminal='TARGET_NOT_IN_CURRENT_LIST';
     else if(pageData.limited||session.attempted>=maxItems)session.terminal='TARGET_LOAD_LIMIT';
     else if(!pageData.nextCursor)session.terminal='LIST_END_UNCONFIRMED';
     else if(pageData.nextCursor===session.cursor||session.cursors.has(pageData.nextCursor))session.terminal='REPEATED_CURSOR';
     else if(!added)session.terminal='NO_NEW_USERS';
     else{session.cursors.add(pageData.nextCursor);session.cursor=pageData.nextCursor}
    }
   }catch(error){if(session)session.failed=true;throw error}
   finally{busy=false}
  }
 };
}
