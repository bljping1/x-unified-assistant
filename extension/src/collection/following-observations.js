import {unavailableObservation} from './unavailable-observation.js';
import {normalizeListObservation} from './observation.js';
// Local provenance only. Caller must bind account, document and request cursor
// and reserve the reading allowance before parsing the response.
export function followingPageObservations(page,{accountId,budget}){
 if(!page||page.observerId!==accountId||typeof accountId!=='string'||!/^\d{1,25}$/.test(accountId)||!Number.isSafeInteger(budget)||budget<1||budget>50||!Array.isArray(page.rows)||!Number.isSafeInteger(page.attempted)||page.attempted<page.rows.length||page.attempted>budget)throw Error('INVALID_FOLLOWING_PAGE');
 const seen=new Set();
 return page.rows.map(row=>{
  if(row?.accountStatus==='restricted'||row?.following===null&&row.followedBy===null){const observation=unavailableObservation(row,{accountId,listKind:'following',seen});seen.add(row.id);return observation;}
  if(!row||row.id===accountId||seen.has(row.id)||row.following!==true||typeof row.followedBy!=='boolean'||!Number.isSafeInteger(row.observedAt)||row.observedAt<1)throw Error('INVALID_FOLLOWING_ROW');
  seen.add(row.id);
  // Missing metadata stays unknown; only explicit booleans carry blue evidence.
  return normalizeListObservation({...Object.fromEntries(['followingCount','followersCount'].filter(k=>row[k]!==undefined).map(k=>[k,row[k]])),...(row.accountStatus?{accountStatus:row.accountStatus}:{}),id:row.id,handle:row.handle,name:row.name,...(row.verification?{verification:row.verification}:{}),avatar:row.avatar,bio:row.bio,bioCoverage:row.bio!=null?'response-text':'unavailable',...(typeof row.blue==='boolean'?{blue:row.blue}:{}),outgoing:'yes',incoming:row.followedBy?'yes':'no',observedAt:row.observedAt,
   relationEvidence:{kind:'following-response-v1',...(row.verification?{verification:row.verification}:{}),...(typeof row.blue==='boolean'?{blue:row.blue}:{}),following:true,followedBy:row.followedBy,observedAt:row.observedAt}});
 });
}
