import {cursorEntry} from '../core/following-locations.js';
// Adapter for the observed Following response, including bounded profile fields.
// The caller must independently verify tab/document/current account before accepting it.
export function parseFollowingResponse(text,{status,observerId,requestedUserId,observedAt,maxRows=200}={}){
 const id=value=>typeof value==='string'&&/^\d{1,25}$/.test(value);
 if(!id(observerId)||requestedUserId!==observerId||!Number.isSafeInteger(observedAt)||observedAt<1||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>200)throw Error('INVALID_RESPONSE_SCOPE');
 if(status===429)throw Error('RATE_LIMITED');
 if(status===401||status===403)throw Error('AUTH_REQUIRED');
 if(status!==200)throw Error('RESPONSE_FAILED');
 if(typeof text!=='string'||text.length>2000000)throw Error('RESPONSE_TOO_LARGE');
 let body;try{body=JSON.parse(text)}catch{throw Error('INVALID_RESPONSE_JSON')}
 if(body?.errors!==undefined&&(!Array.isArray(body.errors)||body.errors.length))throw Error('RESPONSE_ERRORS');
 const instructions=body?.data?.user?.result?.timeline?.timeline?.instructions;
 if(!Array.isArray(instructions)||instructions.length>20)throw Error('UNSUPPORTED_TIMELINE');
 const additions=instructions.filter(i=>i?.type==='TimelineAddEntries');
 if(additions.length!==1||!Array.isArray(additions[0].entries)||additions[0].entries.length>202)throw Error('UNSUPPORTED_ENTRIES');
 // Unknown control entries must not silently alter the meaning of the list.
 if(instructions.some(i=>!i||typeof i.type!=='string'||i.type!=='TimelineAddEntries'&&('entries' in i||'entry' in i||'items' in i)))throw Error('UNSUPPORTED_INSTRUCTION');
 const terminations=instructions.filter(i=>i.type==='TimelineTerminateTimeline');
 if(terminations.some(i=>!['Top','Bottom'].includes(i.direction))||terminations.filter(i=>i.direction==='Bottom').length>1)throw Error('INVALID_TERMINATION');
 const bottomEnded=terminations.some(i=>i.direction==='Bottom')&&instructions.every(i=>['TimelineAddEntries','TimelineTerminateTimeline'].includes(i.type));
 const rows=[],seen=new Map();let bottom=null,nextCursorEntry=null,unavailable=0,userItems=0;
 for(const entry of additions[0].entries){
  const content=entry?.content;
  if(content?.entryType==='TimelineTimelineCursor'){
   if(!['Top','Bottom'].includes(content.cursorType)||typeof content.value!=='string'||!content.value||content.value.length>4096)throw Error('INVALID_CURSOR');
   if(content.cursorType==='Bottom'){if(bottom!==null)throw Error('AMBIGUOUS_CURSOR');bottom=content.value;nextCursorEntry=cursorEntry({type:'timelineCursor',entryId:entry.entryId,sortIndex:entry.sortIndex,content});}continue;
  }
  if(content?.entryType!=='TimelineTimelineItem'||content.itemContent?.itemType!=='TimelineUser')throw Error('UNSUPPORTED_ENTRY');
  userItems++;
  // Enforce the caller's remaining budget before reading each user's fields.
  if(userItems>maxRows)continue;
  const u=content.itemContent.user_results?.result;
  if(u?.__typename==='UserUnavailable'){unavailable++;continue;}
  if(u?.__typename!=='User'||!id(u.rest_id))throw Error('INVALID_USER');
  const handle=u.core?.screen_name??u.legacy?.screen_name;
  if(typeof handle!=='string'||! /^[A-Za-z0-9_]{1,15}$/.test(handle)||u.core?.screen_name&&u.legacy?.screen_name&&u.core.screen_name.toLowerCase()!==u.legacy.screen_name.toLowerCase())throw Error('INVALID_USER_HANDLE');
  const relation=u.relationship_perspectives;
  const restricted=u.legacy?.suspended===true||u.suspended===true||['fake_account','temporarily_restricted'].includes(u.legacy?.profile_interstitial_type??u.profile_interstitial_type);
  if([relation?.following,relation?.followed_by].some(v=>v!=null&&typeof v!=='boolean'))throw Error('MISSING_RELATION_FIELDS');
  const missing=typeof relation?.following!=='boolean'||typeof relation?.followed_by!=='boolean';
  const optionalText=(v,max)=>typeof v==='string'&&v.length<=max?v:null;
  let avatar=null;try{const a=new URL(u.avatar?.image_url);if(a.protocol==='https:'&&a.hostname==='pbs.twimg.com'&&!a.username&&!a.password)avatar=a.href}catch{}
  const types=[u.verified_type,u.verification?.verified_type,u.legacy?.verified_type].filter(v=>typeof v==='string'&&v);
  const type=types.length&&types.every(v=>v===types[0])?types[0]:null;
  const blueFlag=u.is_blue_verified??u.verification?.is_blue_verified;
  const verification=type==='Business'?'gold':type==='Government'?'grey':types.length?'unknown':blueFlag===true?'blue':'unknown';
  const blue=verification==='gold'||verification==='grey'?false:types.length?null:typeof blueFlag==='boolean'?blueFlag:null;
  const counts=Object.fromEntries([['followingCount',u.legacy?.friends_count],['followersCount',u.legacy?.followers_count]].filter(([,v])=>Number.isSafeInteger(v)&&v>=0));
  const row={...counts,id:u.rest_id,handle,following:missing||restricted?null:relation.following,followedBy:missing||restricted?null:relation.followed_by,observedAt,...(restricted?{accountStatus:'restricted'}:missing?{accountStatus:'unavailable'}:{}),
   name:optionalText(u.core?.name,200),avatar,bio:optionalText(u.profile_bio?.description,2000),
   ...(typeof blue==='boolean'?{blue}:{}),...(verification!=='unknown'?{verification}:{})};
  if(seen.has(row.id)){
   const prior=seen.get(row.id);if(prior.handle.toLowerCase()!==handle.toLowerCase()||prior.following!==row.following||prior.followedBy!==row.followedBy||prior.blue!==row.blue||prior.verification!==row.verification)throw Error('CONFLICTING_USER');
  }else{seen.set(row.id,row);rows.push(row);}
 }
 return {observerId,rows,attempted:Math.min(userItems,maxRows),unavailable,limited:userItems>maxRows,nextCursor:userItems>maxRows?null:bottom,...(nextCursorEntry&&userItems<=maxRows?{nextCursorEntry}:{}),
  // Observed real terminal shape: explicit Bottom termination alongside complete AddEntries.
  // Missing cursor, empty rows, an unknown control or a truncated page are insufficient.
  endObserved:bottomEnded&&userItems<=maxRows};
}

