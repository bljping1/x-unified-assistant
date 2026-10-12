import {normalizeListObservation} from '../src/collection/observation.js';
import {projectScanResults} from '../src/core/scan-results.js';
/** Counts describe the frozen task only, never the cumulative account or next settings. */
export function completedScanSummary(task){
 const ids=new Set(),valid=[];
 for(const row of task.rows??[]){if(!row?.id)continue;ids.add(row.id);try{valid.push(normalizeListObservation(row))}catch{}}
 const model=projectScanResults([{accountId:task.accountId,taskId:task.id,rows:valid}],{accountId:task.accountId,taskId:task.id});
 const followers=task.listKind==='followers';let mutual=0,pending=0;
 for(const p of model.people){if(p.relation==='mutual')mutual++;else if(p.relation===(followers?'incoming':'outgoing'))pending++}
 return {total:ids.size,mutual,pending,unknown:ids.size-mutual-pending,followers};
}
/** Move existing controls, retaining their handlers and settings; restore for all other states. */
export function createCompletionLayout(root,{onRefresh}){
 const panel=root.querySelector('.task-panel'),q=s=>root.querySelector(s),moves=[];let currentId=null,expanded=false,detailOpen=false,originalOpen=false;
 const header=document.createElement('div');header.className='scan-completion-row';header.hidden=true;
 header.innerHTML='<div data-complete-identity></div><div class="scan-completion-right"><div class="scan-completion-actions"><button class="btn scan-again" data-rescan aria-expanded="false">检测范围与快捷检测 <span class="disclosure-arrow" aria-hidden="true">⌄</span></button><span data-complete-results></span></div><div class="scan-completion-outcome"><div class="scan-completion-heading"><span data-complete-summary></span><button class="text-link" data-complete-details aria-expanded="false">详情 <span class="disclosure-arrow" aria-hidden="true">⌄</span></button></div><div class="scan-completion-values"><span>互关 <strong data-complete-mutual></strong></span><span> <span data-complete-pending-label></span> <strong class="scan-pending-number" data-complete-pending></strong></span></div><small data-complete-unknown hidden></small></div></div>';
 const details=document.createElement('div');details.className='scan-completion-details';details.hidden=true;
 panel.prepend(header);panel.append(details);
 const configTitle=document.createElement('h3');configTitle.className='scan-completion-config-title';configTitle.textContent='检测范围与快捷检测';q('[data-settings]').prepend(configTitle);
 const moved=(node,parent)=>{if(!node)return;const marker=document.createComment('scan-control');node.before(marker);moves.push({node,marker});parent.append(node)};
 const quick=document.createElement('button');quick.className='btn primary';quick.textContent='一键检测';quick.dataset.quickScan='';
 const refresh=document.createElement('button');refresh.className='text-link scan-refresh';refresh.textContent='重新识别';refresh.onclick=onRefresh;
 const rescan=header.querySelector('[data-rescan]'),detailButton=header.querySelector('[data-complete-details]');
 function visibility(){const settings=q('[data-settings]');settings.hidden=!expanded;settings.open=expanded;quick.hidden=expanded;rescan.setAttribute('aria-expanded',String(expanded));details.hidden=!detailOpen;detailButton.setAttribute('aria-expanded',String(detailOpen));const result=header.querySelector('[data-scan-action=results]');result?.classList.toggle('secondary',expanded)}
 rescan.onclick=()=>{expanded=!expanded;visibility()};detailButton.onclick=()=>{detailOpen=!detailOpen;visibility()};
 function reset(){if(!panel.classList.contains('scan-completed-compact'))return;for(const {node,marker}of moves.reverse()){marker.replaceWith(node)}moves.length=0;quick.remove();refresh.remove();header.hidden=true;details.hidden=true;panel.classList.remove('scan-completed-compact');q('[data-settings]').open=originalOpen}
 function apply(task,{busy=false,refreshing=false}={}){
  if(task.id!==currentId){currentId=task.id;expanded=false;detailOpen=false}
  originalOpen=q('[data-settings]').open;
  const stats=completedScanSummary(task),fmt=n=>n.toLocaleString('zh-CN');panel.classList.add('scan-completed-compact');header.hidden=false;
  moved(q('[data-scan-account]'),header.querySelector('[data-complete-identity]'));
  q('.scan-name-line').append(refresh);refresh.disabled=busy||refreshing;refresh.hidden=busy||refreshing;
  const resultButton=q('[data-scan-action=results]');if(resultButton)resultButton.textContent='查看并管理名单';moved(resultButton,header.querySelector('[data-complete-results]'));
  const settings=q('[data-settings]');for(const selector of ['[data-shortcuts]','[data-custom]','small.help']){const node=panel.querySelector(':scope > '+selector);if(node)moved(node,settings)}
  const start=q('[data-scan-action=start]');if(start){quick.disabled=start.disabled;quick.onclick=start.onclick;rescan.before(quick);start.textContent='开始检测';moved(start,settings);settings.querySelector('[data-range-row]').append(start)}
  header.querySelector('[data-complete-summary]').textContent=`已检测 ${fmt(stats.total)} 个${stats.followers?'粉丝':'关注'}账号`;
  header.querySelector('[data-complete-mutual]').textContent=fmt(stats.mutual);header.querySelector('[data-complete-pending]').textContent=fmt(stats.pending);header.querySelector('[data-complete-pending-label]').textContent=stats.followers?'我未回关':'对方未回关';
  const unknown=header.querySelector('[data-complete-unknown]');unknown.hidden=!stats.unknown&&!task.unavailableCount;unknown.textContent=[stats.unknown?`关系待核实 ${fmt(stats.unknown)} 个`:'',task.unavailableCount?`另有 ${fmt(task.unavailableCount)} 条账号资料无法读取`:''].filter(Boolean).join(' · ');unknown.title='账号受限或关系字段无法读取时保留待核实，不计入未回关，也不会自动取关。';
  const date=Number.isSafeInteger(task.updatedAt)?new Date(task.updatedAt).toLocaleString('zh-CN',{hour12:false}):'时间未记录';
  details.replaceChildren();const facts=document.createElement('div');facts.className='scan-completion-facts';
  const elapsed=Number.isSafeInteger(task.createdAt)&&Number.isSafeInteger(task.updatedAt)&&task.updatedAt>=task.createdAt?Math.floor((task.updatedAt-task.createdAt)/1000):null;
  for(const [label,value] of [['检测名单',stats.followers?'关注我的人':'我关注的人'],['检测范围',task.mode==='full'?(task.reason==='END_OF_LIST'?'全量检测':'全量请求 · 未确认结束'):`本次覆盖 ${fmt(stats.total)} 人`],['完成时间',date],['历时（含暂停）',elapsed===null?'未记录':`${Math.floor(elapsed/60)} 分 ${elapsed%60} 秒`]]){const item=document.createElement('span'),v=document.createElement('b');item.textContent=label;v.textContent=value;item.append(v);facts.append(item)}
  const note=document.createElement('p');note.textContent='仅统计本次覆盖；未回关人数不等于可批量操作人数，特别关注保护仍然生效。';details.append(facts,note);
  if(task.targetIds?.length){const covered=new Set((task.rows??[]).map(p=>p.id)),missing=task.targetIds.filter(id=>!covered.has(id)).length;if(missing){unknown.hidden=false;unknown.textContent+=` · 未覆盖 ${fmt(missing)} 个`}}
  const shortcutNote=q('[data-shortcuts] small');if(shortcutNote)shortcutNote.textContent='按本机检测记录时间复查，不是实际关注时间；未覆盖不代表取关。';
  rescan.disabled=busy||refreshing;visibility();
 }
 return {reset,apply};
}

