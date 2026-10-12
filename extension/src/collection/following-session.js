import {cursorEntry as normalizeCursorEntry} from '../core/following-locations.js';
// In-memory transport state for one verified document. The worker's durable task
// owns reservations and persistence; acknowledge only after durable commit succeeds.
// Restart deduplication needs identity and relationship only; profiles remain in
// the buffered page passed to durable evidence storage. Also strips legacy extras.
const validRelation=row=>(typeof row.following==='boolean'&&typeof row.followedBy==='boolean')||(row.following===null&&row.followedBy===null&&['restricted','unavailable'].includes(row.accountStatus));
const signature=({id,handle,following,followedBy,accountStatus})=>({id,handle,following,followedBy,...(accountStatus?{accountStatus}:{})});
export function createFollowingSession({accountId,documentId,expiresAt,now=Date.now,parse,checkpoint=null}){
 if(typeof accountId!=='string'||!/^\d{1,25}$/.test(accountId)||typeof documentId!=='string'||!documentId||typeof parse!=='function'||!Number.isSafeInteger(expiresAt)||expiresAt<=now()||expiresAt-now()>300000)throw Error('INVALID_SESSION');
 let state='ready',reason=null,lease=null,buffer=null,cursor=null,pages=0;
 const seen=new Map(),cursors=new Set(),tokens=new Set();
 if(checkpoint){
  const c=structuredClone(checkpoint);
  if(c.version!==1||c.accountId!==accountId||c.documentId!==documentId||c.expiresAt!==expiresAt||!['ready','halted'].includes(c.state)||!Number.isSafeInteger(c.pages)||c.pages<1||!Array.isArray(c.seen)||!Array.isArray(c.cursors)||!Array.isArray(c.tokens)||!(c.cursor===null||typeof c.cursor==='string'&&c.cursor.length>0&&c.cursor.length<=4096))throw Error('INVALID_SESSION_CHECKPOINT');
  for(const r of c.seen){if(typeof r.id!=='string'||!/^\d{1,25}$/.test(r.id)||seen.has(r.id)||typeof r.handle!=='string'||!/^[A-Za-z0-9_]{1,15}$/.test(r.handle)||!validRelation(r))throw Error('INVALID_SESSION_CHECKPOINT');seen.set(r.id,signature(r))}
  for(const v of c.cursors){if(typeof v!=='string'||!v||v.length>4096||cursors.has(v))throw Error('INVALID_SESSION_CHECKPOINT');cursors.add(v)}
  for(const t of c.tokens){if(typeof t!=='string'||!t||tokens.has(t))throw Error('INVALID_SESSION_CHECKPOINT');tokens.add(t)}
  if(c.state==='ready'&&(!c.cursor||!cursors.has(c.cursor)))throw Error('INVALID_SESSION_CHECKPOINT');
  state=c.state;reason=c.reason;cursor=c.cursor;pages=c.pages;
 }
 const close=why=>{state='closed';reason=why;lease=null;buffer=null;};
 const alive=()=>{if(state==='closed')throw Error('SESSION_CLOSED');if(now()>=expiresAt){close('expired');throw Error('SESSION_EXPIRED')}};
 const snapshot=()=>({state,reason,pages,uniqueCount:seen.size,hasCursor:cursor!==null});
 const projected=token=>{
  alive();if(state!=='buffered'||token!==lease?.token)throw Error('STALE_ACKNOWLEDGEMENT');
  const nextSeen=new Map(seen),nextCursors=new Set(cursors),fresh=buffer.rows.filter(r=>!seen.has(r.id));
  for(const row of fresh)nextSeen.set(row.id,signature(row));
  let nextState='ready',nextReason=null,nextCursor=cursor;
  if(buffer.limited){nextState='halted';nextReason='partial-page'}
  else if(buffer.endObserved===true){nextState='halted';nextReason='end-confirmed'}
  else if(!buffer.nextCursor){nextState='halted';nextReason='end-unconfirmed'}
  else if(buffer.nextCursor===cursor||cursors.has(buffer.nextCursor)){nextState='halted';nextReason='repeated-cursor'}
  else if(!fresh.length&&!buffer.unavailable){nextState='halted';nextReason='no-new-users'}
  else{nextCursor=buffer.nextCursor;nextCursors.add(nextCursor)}
  return structuredClone({version:1,accountId,documentId,expiresAt,state:nextState,reason:nextReason,cursor:nextCursor,...(buffer.nextCursorEntry?.content.value===nextCursor?{cursorEntry:normalizeCursorEntry(buffer.nextCursorEntry)}:{}),pages:pages+1,seen:[...nextSeen.values()],cursors:[...nextCursors],tokens:[...tokens]});
 };
 return {
  snapshot(){if(state!=='closed'&&now()>=expiresAt)close('expired');return snapshot();},
  reserve({token,budget}){
   alive();if(state!=='ready')throw Error('PAGE_ALREADY_ACTIVE');
   if(typeof token!=='string'||!token||!Number.isSafeInteger(budget)||budget<1||budget>50)throw Error('INVALID_RESERVATION');
   if(tokens.has(token))throw Error('REUSED_RESERVATION');tokens.add(token);
   lease={token,budget};state='awaiting';return {token,budget,cursor};
  },
  rebindReservation({previousToken,token,budget}){
   alive();if(!['awaiting','buffered'].includes(state)||lease?.token!==previousToken||lease.budget!==budget||typeof token!=='string'||!token||tokens.has(token))throw Error('INVALID_RESUME_RESERVATION');
   // Caller first verifies the durable retained receipt and same document/account.
   tokens.add(token);lease={token,budget};return {state,token,budget};
  },
  receive({token,sourceDocumentId,requestedUserId,requestCursor,status,text}){
   // Late responses after cancellation are harmless and never parsed.
   if(state==='closed')return {accepted:false,reason:'closed'};
   alive();if(state!=='awaiting'||token!==lease?.token)return {accepted:false,reason:'stale-response'};
   if(sourceDocumentId!==documentId||requestedUserId!==accountId){close('scope-changed');return {accepted:false,reason:'scope-changed'};}
   if(requestCursor!==cursor){close('cursor-mismatch');return {accepted:false,reason:'cursor-mismatch'};}
   const observedAt=now();let page;
   try{page=parse(text,{status,observerId:accountId,requestedUserId,observedAt,maxRows:lease.budget});}
   catch(error){if(error.message==='RATE_LIMITED')return {accepted:false,reason:'RATE_LIMITED'};close(error.message==='AUTH_REQUIRED'?error.message:'invalid-response');return {accepted:false,reason};}
   if(page?.observerId!==accountId||!Array.isArray(page.rows)||!Number.isSafeInteger(page.attempted)||page.attempted<page.rows.length||page.attempted>lease.budget||typeof page.limited!=='boolean'||(page.endObserved!==undefined&&typeof page.endObserved!=='boolean')||page.endObserved===true&&page.limited||!(page.nextCursor===null||typeof page.nextCursor==='string'&&page.nextCursor.length>0&&page.nextCursor.length<=4096)){
    close('invalid-page');return {accepted:false,reason};
   }
   // Detect changed or malformed rows before offering anything to durable storage.
   const pageIds=new Set();
   for(const row of page.rows){
    if(typeof row.id!=='string'||!/^\d{1,25}$/.test(row.id)||typeof row.handle!=='string'||!/^[A-Za-z0-9_]{1,15}$/.test(row.handle)||!validRelation(row)||row.observedAt!==observedAt||pageIds.has(row.id)){
     close('invalid-row');return {accepted:false,reason};
    }
    pageIds.add(row.id);const prior=seen.get(row.id);
    if(prior&&(prior.handle.toLowerCase()!==row.handle.toLowerCase()||prior.following!==row.following||prior.followedBy!==row.followedBy)){close('relation-changed');return {accepted:false,reason};}
   }
   alive();buffer=structuredClone(page);state='buffered';return {accepted:true,token,count:page.rows.length};
  },
  read({token}){
   alive();if(state!=='buffered'||token!==lease?.token)throw Error('BUFFER_NOT_AVAILABLE');
   return structuredClone(buffer);
  },
  checkpointAfter({token}){return projected(token);},
  acknowledge({token}){
   const next=projected(token);state=next.state;reason=next.reason;cursor=next.cursor;pages=next.pages;
   seen.clear();for(const row of next.seen)seen.set(row.id,row);cursors.clear();for(const value of next.cursors)cursors.add(value);
   lease=null;buffer=null;return snapshot();
  },
  close(reason='stopped'){close(reason);return snapshot();}
 };
}
