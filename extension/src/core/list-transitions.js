import {observedListRelation} from '../collection/observation.js';
// Rebuild affected local transitions from observations, never from absence in a partial list.
export function refreshListTransitions(account,ids){
 const selected=new Set(ids),timelines=new Map([...selected].map(id=>[id,new Map()]));
 const add=(id,at,relation,list=false,barrier=false)=>{
  const map=timelines.get(id);if(!map)return;
  const point=map.get(at)??{at,relations:new Set(),list:false,barrier:false};
  point.relations.add(relation);point.list||=list;point.barrier||=barrier;map.set(at,point);
 };
 const enabled=new Set();
 for(const receipt of account.cleanupResults??[]){
  const r=receipt.relationCheck??(typeof receipt.recheck?.followedBy==='boolean'?receipt.recheck:null);if(!r||!selected.has(receipt.personId))continue;
  enabled.add(receipt.personId);add(receipt.personId,r.observedAt,r.following?(r.followedBy?'mutual':'outgoing'):(r.followedBy?'incoming':'none'));
 }
 for(const row of account.listObservations??[]){
  if(!selected.has(row.id))continue;
  if(row.relationEvidence)enabled.add(row.id);
  add(row.id,row.observedAt,observedListRelation(row),true);
 }
 for(const observation of account.observations??[]){
  const following=new Set(observation.following.map(p=>p.id)),followers=new Set(observation.followers.map(p=>p.id));
  for(const id of enabled){
   if(observation.followingComplete&&observation.followersComplete)add(id,observation.observedAt,following.has(id)?followers.has(id)?'mutual':'outgoing':followers.has(id)?'incoming':'none');
   else if(following.has(id)&&followers.has(id))add(id,observation.observedAt,'mutual');
  }
 }
 for(const receipt of account.cleanupResults??[]){
  if(receipt.status==='succeeded')add(receipt.personId,receipt.observedAt,'unknown',false,true);
  if(receipt.recheck&&typeof receipt.recheck.followedBy!=='boolean')add(receipt.personId,receipt.recheck.observedAt,'unknown',false,true);
 }
 account.events=account.events.filter(e=>e.source!=='list-component'||!enabled.has(e.personId));
 for(const id of enabled){
  let previous=null,everMutual=false,lostAt=null,returnedAt=null,badgeAt=null;
  for(const point of [...timelines.get(id).values()].sort((a,b)=>a.at-b.at)){
   if(point.barrier){previous=null;lostAt=null;returnedAt=null;continue}
   // A conflict invalidates that timestamp; no transition is attributed to it.
   if(point.relations.size!==1||point.relations.has('unknown'))continue;
   const relation=[...point.relations][0];let type=null;
   if(previous?.relation==='mutual'&&relation!=='mutual'){
    lostAt=point.at;returnedAt=null;if(relation==='outgoing')type='mutual_lost';
   }else if(previous&&previous.relation!=='mutual'&&relation==='mutual'&&everMutual&&lostAt!==null){returnedAt=point.at;type='mutual_returned'}
   else if(previous&&previous.relation!=='mutual'&&relation==='mutual'&&!everMutual){type='mutual_observed'}
   if(type==='mutual_lost')badgeAt=point.at;if(relation==='mutual')badgeAt=null;
   if(type&&point.list)account.events.push({id:`${account.accountId}:${point.at}:${id}:${type}:list`,personId:id,type,observedAt:point.at,intervalStart:previous.at,source:'list-component',independentProof:false,...(type==='mutual_lost'?{currentRelation:relation,actionOrder:'unknown'}:{})});
   everMutual||=relation==='mutual';previous={relation,at:point.at};
  }
  Object.assign(account.people[id],{everMutual,lostAt,returnedAt,lostBlueDetectedAt:badgeAt,orderEvidence:'unknown'});
 }
}