export function createFollowingPager({observerId,limit}){
 if(typeof observerId!=='string'||!/^\d{1,25}$/.test(observerId)||!Number.isSafeInteger(limit)||limit<1||limit>10000)throw Error('INVALID_PAGER_SCOPE');
 let cursor=null,status='ready',attempted=0;const rows=new Map(),cursors=new Set();
 return {
  accept(page,requestedCursor){
   if(status!=='ready')throw Error('PAGER_NOT_READY');
   if(page?.observerId!==observerId||requestedCursor!==cursor)throw Error('STALE_PAGE');
   if(!Array.isArray(page.rows)||!Number.isSafeInteger(page.attempted)||page.attempted<page.rows.length||page.attempted>limit-attempted)throw Error('INVALID_PAGE');
   for(const row of page.rows){const prior=rows.get(row.id);if(prior&&(prior.handle.toLowerCase()!==row.handle.toLowerCase()||prior.following!==row.following||prior.followedBy!==row.followedBy)){status='relation-changed';return this.snapshot();}}
   const newCount=page.rows.filter(row=>!rows.has(row.id)).length;
   for(const row of page.rows)rows.set(row.id,{...row});attempted+=page.attempted;
   if(page.endObserved===true&&!page.limited)status='end-confirmed';
   else if(attempted>=limit||page.limited)status='limit-reached';
   else if(!page.nextCursor)status='end-unconfirmed';
   else if(page.nextCursor===cursor||cursors.has(page.nextCursor))status='repeated-cursor';
   else if(!newCount&&!page.unavailable)status='no-new-users';
   else{cursors.add(page.nextCursor);cursor=page.nextCursor;}
   return this.snapshot();
  },
  snapshot(){return {status,attempted,uniqueCount:rows.size,remaining:limit-attempted,cursor:status==='ready'?cursor:null};}
 };
}
