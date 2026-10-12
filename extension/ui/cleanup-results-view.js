import {profileMarkup,mountProfileCards} from './profile-card.js';
import {relationSkipLabel} from './task-outcome.js';
export function cleanupResultGroup(item){
 if(item.status==='uncertain')return item.recheck?'checked':'uncertain';
 return ({queued:'remaining',cancelled:'remaining',inflight:'running',succeeded:'completed',failed:'failed',skipped:'skipped'})[item.status]||'unknown';
}
export function cleanupResultDescription(item,action){
 if(item.recheck&&typeof item.recheck.followedBy==='boolean')return item.recheck.following?(item.recheck.followedBy?'已核实：当前双方互关，不符合取关条件。':'已核实：对方未回关你，可在关系名单重新选择取关。'):'已核实：当前未关注，没有重复执行操作。';
 if(item.recheck)return item.recheck.following?'已核实：当前仍在关注，可重新选择并预览；执行前会核验对方是否回关。':'已核实：当前未关注；没有重复执行操作。';
 if(item.status==='cancelled'){const reason={TARGET_NOT_RENDERED:'未能定位该账号',PROFILE_VIEW_CONFLICT:'该账号的页面关系状态尚未稳定',PROFILE_EVIDENCE_UNCONFIRMED:'未能核实该账号的关系',TARGET_HANDLE_REQUIRED:'该账号缺少可用的用户名'}[item.reason];if(reason)return reason+'，未执行操作。可稍后继续处理剩余名单。';}
 const explicit=relationSkipLabel(item);if(explicit)return explicit;
 if(item.status==='skipped')return ({PROFILE_NOT_FOUND:'X 提示：此账号不存在。已跳过，没有执行操作。可查看账号，稍后更新检测核查。',ACCOUNT_SUSPENDED:'X 提示：账号已停用。已跳过，没有执行操作。可查看账号，稍后更新检测核查。',ACCOUNT_RESTRICTED:'账号暂时受限，无法确认关系，已跳过。可稍后更新检测核查。'})[item.reason]||'未取得符合操作条件的明确关系，已跳过。';
 return ({succeeded:action==='follow-back'?'已确认回关成功。':'已确认取关成功。',failed:'操作未达到预期，未自动重试。请查看当前关系后重新选择。',uncertain:'操作结果待核实。请先核实，避免重复操作。',cancelled:'未执行。可继续处理剩余名单；不会重复成功或待核实的项目。',queued:'正在等待处理。',inflight:'正在核验或执行，请保留专用执行页开启。'})[item.status]||'状态待确认。';
}
// Reuse the persisted task and account; this view never starts relationship writes.
export function paintCleanupResults(root,{task,account,filter='all',page=0,onFilter,onPage}){
 const doc=root.ownerDocument,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
 const groups=[['all','全部'],['uncertain','待核实'],['remaining','未执行'],['skipped','已跳过'],['completed','已完成'],['failed','未完成'],['checked','已核实'],['running','执行中']];
 const items=task.items??[],matches=items.filter(i=>filter==='all'||cleanupResultGroup(i)===filter);
 root.replaceChildren();const nav=el('div',null,'task-result-filters');nav.setAttribute('aria-label','按处理结果筛选');
 for(const [key,label]of groups){const count=key==='all'?items.length:items.filter(i=>cleanupResultGroup(i)===key).length;if(key!=='all'&&!count&&filter!==key)continue;const b=el('button',`${label} ${count}`,'btn secondary');b.type='button';b.setAttribute('aria-pressed',String(filter===key));b.dataset.resultFilter=key;b.onclick=()=>onFilter(key);nav.append(b)}root.append(nav);
 const order={uncertain:0,failed:1,remaining:2,skipped:3,running:4,checked:5,completed:6};matches.sort((a,b)=>(order[cleanupResultGroup(a)]??9)-(order[cleanupResultGroup(b)]??9));
 const pages=Math.max(1,Math.ceil(matches.length/50)),current=Math.min(page,pages-1),list=el('div',null,'task-result-people');
 for(const item of matches.slice(current*50,(current+1)*50)){
  const person=account.people[item.personId],row=el('div',null,'task-result-person');row.dataset.resultPerson=item.personId;
  const identity=el('div',null,'task-result-identity');identity.innerHTML=profileMarkup(person??{id:item.personId});
  const result=el('div',null,'task-result-detail');result.append(el('p',cleanupResultDescription(item,task.preview?.action)));
  if(item.relationCheck){const receipt=account.cleanupResults?.find(r=>r.taskId===task.id&&r.personId===item.personId&&r.relationCheck);result.append(el('small',receipt?'已同步关系；当前名单以最新记录为准。':'关系核验已记录，任务结束后同步名单。'))}
  row.append(identity,result);
  list.append(row);
 }
 if(!matches.length)list.append(el('p','此分类没有账号。','muted'));root.append(list);
 if(pages>1){const controls=el('div',null,'history-pagination');for(const [label,target]of [['上一页',current-1],['下一页',current+1]]){const b=el('button',label,'btn secondary');b.disabled=target<0||target>=pages;b.onclick=()=>onPage(target);controls.append(b)}controls.append(el('span',`第 ${current+1} / ${pages} 页`));root.append(controls)}
 return mountProfileCards(root,account.people);
}
