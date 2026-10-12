import {taskOutcome,paintTaskStats} from './task-outcome.js';
import {remainingCleanupIds} from '../src/core/cleanup-continuation.js';
const KEYS=['blue-friends:cleanup-tasks:v1','blue-friends:cleanup-recheck-task:v1','blue-friends:scan-task:v1'];
// Select by actual task time, never by unresolved historical work or array order.
export function selectPopupTask(stored,accountId){
 if(!accountId)return null;
 const candidates=[...(stored[KEYS[0]]?.tasks??[]).map(task=>({kind:'cleanup',task})),{kind:'recheck',task:stored[KEYS[1]]},{kind:'scan',task:stored[KEYS[2]]}].filter(v=>v.task?.accountId===accountId);
 const at=t=>Math.max(...[t.createdAt,t.startedAt,t.updatedAt,t.finishedAt].filter(Number.isSafeInteger),0);
 candidates.sort((a,b)=>Number(b.task.status==='running')-Number(a.task.status==='running')||at(b.task)-at(a.task));
 return candidates[0]??null;
}
export function mountPopupTasks(root,{api=globalThis.chrome,getAccount,openSpace,refreshScan}){
 const card=document.createElement('section');card.className='popup-task-card';card.hidden=true;root.append(card);
 card.innerHTML='<div class="popup-task-heading"><strong></strong><span data-task-state></span></div><div class="task-stats" data-popup-task-stats></div><p role="status"></p><div class="popup-task-actions"></div><p data-task-error role="status" hidden></p>';
 let alive=true,reading=false,timer,busy=false,chosen=null,newScanFor=null;
 const buttons=card.querySelector('.popup-task-actions'),error=card.querySelector('[data-task-error]');
 const request=async(type,id)=>{const r=await api.runtime.sendMessage({type,id});if(r?.status!=='ok')throw Error(r?.reason||'FAILED');return r};
 const route=(task,extra='')=>'relations?account='+encodeURIComponent(task.accountId)+'&cleanup='+encodeURIComponent(task.id)+extra;
 const add=(label,fn,primary=false,secondary=false)=>{const b=document.createElement('button');b.type='button';b.className=primary?'btn':secondary?'btn secondary':'text-link';b.textContent=label;b.disabled=busy;b.onclick=async()=>{if(busy)return;busy=true;b.disabled=true;error.hidden=true;try{await fn()}catch{error.textContent='操作暂未完成，请打开空间查看任务状态。';error.hidden=false}finally{busy=false;if(alive)void refresh()}};buttons.append(b)};
 async function refresh(){
  if(!alive||reading||busy||!api?.storage?.local)return;reading=true;
  try{
   const stored=await api.storage.local.get(KEYS);if(!alive)return;
   const accountId=getAccount()?.accountId,all=stored[KEYS[0]]?.tasks??[],recheck=stored[KEYS[1]];
   const selected=selectPopupTask(stored,accountId);chosen=selected?.kind==='scan'?null:selected?.task;
   if(!accountId||!chosen){card.hidden=true;root.removeAttribute('data-task-replaces-scan');return}
   const t=chosen,isRecheck=t===recheck,isRunning=t.status==='running',remaining=isRecheck?0:remainingCleanupIds(t,all).length,uncertain=isRecheck?0:t.items.filter(i=>i.status==='uncertain'&&!i.recheck).length;
   const completed=!isRunning&&!remaining&&!uncertain;const viewedKey='blue-friends:task-viewed:'+accountId;
   if(completed&&localStorage.getItem(viewedKey)===t.id){card.hidden=true;root.removeAttribute('data-task-replaces-scan');return}
   card.dataset.state=t.status;card.hidden=false;root.toggleAttribute('data-task-replaces-scan',isRunning||!completed&&newScanFor!==t.id);buttons.replaceChildren();
   const action=t.preview?.action==='follow-back'?'回关':'整理';card.querySelector('strong').textContent=isRecheck?(isRunning?'正在补查关系':'上次补查已结束'):taskOutcome(t).title;
   card.querySelector('[data-task-state]').textContent=isRunning?'进行中':remaining||uncertain?'待处理':'已结束';const stats=card.querySelector('[data-popup-task-stats]');stats.hidden=isRecheck;if(!isRecheck)paintTaskStats(stats,taskOutcome(t).stats.slice(0,3));
   const counts={};for(const i of t.items??[])counts[i.status]=(counts[i.status]||0)+1;
   card.querySelector('p').textContent=isRecheck?(isRunning?'正在核实已提交的操作结果。':'已检查 '+(t.report?.attempted??0)+' 人 · 补记 '+(t.report?.rechecked??0)+' 条结果'):isRunning?'已处理 '+taskOutcome(t).processed+' / '+t.items.length+' · 后台执行中':taskOutcome(t).hint;
   if(isRunning){add('查看详情',()=>openSpace(isRecheck?'relations?account='+t.accountId:route(t)),true);add('停止',()=>request(isRecheck?'blue-friends:cleanup-recheck-stop':'blue-friends:cleanup-stop',t.id))}
   else{

    add('查看结果',()=>{if(completed)localStorage.setItem(viewedKey,t.id);openSpace(isRecheck?'relations?account='+encodeURIComponent(t.accountId):route(t))},true);
    if(remaining)add('继续处理剩余',()=>openSpace(route(t,'&continue=1')),false,true);
    if(!completed&&newScanFor!==t.id)add('重新检测',async()=>{newScanFor=t.id;await refreshScan()},false,true);
    if(completed)add('收起',()=>localStorage.setItem(viewedKey,t.id));
   }
  }catch{if(alive&&!card.hidden){error.textContent='进度暂未同步，请打开空间查看。';error.hidden=false}}
  finally{reading=false;clearTimeout(timer);if(alive)timer=setTimeout(refresh,1000)}
 }
 const changed=(c,a)=>{if(a==='local'&&KEYS.some(k=>c[k]))void refresh()};api?.storage?.onChanged?.addListener(changed);void refresh();
 return {refresh,dispose(){alive=false;clearTimeout(timer);api?.storage?.onChanged?.removeListener(changed);card.remove();root.removeAttribute('data-task-replaces-scan')}};
}
