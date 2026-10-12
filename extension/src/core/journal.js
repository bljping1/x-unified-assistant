import {isLostBlue,lostBlueDetectedAt} from './statistics.js';
import {isConfirmedUnfollowed} from './cleanup-results.js';
import {normalizeFilter} from './relations.js';
/** Build once per projection; never scan every snapshot again for each person. */
export function firstRecordedIndex(account){
 const times=new Map();
 const remember=(id,at)=>{if(at==null)return;const old=times.get(id);if(old==null||at<old)times.set(id,at)};
 for(const person of Object.values(account.people))remember(person.id,person.firstRecordedAt);
 for(const observation of account.observations??[]){
  for(const person of observation.following)remember(person.id,observation.observedAt);
  for(const person of observation.followers)remember(person.id,observation.observedAt);
 }
 return times;
}
/** A local observation timestamp is never the time someone followed. */
export function firstRecordedAt(account,person,index=firstRecordedIndex(account)){
 return index.get(person.id)??null;
}
export function journalRows(account,{favorite=false,incoming=false,query='',...preferences},now){
 const filter=normalizeFilter(preferences,now),needle=query.trim().replace(/^@/,'').toLowerCase(),favorites=new Set(account.favorites);
 let recorded;
 return Object.values(account.people).flatMap(person=>{
  if(!favorite&&isConfirmedUnfollowed(person)&&!(filter.kind==='lost'&&isLostBlue(person)))return [];
  if(incoming?person.relation!=='incoming':favorite?!favorites.has(person.id):filter.kind==='lost'?!(isLostBlue(person)||!person.accountStatus&&person.lostAt!=null&&person.everMutual&&person.relation==='outgoing'):!(person.relation==='outgoing'||person.relation==='unknown'&&!person.everMutual))return [];
  if(!favorite&&filter.unverifiedOnly&&(person.blue!==false||['blue','gold','grey'].includes(person.verification)))return [];
  if(!favorite&&filter.blueOnly&&person.blue!==true)return [];
  if(!`${person.name??''} ${person.handle??''}`.toLowerCase().includes(needle))return [];
  const at=incoming?firstRecordedAt(account,person,recorded??=firstRecordedIndex(account)):!favorite&&(filter.kind==='lost'||person.everMutual&&person.relation==='outgoing')?lostBlueDetectedAt(person):person.firstObservedFollowingAt??firstRecordedAt(account,person,recorded??=firstRecordedIndex(account));
  if(!favorite&&!filter.allTime&&(at==null||at<filter.from||at>filter.to))return [];
  return [{...person,queryObservedAt:at}];
 }).sort((a,b)=>b.queryObservedAt-a.queryObservedAt||a.id.localeCompare(b.id));
}
export function journalLabel(account,person){
 if(person.accountStatus)return person.accountStatus==='restricted'?'暂时受限 · 关系待核实':person.accountStatus==='profile-not-found'?'X 提示：此账号不存在':person.accountStatus==='account-suspended'?'X 提示：账号已停用':'关系暂时无法读取';
 if(isConfirmedUnfollowed(person))return '已取关';
 if(person.relation==='mutual')return person.returnedAt?'浪子回蓝':'蓝朋友';
 if(person.relation==='unknown')return '待核实';
 if(person.relation==='outgoing')return person.everMutual?'对方已取消关注我':'对方未回关我';
 return person.relation==='none'?'已无关注关系':'我未回关对方';
}