/** Share the approved account / actions / status grouping across non-complete states. */
export function createScanLayout(root,{hideIdentity=false,onRefresh}={}){
 const panel=root.querySelector('.task-panel'),moves=[];let showStatus=true,refreshDisabled=false;
 const row=document.createElement('div');row.className='scan-current-row';row.hidden=true;
 row.innerHTML='<div data-current-identity></div><div class="scan-current-right"><div data-current-actions></div><div class="scan-current-status"></div></div>';
 const quick=document.createElement('button');quick.className='btn primary';quick.textContent='一键检测';quick.dataset.quickScan='';
 const refresh=document.createElement('button');refresh.className='text-link scan-refresh';refresh.textContent='重新识别';refresh.onclick=onRefresh;
 const opener=document.createElement('button');opener.className='btn scan-again';opener.innerHTML='检测范围与快捷检测 <span class="disclosure-arrow" aria-hidden="true">⌄</span>';opener.onclick=()=>{const settings=root.querySelector('[data-settings]');settings.open=!settings.open};
 panel.prepend(row);
 function move(node,parent){const marker=document.createComment('scan-current-control');node.before(marker);moves.push({node,marker});parent.append(node)}
 function reset(){for(const {node,marker} of moves.reverse())marker.replaceWith(node);moves.length=0;row.hidden=true;opener.remove();quick.remove();refresh.remove();panel.classList.remove('scan-current-compact','scan-ready-compact','scan-disconnected')}
 function apply(options={}){
  if('refreshDisabled' in options)refreshDisabled=options.refreshDisabled;
  if('showStatus' in options)showStatus=options.showStatus;
  panel.classList.add('scan-current-compact');row.hidden=false;
  const identity=root.querySelector('[data-scan-account]');
  row.querySelector('[data-current-identity]').hidden=hideIdentity||identity.hidden;
  move(identity,row.querySelector('[data-current-identity]'));
  if(!hideIdentity&&!identity.hidden&&identity.dataset.placeholder!=='true'){identity.querySelector('.scan-name-line').append(refresh);refresh.disabled=refreshDisabled;refresh.hidden=refreshDisabled}
  move(root.querySelector('[data-actions]'),row.querySelector('[data-current-actions]'));
  for(const selector of ['.panel-head','[data-progress]','[data-estimate]'])move(root.querySelector(selector),row.querySelector('.scan-current-status'));
  const settings=root.querySelector('[data-settings]'),start=root.querySelector('[data-scan-action=start]');
  const ready=!!start&&!settings.hidden;panel.classList.toggle('scan-ready-compact',ready);const disconnected=identity.dataset.placeholder==='true'&&!start&&!['running','paused','interrupted'].includes(panel.dataset.scanState);panel.classList.toggle('scan-disconnected',disconnected);row.querySelector('.scan-current-status').hidden=!showStatus||disconnected;
  if(ready){quick.hidden=settings.open;opener.disabled=start.disabled;opener.innerHTML='检测范围与快捷检测 <span class="disclosure-arrow" aria-hidden="true">⌄</span>';quick.disabled=start.disabled;quick.onclick=start.onclick;opener.setAttribute('aria-expanded',String(settings.open));row.querySelector('[data-current-actions]').append(quick,opener)}
  if((ready||settings.open)&&!settings.hidden&&start){move(start,settings);settings.querySelector('[data-range-row]').append(start)}
 }
 root.querySelector('[data-settings]').addEventListener('toggle',()=>{if(panel.classList.contains('scan-current-compact')){reset();apply()}});
 return {reset,apply};
}
