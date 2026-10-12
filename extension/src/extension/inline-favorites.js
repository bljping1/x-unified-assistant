import {readProfileRelation} from '../collection/profile-relation.js';
import {mergeListObservations} from '../core/merge-list-observations.js';
import {isLostBlue,lostBlueDetectedAt} from '../core/statistics.js';
import {readInlineTarget} from '../collection/inline-target.js';
import {setInlineFavorite} from '../core/inline-favorites.js';
export const INLINE_MESSAGES=new Set(['blue-friends:inline-targets','blue-friends:inline-state','blue-friends:inline-person','blue-friends:inline-favorite','blue-friends:inline-open-space']);
export const FAVORITES_CHANGED='blue-friends:favorites-changed';
const allowed=url=>{try{const u=new URL(url);return u.origin==='https://x.com'&&!['bf_task','bf_cleanup','bf_recheck'].some(k=>u.searchParams.has(k))}catch{return false}};
export function createInlineFavorites({api,probe,db}){
 async function context(sender,pageUrl){
  if(sender?.id!==api.runtime.id||sender.frameId!==0||!sender.documentId||!Number.isInteger(sender.tab?.id)||!allowed(sender.url))throw Error('UNTRUSTED_SENDER');
  if(!await api.permissions.contains({origins:['https://x.com/*']}))throw Error('PERMISSION_REQUIRED');
  const tab=await api.tabs.get(sender.tab.id);if(!allowed(pageUrl)||tab.url!==pageUrl||tab.pendingUrl||tab.incognito)throw Error('PAGE_CHANGED');
  const result=await probe({tabId:tab.id});const profile=result?.profile;
  if(result?.reason==='ACCOUNT_NAVIGATION_UNAVAILABLE')throw Error('ACCOUNT_NAVIGATION_UNAVAILABLE');
  if(result?.status!=='identified'||profile?.identityStatus!=='resolved'||!/^\d{1,25}$/.test(profile.accountId||''))throw Error('ACCOUNT_NOT_READY');
  return profile;
 }
 return {async message(request,sender){try{
  if(!INLINE_MESSAGES.has(request?.type))throw Error('UNKNOWN_MESSAGE');
  // Chrome sender.url can retain the document creation URL after pushState.
  const pageUrl=request.pageUrl??sender.url;
  const profile=await context(sender,pageUrl);
  if(request.type==='blue-friends:inline-targets'){
   if(request.accountId!==profile.accountId)throw Error('ACCOUNT_CHANGED');
   if(!Array.isArray(request.targets)||request.targets.length>4)throw Error('INVALID_TARGET');
   const frames=await api.scripting.executeScript({target:{tabId:sender.tab.id,documentIds:[sender.documentId]},world:'MAIN',injectImmediately:true,func:readInlineTarget,args:[{targets:request.targets,observer:profile.handle,url:pageUrl}]});
   if(frames.length!==1||frames[0].frameId!==0||frames[0].documentId!==sender.documentId||!Array.isArray(frames[0].result))throw Error('TARGET_UNVERIFIED');
   return {status:'ok',accountId:profile.accountId,unconnected:frames[0].result.filter(row=>row.person?.confirmedUnconnected===true&&row.person.id!==profile.accountId).map(row=>({marker:row.marker,handle:row.person.handle}))};
  }
  if(request.type==='blue-friends:inline-open-space'){
   await api.runtime.openOptionsPage();
   return {status:'ok'};
  }
  if(request.type==='blue-friends:inline-state'){
   let account=await db.get(profile.accountId);
   const path=new URL(pageUrl).pathname.toLowerCase(),person=Object.values(account?.people??{}).find(p=>'/'+p.handle?.toLowerCase()===path);
   if(person){
    const frames=await api.scripting.executeScript({target:{tabId:sender.tab.id,documentIds:[sender.documentId]},world:'MAIN',injectImmediately:true,func:readProfileRelation,args:[{url:pageUrl,observerHandle:profile.handle,personId:person.id,targetHandle:person.handle,deadline:Date.now()+5000}]});
    const result=frames.length===1&&frames[0].frameId===0&&frames[0].documentId===sender.documentId?frames[0].result:null;
    if(result?.reason==='account-restricted'&&person.accountStatus!=='restricted'){
     const fresh=await context(sender,pageUrl);if(fresh.accountId!==profile.accountId)throw Error('ACCOUNT_CHANGED');
     account=await db.mutate(profile.accountId,a=>mergeListObservations(a,[{id:person.id,handle:person.handle,incoming:'unknown',outgoing:'unknown',accountStatus:'restricted',observedAt:result.observedAt}]));
    }else if(person.accountStatus==='restricted'&&result?.reason==='explicit-profile-fields'&&result.personId===person.id&&result.following===true&&typeof result.followedBy==='boolean'){
     const fresh=await context(sender,pageUrl);if(fresh.accountId!==profile.accountId)throw Error('ACCOUNT_CHANGED');
     account=await db.mutate(profile.accountId,a=>{const next=structuredClone(a);if(next.people[person.id]?.relationObservedAt>result.observedAt)return next;delete next.people[person.id].accountStatus;return mergeListObservations(next,[{id:person.id,handle:person.handle,outgoing:'yes',incoming:result.followedBy?'yes':'no',observedAt:result.observedAt,relationEvidence:{kind:'component-fields-v1',following:true,followedBy:result.followedBy,observedAt:result.observedAt}}])});
    }
   }

   let unconnected=[];
   if(Array.isArray(request.targets)&&request.targets.length<=50){
    const frames=await api.scripting.executeScript({target:{tabId:sender.tab.id,documentIds:[sender.documentId]},world:'MAIN',injectImmediately:true,func:readInlineTarget,args:[{targets:request.targets,observer:profile.handle,url:pageUrl}]});
    if(frames.length===1&&frames[0].frameId===0&&frames[0].documentId===sender.documentId&&Array.isArray(frames[0].result))unconnected=frames[0].result.filter(row=>row.person?.confirmedUnconnected===true&&row.person.id!==profile.accountId).map(row=>({marker:row.marker,handle:row.person.handle}));
   }
   return {status:'ok',accountId:profile.accountId,unconnected,restricted:Object.values(account?.people??{}).filter(p=>p.accountStatus==='restricted').map(p=>({id:p.id,handle:p.handle})),lostBlue:Object.values(account?.people??{}).filter(isLostBlue).map(p=>({id:p.id,handle:p.handle})),favorites:(account?.favorites??[]).map(id=>account.people[id]).filter(Boolean).map(p=>({id:p.id,handle:p.handle}))};
  }
  if(!/^[a-f0-9-]{36}$/.test(request.marker||'')||!/^[A-Za-z0-9_]{1,15}$/.test(request.handle||''))throw Error('INVALID_TARGET');
  // Reading the target and revalidating the account/page are independent. Start
  // them together so the click path keeps both safety checks without paying for
  // their latency twice.
  const [frames,fresh]=await Promise.all([
   api.scripting.executeScript({target:{tabId:sender.tab.id,documentIds:[sender.documentId]},world:'MAIN',injectImmediately:true,func:readInlineTarget,args:[{marker:request.marker,handle:request.handle,observer:profile.handle,url:pageUrl}]}),
   context(sender,pageUrl)
  ]);
  const main=frames.filter(f=>f.frameId===0);const target=main[0]?.result;
  if(main.length!==1||main[0].documentId!==sender.documentId||!target||target.handle.toLowerCase()!==request.handle.toLowerCase()||target.id===profile.accountId)throw Error('TARGET_UNVERIFIED');
  if(fresh.accountId!==profile.accountId)throw Error('ACCOUNT_CHANGED');
  let account;
  if(request.type==='blue-friends:inline-favorite'){
   if(request.accountId!==profile.accountId||request.personId!==target.id||typeof request.enabled!=='boolean')throw Error('ACCOUNT_CHANGED');
   account=await db.mutate(profile.accountId,a=>setInlineFavorite(a,target,request.enabled));
   const old=(await api.storage.local.get?.('blue-friends:profile:'+profile.accountId))?.['blue-friends:profile:'+profile.accountId]?.profile;
   if(!profile.avatar&&old?.accountId===profile.accountId&&old.handle?.toLowerCase()===profile.handle.toLowerCase()){try{const u=new URL(old.avatar);if(u.protocol==='https:'&&u.hostname==='pbs.twimg.com'&&!u.username&&!u.password&&!u.port&&u.pathname.startsWith('/profile_images/'))profile.avatar=u.href}catch{}}
   await api.storage.local.set({['blue-friends:profile:'+profile.accountId]:{profile,observedAt:Date.now()},[FAVORITES_CHANGED]:{accountId:profile.accountId,revision:account.revision,nonce:crypto.randomUUID()}});
  }else account=await db.get(profile.accountId);
  return {status:'ok',accountId:profile.accountId,personId:target.id,handle:target.handle,name:target.name,lostBlueDetectedAt:lostBlueDetectedAt(account?.people?.[target.id]),unfollowed:!!account?.people?.[target.id]?.cleanupUnfollowedAt,accountStatus:account?.people?.[target.id]?.accountStatus,lostBlue:isLostBlue(account?.people?.[target.id]),favorite:account?.favorites?.includes(target.id)??false};
 }catch(error){return {status:'failed',reason:error.message}}}};
}
// The inline brand button is retired: 特别关注 now lives on the .x-follow-status
// badge (suite/favorite-badge.js) using the same message handlers. Only clean up
// any registration persisted by older builds; never mount the button again.
export function installInlineRegistration(api){
 const id='blue-friends-inline-v1';
 const retire=async()=>{try{const registered=await api.scripting.getRegisteredContentScripts({ids:[id]});if(registered.length)await api.scripting.unregisterContentScripts({ids:[id]})}catch{}};
 void retire();
 return {sync:retire};
}
