import {observedListRelation} from '../collection/observation.js';
/** Read-only history projections. Observation timestamps are never action timestamps. */
export const HISTORY_TYPES={following_observed:'发现新的关注记录',mutual_observed:'检测到互关',mutual_lost:'检测到互关关系变化',mutual_returned:'恢复互关',renamed:'用户名变更',baseline:'建立首次完整记录',complete:'完成一次完整检测',partial:'检测列表不完整'};
export function historyPage(account,{query='',kind='all',page=0,pageSize=30}={}){
 if(!['all','relations','observations','renamed','removed','changes'].includes(kind)||!Number.isInteger(page)||page<0||!Number.isInteger(pageSize)||pageSize<1||pageSize>100)throw Error('INVALID_HISTORY_FILTER');
 if(typeof query!=='string'||query.length>200)throw Error('INVALID_QUERY');
 const needle=query.trim().replace(/^@/,'').toLocaleLowerCase(),matches=new Set();
 for(const p of Object.values(account.people))if(!needle||[p.id,p.name,p.handle].some(v=>String(v??'').toLocaleLowerCase().includes(needle)))matches.add(p.id);
 for(const e of account.events)if(e.type==='renamed'&&[e.before,e.after].some(v=>String(v??'').toLocaleLowerCase().includes(needle)))matches.add(e.personId);
 // Historical handles on partial observations identify the same stable person,
 // but do not imply a verified rename event or a relationship change.
 for(const row of account.listObservations??[])if([row.id,row.name,row.handle].some(v=>String(v??'').toLocaleLowerCase().includes(needle)))matches.add(row.id);
 const rows=[];
 if(['all','relations','changes','removed'].includes(kind))for(const r of account.cleanupResults??[]){
  if(!matches.has(r.personId)||(kind==='removed'&&(r.status!=='succeeded'||r.action==='follow-back')))continue;const p=account.people[r.personId];
  rows.push({...r,id:`cleanup:${r.taskId}:${r.personId}`,category:'cleanup',title:r.relationCheck?(r.relationCheck.following&&r.relationCheck.followedBy?'已跳过 · 当前双方互关':!r.relationCheck.following?'已跳过 · 你已不再关注该账号':'已跳过 · 当前对方未关注你'):(r.action==='follow-back'?{succeeded:'已确认回关',failed:'回关未成功',skipped:'已跳过回关',uncertain:'回关结果待核实',cancelled:'回关已取消'}:{succeeded:'已确认不再关注',failed:'清理未成功',skipped:'已跳过清理',uncertain:'清理结果待核实',cancelled:'清理已取消'})[r.status],name:p?.name??r.personId,handle:p?.handle??null,source:r.source??'cleanup-local'});
 }

 if(['all','observations'].includes(kind)){
  const observations=new Map();
  for(const row of account.listObservations??[]){
   if(!matches.has(row.id)||!Number.isSafeInteger(row.observedAt))continue;
   const id=`list:${account.accountId}:${row.id}:${row.observedAt}`,old=observations.get(id);
   const confirmed=row.incoming==='yes'&&row.outgoing==='yes';
   const relation=observedListRelation(row);
   observations.set(id,{id,personId:row.id,category:'list-observation',type:'list_observed',title:'保存局部检测记录',observedAt:row.observedAt,name:row.name??row.handle,handle:row.handle,source:'list-dom',relation:old&&old.relation!==relation?'unknown':relation,confirmed:old?old.confirmed&&confirmed:confirmed});
  }
  rows.push(...observations.values());
 }

 if(!['observations','removed'].includes(kind))for(const event of account.events){if(!matches.has(event.personId)||(kind==='renamed'&&event.type!=='renamed')||(kind==='relations'&&event.type==='renamed'))continue;const p=account.people[event.personId];rows.push({...event,category:'event',name:p?.name??event.personId,handle:p?.handle??null,title:HISTORY_TYPES[event.type]??'历史记录'})}
 if(!needle&&['all','observations'].includes(kind)){
  let firstComplete=true;
  for(const o of account.observations){const complete=o.followingComplete&&o.followersComplete,type=!complete?'partial':firstComplete?'baseline':'complete';if(complete)firstComplete=false;
   rows.push({id:`snapshot:${account.accountId}:${o.observedAt}`,type,category:'observation',title:HISTORY_TYPES[type],observedAt:o.observedAt,source:o.source,following:o.following.length,followers:o.followers.length,followingComplete:o.followingComplete,followersComplete:o.followersComplete})}
 }
 rows.sort((a,b)=>b.observedAt-a.observedAt||a.category.localeCompare(b.category)||a.id.localeCompare(b.id));
 const total=rows.length,pages=Math.max(1,Math.ceil(total/pageSize)),current=Math.min(page,pages-1);
 return {items:rows.slice(current*pageSize,(current+1)*pageSize),total,page:current,pages,matchingPeople:matches.size};
}
