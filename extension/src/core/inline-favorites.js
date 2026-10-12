import {setFavorite} from './relations.js';
// A verified profile can be protected before scanning, without inventing relations.
export function setInlineFavorite(account,target,enabled,now=Date.now()){
 if(!/^\d{1,25}$/.test(target?.id||'')||!/^[A-Za-z0-9_]{1,15}$/.test(target?.handle||'')||target.id===account.accountId||typeof enabled!=='boolean')throw Error('INVALID_FAVORITE_TARGET');
 const next=structuredClone(account);
 if(!next.people[target.id]){
  if(!enabled)throw Error('UNKNOWN_PERSON');
  next.people[target.id]={id:target.id,handle:target.handle,name:target.name||target.handle,profileOnly:true,relation:'unknown',blue:null,everMutual:false,firstRecordedAt:now};
 }else{next.people[target.id].handle=target.handle;if(target.name)next.people[target.id].name=target.name}
 return setFavorite(next,target.id,enabled);
}
