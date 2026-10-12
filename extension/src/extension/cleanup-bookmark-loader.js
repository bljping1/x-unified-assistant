import {parseFollowingResponse} from '../collection/following-response.js';
import {paginationHint,cursorEntry} from '../core/following-locations.js';
// Sparse execution-only pages. Never commits observations or complete-list claims.
export function createCleanupBookmarkLoader({transport,now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms)),uuid=()=>crypto.randomUUID()}){
 const sessions=new Map();let busy=false;
 async function receive(scope,s,entry,{initial=false}={}){
  const guard=async()=>{await scope.check();if(now()>=scope.deadline)throw Error('BOOKMARK_TIMEOUT')};
  await guard();
  if(!initial){
   const next=cursorEntry(entry);if(!next)throw Error('BOOKMARK_UNAVAILABLE');
   if(s.expiresAt-now()<60000){const expiry=now()+300000;const r=await transport.renew(scope,{token:s.token,previousExpiresAt:s.expiresAt,nextExpiresAt:expiry});if(r?.expiresAt!==expiry)throw Error('RENEWAL_NOT_CONFIRMED');s.expiresAt=expiry}
   s.token=uuid();s.cursor=next.content.value;await transport.arm(scope,{token:s.token,cursor:s.cursor});
   let invoked=false;for(let i=0;i<40;i++){await guard();const r=await transport.jump(scope,next);if(r?.invoked){invoked=true;break}if(r?.error!=='NO_CELL')throw Error(r?.error||'BOOKMARK_UNAVAILABLE');await wait(250)}
   if(!invoked)throw Error('BOOKMARK_UNAVAILABLE');
  }
  const until=Math.min(scope.deadline,now()+20000);
  while(now()<until){
   await guard();const status=await transport.status(scope);
   if(status?.state==='closed')throw Error('RESPONSE_CAPTURE_CLOSED');
   if(!['armed','receiving','buffered'].includes(status?.state))throw Error('INVALID_RESPONSE_STATE');
   if(status.state!=='buffered'){await wait(250);continue}
   const packet=await transport.take(scope,{token:s.token});
   if(packet?.token!==s.token||packet.requestedUserId!==scope.accountId||packet.requestCursor!==s.cursor)throw Error('RECEIPT_MISMATCH');
   const page=parseFollowingResponse(packet.text,{status:packet.status,observerId:scope.accountId,requestedUserId:scope.accountId,observedAt:now(),maxRows:200});
   await guard();await transport.acknowledge(scope,{token:s.token});await guard();
   s.epoch++;for(const row of page.rows)if(!s.ids.has(row.id))s.ids.set(row.id,s.ids.size);
   return {nextEntry:cursorEntry(page.nextCursorEntry),terminal:page.endObserved||page.limited||!page.nextCursorEntry};
  }
  throw Error('BOOKMARK_TIMEOUT');
 }
 return {
  position:scope=>sessions.get(scope.taskId)?.ids.get(scope.personId)??null,
  generation:scope=>sessions.get(scope.taskId)?.epoch??0,
  forget:scope=>{sessions.delete(scope.taskId);transport.forget(scope)},
  async ensureLoaded(scope){
   if(busy)throw Error('LOADER_ALREADY_ACTIVE');busy=true;
   try{
    const hint=paginationHint(scope.bookmark);if(!hint||typeof scope.groupKey!=='string'||typeof scope.check!=='function')throw Error('INVALID_BOOKMARK');
    await scope.check();const binding=await transport.bind(scope);if(hint.listKind!==(binding.setup.listKind??'following'))throw Error('INVALID_BOOKMARK');let s=sessions.get(scope.taskId);
    if(s&&(s.documentId!==binding.documentId||s.accountId!==scope.accountId||s.key!==binding.setup.key))throw Error('DOCUMENT_CHANGED');
    if(!s){s={documentId:binding.documentId,accountId:scope.accountId,key:binding.setup.key,expiresAt:binding.setup.expiresAt,token:binding.setup.token,cursor:null,ids:new Map(),groups:new Map(),epoch:0};sessions.set(scope.taskId,s);s.initial=await receive(scope,s,null,{initial:true})}
    if(s.ids.has(scope.personId))return true;
    let g=s.groups.get(scope.groupKey);
    if(!g){g={count:hint.requestEntry===null?1:0,nextEntry:hint.requestEntry??s.initial.nextEntry,terminal:hint.requestEntry===null&&s.initial.terminal,cursors:new Set()};s.groups.set(scope.groupKey,g)}
    // Original saved batch plus at most two forward neighbours, shared by the group.
    while(g.count<3&&!g.terminal&&g.nextEntry){
     const cursor=g.nextEntry.content.value;if(g.cursors.has(cursor))break;g.cursors.add(cursor);g.count++;
     const result=await receive(scope,s,g.nextEntry);g.nextEntry=result.nextEntry;g.terminal=result.terminal;
     if(s.ids.has(scope.personId))return true;
    }
    throw Error('BOOKMARK_TARGET_MISSING');
   }finally{busy=false}
  }
 };
}
