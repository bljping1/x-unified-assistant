import {taskOutcome,taskResultRoute} from './task-outcome.js';
// A single workspace host survives route changes; no task is started here.
export function mountCleanupToast({doc=document,api=globalThis.chrome}={}){
 if(!api?.runtime?.id)return {dispose(){}};
 const host=doc.createElement('aside');host.dataset.cleanupToastHost='';host.className='cleanup-toast';host.hidden=true;
 host.setAttribute('aria-label','后台整理进度');
 host.innerHTML='<div class="cleanup-toast-heading"><strong></strong><a>查看结果</a><button data-dismiss type="button" aria-label="关闭结果提示">×</button></div><p role="status" aria-live="polite"></p><div class="cleanup-toast-footer"><span></span><button data-stop type="button" class="btn secondary">停止整理</button></div>';
 doc.body.append(host);const title=host.querySelector('strong'),summary=host.querySelector('p'),phase=host.querySelector('span'),stop=host.querySelector('[data-stop]'),dismiss=host.querySelector('[data-dismiss]'),link=host.querySelector('a');
 let scanId=null,scanShown=false,active=true,task=null,busy=false,reading=false,timer,watchedId=null,terminalId=null,dismissedId=null;
 const request=async(action,args={})=>{const r=await api.runtime.sendMessage({type:'blue-friends:cleanup-'+action,...args});if(r?.status!=='ok')throw Error(r?.reason||'REQUEST_FAILED');return r.result};
 const close=()=>{dismissedId=task?.id;host.hidden=true};dismiss.onclick=close;link.onclick=()=>{if(doc.defaultView?.location.hash===link.hash){const target=doc.querySelector('#cleanup-progress');target?.scrollIntoView({block:'center',behavior:'smooth'});target?.focus({preventScroll:true})}close()};
 async function refresh(){
  if(!active||reading)return;reading=true;
  try{
   const [ledger,stored]=await Promise.all([request('status'),api.storage?.local?.get?.('blue-friends:scan-task:v1')??{}]);if(!active)return;
   const scan=stored['blue-friends:scan-task:v1'];
   if(scan?.status==='running'){scanId=scan.id;terminalId=null;watchedId=null;dismissedId=null}
   const stamp=t=>t?.finishedAt??t?.updatedAt??t?.createdAt??0;
   if(scan&&scan.id===scanId&&!ledger.tasks.some(t=>t.status==='running'||stamp(t)>stamp(scan))){
    task=scan;scanShown=true;host.hidden=scan.id===dismissedId;if(host.hidden)return;
    host.dataset.state=scan.status;host.setAttribute('aria-label','后台检测进度');
    title.textContent=({running:'正在后台检测',completed:'本次检测已结束',paused:'检测已暂停',interrupted:'检测已中断',stopped:'检测已停止'})[scan.status]||'检测状态';
    summary.textContent=`已读取 ${scan.rows?.length??0} 人`+(scan.mode==='full'?' · 全量检测':` / 本次最多 ${scan.limit??0} 人`);
    phase.textContent=scan.status==='running'?'可继续浏览其他页面，请保留专用检测页开启。':'已保存的检测结果可以查看。';
    link.href='#relations?account='+encodeURIComponent(scan.accountId)+'&scan='+encodeURIComponent(scan.id);link.textContent=scan.status==='running'?'查看检测':'查看结果';
    stop.hidden=scan.status!=='running';stop.textContent='停止检测';dismiss.hidden=scan.status==='running';return;
   }
   scanShown=false;host.setAttribute('aria-label','后台整理进度');
   const running=ledger.tasks.findLast(t=>t.status==='running');
   if(running){task=running;watchedId=running.id;terminalId=null;dismissedId=null}
   else if(watchedId){task=ledger.tasks.find(t=>t.id===watchedId);if(task&&task.status!=='running')terminalId=task.id;watchedId=null}
   else task=terminalId?ledger.tasks.find(t=>t.id===terminalId):null;
   host.hidden=!task||task.id===dismissedId;if(host.hidden)return;
   const state=taskOutcome(task);host.dataset.state=task.status;title.textContent=state.title;stop.hidden=!state.running;dismiss.hidden=state.running;
   link.href='#'+taskResultRoute(task);link.textContent=state.running?'查看任务':'查看结果';stop.textContent=task.preview?.action==='follow-back'?'停止回关':'停止整理';
   summary.textContent=state.running?`成功 ${state.counts.succeeded||0} · 跳过 ${state.counts.skipped||0} · 待核实 ${state.uncertain} · 剩余 ${(state.counts.queued||0)+(state.counts.inflight||0)}`:state.stats.map(([label,count])=>label+' '+count).join(' · ');
   const inflight=task.items.find(i=>i.status==='inflight');phase.textContent=state.running?(inflight?.phase==='rechecking-result'?'正在复核当前结果…':inflight?'正在处理当前账号…':({'locating-verified':'普通关注者列表暂时受限，正在认证关注者页定位…','locating-batch':'正在定位这批账号…','locating-profile':'正在定位账号…','profile-fallback':'正在通过主页定位…'}[task.locationProgress?.phase]||'可继续浏览其他页面')):state.hint;
  }catch{if(active&&task)phase.textContent='进度暂未同步，正在重新读取…'}
  finally{reading=false;clearTimeout(timer);if(active)timer=setTimeout(refresh,1000)}
 }
 stop.onclick=async()=>{if(busy||!task)return;busy=true;stop.disabled=true;try{if(scanShown){const r=await api.runtime.sendMessage({type:'blue-friends:scan-stop',id:task.id});if(r?.status!=='ok')throw Error('STOP_FAILED')}else await request('stop',{id:task.id});await refresh()}catch{if(active)phase.textContent='停止未能确认，请重试'}finally{busy=false;stop.disabled=false}};
 const changed=(changes,area)=>{const change=changes['blue-friends:cleanup-tasks:v1'];if(area==='local'&&(change||changes['blue-friends:scan-task:v1'])){const ended=change?.newValue?.tasks?.findLast(t=>t.status!=='running'&&change.oldValue?.tasks?.some(old=>old.id===t.id&&old.status==='running'));if(ended){terminalId=ended.id;watchedId=null}void refresh()}};api.storage?.onChanged?.addListener(changed);void refresh();
 return {dispose(){active=false;clearTimeout(timer);api.storage?.onChanged?.removeListener(changed);host.remove()}};
}
