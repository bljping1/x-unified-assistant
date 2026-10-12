import {unavailableObservation} from './unavailable-observation.js';
import {normalizeListObservation} from './observation.js';
// Requires a worker-bound Followers page. This adapter never infers a relation
// from list membership, missing entries or a button label.
export function followersPageObservations(page,{accountId,budget}){
 if(!page||page.observerId!==accountId||typeof accountId!=='string'||!/^\d{1,25}$/.test(accountId)||!Number.isSafeInteger(budget)||budget<1||budget>50||!Array.isArray(page.rows)||!Number.isSafeInteger(page.attempted)||page.attempted<page.rows.length||page.attempted>budget)throw Error('INVALID_FOLLOWERS_PAGE');
 const seen=new Set();return page.rows.map(row=>{
  if(row?.accountStatus==='restricted'||row?.following===null&&row.followedBy===null){const observation=unavailableObservation(row,{accountId,listKind:'followers',seen});seen.add(row.id);return observation;}
  if(!row||row.id===accountId||seen.has(row.id)||typeof row.following!=='boolean'||row.followedBy!==true||!Number.isSafeInteger(row.observedAt)||row.observedAt<1)throw Error('INVALID_FOLLOWERS_ROW');seen.add(row.id);
  const metadata={...(row.verification?{verification:row.verification}:{}),...(typeof row.blue==='boolean'?{blue:row.blue}:{})};
  return normalizeListObservation({...Object.fromEntries(['followingCount','followersCount'].filter(k=>row[k]!==undefined).map(k=>[k,row[k]])),...(row.accountStatus?{accountStatus:row.accountStatus}:{}),id:row.id,handle:row.handle,name:row.name,avatar:row.avatar,bio:row.bio,bioCoverage:row.bio!=null?'response-text':'unavailable',...metadata,outgoing:row.following?'yes':'no',incoming:'yes',observedAt:row.observedAt,relationEvidence:{kind:'followers-response-v1',...metadata,following:row.following,followedBy:true,observedAt:row.observedAt}});
 });
}
