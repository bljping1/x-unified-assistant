import {paintCleanupResults} from './cleanup-results-view.js';
import {requestCleanup} from './cleanup-request.js';
import {cleanupFailureMessage,taskOutcome,paintTaskStats,relationSkipLabel} from './task-outcome.js';
import {remainingCleanupIds} from '../src/core/cleanup-continuation.js';
import {statisticPersonIds,METRIC_LABELS} from '../src/core/statistics.js';
import {createFeedback} from './feedback.js';
import {changedAccountIds} from './account-change.js';
import {isConfirmedUnfollowed} from '../src/core/cleanup-results.js';
import {releaseFeatures} from '../src/extension/release-features.js';
import {mountAutoCheck} from './auto-check.js';
import {copyMarkup,helpMarkup} from './copy-preferences.js';
import {relationListOrder} from '../src/core/scan-results.js';
import {profileMarkup,mountProfileCards} from './profile-card.js';
import {paintAvatar,clearAvatar} from './avatar.js';
import {journalRows,journalLabel} from '../src/core/journal.js';
import {RECENT_PROTECTION_HOURS, isRecentProtectionEnabled, isRecentProtected, recentProtectionUntil, selectCandidates, selectManagedUnfollowCandidates, createDirectedPreview, selectFollowBackCandidates, setPreferences, setFavorite, createPreview, checkPreview, DAY} from '../src/core/relations.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=t=>t==null?'起点未知':new Date(t).toLocaleString('zh-CN',{hour12:false});
const inputTime=t=>{const d=new Date(t);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
const UNFOLLOW_BATCH_SIZES=[10,20,30];
/** Each mount belongs to one account/view. Dispose before switching either. */
export function mountRelations(root,{account,db,message=()=>{},clock=Date.now,api=globalThis.chrome,targetIds=null,initialScope='candidates',metricKey=null,embedded=false,cleanupId=null,continueCleanup=false}) {
 const empty=!account;
 const metric=Object.hasOwn(METRIC_LABELS,metricKey)?metricKey:null;
 let allowedIds=targetIds?new Set(targetIds):null;
 let state=account??{accountId:null,revision:0,people:{},favorites:[],latestComplete:false,preferences:{kind:'pending',days:7,waitHours:RECENT_PROTECTION_HOURS,blueOnly:true,motion:true,protectRecent:true}},active=true,busy=false,plan=null,scope=metric?'all':initialScope==='all'&&targetIds?'all':initialScope==='incoming'?'incoming':initialScope==='favorite'?'favorite':'candidates',chosen=new Set(),draftInvalid=false,query='',page=0;
 let viewKind=state.preferences.kind;
 const viewKey='blue-friends:relation-kind:'+state.accountId;
 try{const saved=localStorage.getItem(viewKey);if(['pending','lost'].includes(saved))viewKind=saved}catch{}
 let protectionTimer=null;let autoCheck=null;let cleanupItems=new Map(),stickyObserver=null,pageSize=100,receiptState=null,receiptIndex=new Map();
 let batchSize=UNFOLLOW_BATCH_SIZES[0],filteredUnfollowIds=[];
 try{const saved=Number(localStorage.getItem('blue-friends:relation-page-size'));if([30,100,200,500].includes(saved))pageSize=saved}catch{}
 function currentItem(id){
  const at=i=>i?.recheck?.observedAt??i?.observedAt??0;
  if(receiptState!==state){receiptState=state;receiptIndex=new Map();for(const r of state.cleanupResults??[]){const old=receiptIndex.get(r.personId);if(!old||at(r)>at(old))receiptIndex.set(r.personId,r)}}
  const ledger=cleanupItems.get(id),saved=receiptIndex.get(id);
  const item=ledger&&(['queued','inflight'].includes(ledger.status)&&ledger.taskStatus==='running'||!saved||at(ledger)>=at(saved))?ledger:saved;
  return item&&(['queued','inflight'].includes(item.status)||item.status==='uncertain'&&!item.recheck||at(item)>=(state.people[id]?.relationObservedAt??0))?item:null;
 }
 function blocked(id){const i=currentItem(id);return !!i&&(['queued','inflight'].includes(i.status)&&i.taskStatus==='running'||i.status==='uncertain'&&!i.recheck||i.status==='succeeded')}
 function confirmedLabel(v){
  const i=currentItem(v.id);
  if(i?.recheck)return typeof i.recheck.followedBy==='boolean'?null:i.recheck.following?'仍在关注 · 对方关系待核验':'当前未关注';
  if(i?.status==='succeeded')return i.action==='follow-back'?'已回关':'已取关';
  if(isConfirmedUnfollowed(v))return '已取关';
  return null;
 }
 function allUnreturned(){return selectManagedUnfollowCandidates(state,clock()).filter(id=>state.people[id]?.relation==='outgoing'&&(!allowedIds||allowedIds.has(id))&&!blocked(id))}
 function batchTargets(){
  const ids=[];
  for(const id of filteredUnfollowIds){
   if(blocked(id))continue;
   ids.push(id);
   if(ids.length===batchSize)break;
  }
  return ids;
 }

 const feedback=createFeedback(root);
 let disposeResultCards=()=>{},disposePreviewCards=()=>{},disposeCards=()=>{},listOrder=new Map(),orderTicket=0,orderBusy=false,orderAgain=false,orderInstance=null;
 const orderCache=new Map();
 async function loadOrder(){
  if(empty||!db?.scanEvidence)return;
  if(orderBusy){orderAgain=true;return}orderBusy=true;const ticket=++orderTicket,instance=state.instanceId;
  try{
   let batches;
   if(db.scanOrderEvidence){
    if(orderInstance!==instance){orderCache.clear();orderInstance=instance}
    const keys=state.scanBatchKeys??[],wanted=new Set(keys);
    for(const key of orderCache.keys())if(!wanted.has(key))orderCache.delete(key);
    const missing=keys.filter(key=>!orderCache.has(key));
    const added=missing.length?await db.scanOrderEvidence(account.accountId,missing):[];
    if(!active||ticket!==orderTicket||state.instanceId!==instance)return;
    for(const batch of added)orderCache.set(batch.key,batch);
    batches=[...orderCache.values()];
   }else batches=await db.scanEvidence(account.accountId);
   if(!active||ticket!==orderTicket)return;listOrder=relationListOrder(batches,account.accountId,state.scanBatchKeys??[],state.people);if(!busy&&!plan&&!draftInvalid&&!root.contains(root.ownerDocument.activeElement))render();
  }catch{if(active)message('列表顺序暂未读取，保留已有名单。',true)}
  finally{orderBusy=false;if(orderAgain&&active){orderAgain=false;void loadOrder()}}

 }
 let taskHistory=[],remainingIds=[],autoContinued=false,taskFocused=false;
 let resultFilter='all',resultPage=0;
 let pending=null,readTicket=0,cleanupTask=null,starting=false,taskTicket=0,recheckTask=null,uncertainCount=0,recheckStarting=false,recheckStopping=false;
 const executable=!!api?.runtime?.id&&typeof api.runtime.sendMessage==='function';
 async function showScanBlocker(){
  if(!active||q('[data-scan-blocker]'))return;
  const box=document.createElement('dialog');box.dataset.scanBlocker='';box.className='scan-blocker';
  box.innerHTML='<h2>请先处理当前检测</h2><p data-blocker-copy role="status">检测尚未结束，暂时不能同时取关、回关或补查。</p><p class="muted">暂停仍会保留检测任务。停止检测会保留已保存的名单，但结束本次续接。</p><div class="dialog-actions"><button class="btn" data-blocker-stop>停止检测，保留记录</button><button class="btn secondary" data-blocker-view>查看检测</button><button class="text-link" data-blocker-close>暂不处理</button></div>';
  root.append(box);box.showModal();box.onclose=()=>box.remove();
  const status=box.querySelector('[data-blocker-copy]'),stop=box.querySelector('[data-blocker-stop]');stop.disabled=true;
  box.querySelector('[data-blocker-close]').onclick=()=>box.close();
  box.querySelector('[data-blocker-view]').onclick=()=>{box.close();location.hash='home';};
  let task;
  try{const r=await api.runtime.sendMessage({type:'blue-friends:scan-status'});if(!box.isConnected)return;if(r?.status!=='ok')throw Error('STATUS_FAILED');task=r.task;
   if(!task||!['running','paused','interrupted'].includes(task.status)){box.close();message('检测已结束，可以继续预览名单。');return;}
   status.textContent=task.status==='running'?'检测正在进行，暂时不能同时取关、回关或补查。':'检测已暂停，但任务尚未结束。处理名单前，请先停止检测。';stop.disabled=false;
  }catch{status.textContent='暂时无法读取检测状态，请点击“查看检测”处理。';}
  stop.onclick=async()=>{stop.disabled=true;try{
   const r=await api.runtime.sendMessage({type:'blue-friends:scan-stop',id:task.id});if(!box.isConnected)return;
   if(r?.status!=='ok')throw Error('STOP_FAILED');
   box.close();if(plan)q('#preview-status').textContent='检测已停止，请确认本次名单后开始处理。';message('检测已停止，已保存的名单保留。可以继续预览名单。');
  }catch{status.textContent='未能停止检测，请点击“查看检测”核对当前状态。';stop.disabled=false;}};
 }
 const request=async(action,args)=>{
  try{return await requestCleanup(api,action,args)}
  catch(error){if(error.message==='SCAN_TASK_ACTIVE')void showScanBlocker();throw error}
 };
 const explain=reason=>({CLEANUP_CHANNEL_CLOSED:'Chrome 暂未收到后台回应，请稍后重试。',CLEANUP_CONTEXT_INVALIDATED:'扩展已重新加载，请先刷新工作台。',CLEANUP_BACKGROUND_FAILED:'整理后台暂时无法处理请求，请查看处理记录。',ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',PREVIEW_ALREADY_USED:'这份名单已创建过任务，请查看处理结果。',RESULTS_NOT_RECORDED:'上次处理结果尚未保存，请稍后查看处理结果。',PREVIEW_BEFORE_RECHECK:'关系已补查，请根据最新状态重新预览。',PREVIEW_NOT_FOUND:'这份预览已失效，请重新预览。',TASK_RECOVERY_FAILED:'任务状态暂时无法恢复，请稍后重试。',PREVIEW_ALREADY_CONFIRMED:'这份预览已提交过，请关闭后重新预览；不会重复执行。',UPDATE_REQUIRED:'请先升级插件；本次记录已保留，可导出备份。',FEATURE_EMERGENCY_DISABLED:'此功能暂时停用；本次记录已保留，请等待恢复。',FEATURE_NOT_OPEN:'此功能当前未开放；本次记录已保留。',PROFILE_NOT_FOUND:'X 提示：此账号不存在，当前关系无法核实。',ACCOUNT_SUSPENDED:'X 提示：账号已停用，当前关系无法核实。',PROFILE_READ_TIMEOUT:'结果核验超时，请补查当前关系；不会重复取关。',PROFILE_PAGE_LOAD_TIMEOUT:'结果核验页未能及时打开，请稍后补查。',PROFILE_IDENTITY_TIMEOUT:'结果核验页未能及时提供账号信息。请确认页面加载完成，并在账号入口可见时补查。',PROFILE_TARGET_TIMEOUT:'结果核验页未能显示目标账号的关系入口，请稍后补查。',PROFILE_COMPONENT_TIMEOUT:'结果核验页的关系组件未能及时就绪，请稍后补查。',PROFILE_FIELDS_TIMEOUT:'结果核验页未能读到明确的关系数据，请稍后补查。',EXECUTION_ACCOUNT_MISMATCH:'专用执行页明确显示了另一个 X 账号，本次已停止。',RESULT_ACCOUNT_MISMATCH:'结果核验页明确显示了另一个 X 账号，本次已停止。',ACCOUNT_IDENTITY_TIMEOUT:'X 页面未能及时提供账号信息。若页面已加载，请展开侧栏或放宽窗口后继续剩余任务。',ACCOUNT_IDENTITY_CONFLICT:'X 页面中的账号身份信息存在冲突，本次已停止。',ACCOUNT_IDENTITY_SOURCE_LIMIT:'X 页面账号数据超出读取范围，本次无法完成身份核验。',ACCOUNT_IDENTITY_UNAVAILABLE:'暂时无法读取执行页账号信息，本次已停止。',FOLLOW_CONTROL_UNCONFIRMED:'未找到可确认的关注入口，已停止以避免误点其他按钮。',UNFOLLOW_CONTROL_UNCONFIRMED:'未找到可确认的取关入口，已停止以避免误点其他按钮。',CONTINUATION_UNAVAILABLE:'原任务或账号记录已变化，请查看对应结果。',NO_REMAINING_TARGETS:'剩余名单已无符合当前条件的账号，无需继续。',CONTINUATION_ALREADY_HANDLED:'这份剩余名单已有后续任务，请查看最新结果。',ACTION_PRECONDITION_CHANGED:'确认前关系信息发生变化，本次未继续提交取关。',INVALID_CLICK_SCOPE:'本次点击核验已过期或参数未通过检查，任务已停止；请先补查当前关系。',PAGE_SCOPE_CHANGED:'执行页的账号、地址、交互状态或点击有效期发生变化，任务已停止；请先核对结果。',CLICK_SCRIPT_FAILED:'页面内操作脚本未能完成，请先补查关系。',OPEN_DISPATCH_UNCONFIRMED:'打开取关窗口的回执未返回，尚不能确认本项结果；请先补查关系，不要直接重试。',CONFIRM_DISPATCH_UNCONFIRMED:'取关确认的回执未返回，请先补查关系。',ACTION_DISPATCH_UNCONFIRMED:'操作回执未能确认，请先补查关系。',ACTION_RESULT_MISSING:'未收到操作结果，请先补查关系。',ACTION_RESULT_MISMATCH:'操作回执与目标未能核对一致，请先补查。',ACTION_RESULT_STALE:'结果核验超时，请先补查当前关系。',ACTION_GUARD_UNCONFIRMED:'本次操作授权未能核验，请先补查关系。',ACCOUNT_RESTRICTED:'该账号暂时受限，无法核实关系，已跳过。',ACTION_FAILED:'结果检查结束，目标关系尚未改变。未自动重复操作。',PROFILE_VIEW_CONFLICT:'页面关系显示尚未一致，无法确认结果。',RUNNER_ALREADY_ACTIVE:'上一项操作正在收尾，请稍后再试。',CONFIRMATION_NOT_READY:'上次操作未等到 X 的取关确认框，也未核实最终关系。请先补查；这不是登录提示。',POSTCONDITION_UNCONFIRMED:'已提交操作，但尚未取得明确结果，请先补查。',CLAIM_EXPIRED:'执行核验耗时过长，已停止，请先核实结果。',EVIDENCE_EXPIRED:'关系证据已过期，已停止，请先核实结果。',CONFIRMATION_UNAVAILABLE:'执行确认暂不可用，已停止，请先核实结果。',ACTION_UNCERTAIN:'本次操作结果未能确认，请先补查。',TARGET_HANDLE_REQUIRED:'所选账号缺少有效用户名，请先更新该账号记录。',PROFILE_EVIDENCE_UNCONFIRMED:'目标主页的身份或关系信息未能核验一致，本次没有继续操作。',CLEANUP_PAGE_INTERACTION:'专用执行页发生手动操作，已停止后续任务；单纯切换标签或查看不会中断。',CLEANUP_PAGE_FOREGROUND:'这是旧版本留下的前台中断记录；当前版本允许查看执行页。请先核对这次结果。',CLEANUP_PAGE_CLOSED:'专用整理页已关闭，本次后续操作已停止。请保留执行页开启。',CLEANUP_PAGE_NAVIGATED:'专用整理页地址发生变化，本次后续操作已停止。请勿在执行页跳转或切换账号。',BROWSER_SESSION_CHANGED:'浏览器会话已变化，本次任务已停止，请重新预览确认。',ACCOUNT_CONFLICT:'X 页面显示的登录账号不一致，请确认本次使用的账号后重新识别。',IDENTITY_CONFLICT:'账号身份信息存在冲突，请重新识别后再预览。',OPEN_X_REQUIRED:'后台账号核验尚未准备完成，请重试。',X_LOGIN_REQUIRED:'X 登录已失效，请打开 X 完成登录后再试。',ACCOUNT_PAGE_TIMEOUT:'后台 X 页面未能及时就绪，请稍后重试；尚未执行关注或取关。',ACCOUNT_PAGE_CHANGED:'后台核验页已跳转，请确认登录状态后重试。',ACCOUNT_PAGE_UNAVAILABLE:'后台核验页不可用，请稍后重试。',ACCOUNT_READ_FAILED:'暂时无法读取 X 账号，请重新识别后再预览。',ACCOUNT_ID_UNVERIFIED:'账号身份尚未核验完成，请重新识别后再预览。',EXECUTION_PAGE_UNAVAILABLE:'后台执行页面未能准备完成，本次未完成操作。',EXECUTION_ERROR:'后台执行中断，本次未完成操作。',PAGE_LOAD_TIMEOUT:'X列表页面加载超时，请稍后重新预览。',ACCOUNT_MISMATCH:'当前X账号未能核验一致，请重新识别账号后再预览。',TARGET_NOT_IN_CURRENT_LIST:'所选账号不在当前读取名单中，未执行操作。',TARGET_LOAD_LIMIT:'本次未能读取到所选账号，未执行操作。',TARGET_NOT_RENDERED:'未能定位所选账号，未执行操作。',TARGET_LOCATION_TIMEOUT:'X列表数据已到达，但账号行未在限定时间内显示，未执行操作。',EXPIRED:'预览已过期，请重新生成。',STATE_CHANGED:'名单或设置已变化，请重新生成预览。',ACCOUNT_CHANGED:'当前账号已变化，请重新核对。',SCAN_TASK_ACTIVE:'请先结束当前检测任务，再确认整理。',ACCOUNT_MISMATCH:'本次账号核验未通过，尚不能确认执行账号。请稍后重新核对。',PREVIEW_EXPIRED:'预览已过期，请重新生成。',UNRESOLVED_ACTION:'名单中有上次结果待核实的账号，请先核实。',TASK_ALREADY_ACTIVE:'已有整理任务正在进行。',RECHECK_TASK_ACTIVE:'正在补查关系，请先等待完成或停止补查。',PROFILE_PAGE_NAVIGATED:'补查页地址发生变化，本次核实已停止；单纯切换标签不影响。',PROFILE_PAGE_CLOSED:'补查页已关闭，本次未能完成结果核实。',PROFILE_PAGE_TAKEN_OVER:'补查页的原绑定失效，本次未能完成结果核实。',PERMISSION_REQUIRED:'请先连接 X 并允许读取账号。'})[reason]||'未能继续：'+reason;
 function cancelPlan(){if(starting)return;const old=plan;plan=null;if(executable&&old)void request('cancel',{id:old.id}).catch(()=>{})}
 async function refreshCleanup(){
  if(!executable||!active||empty)return;const ticket=++taskTicket;
  try{const [ledger,task]=await Promise.all([request('status'),request('recheck-status')]);if(!active||ticket!==taskTicket)return;
   const tasks=ledger.tasks.filter(t=>t.accountId===state.accountId&&t.preview?.instanceId===state.instanceId);
   cleanupItems=new Map();for(const t of tasks)for(const i of t.items)cleanupItems.set(i.personId,{...i,action:t.preview?.action,taskStatus:t.status});
   taskHistory=tasks;cleanupTask=tasks.find(t=>t.id===cleanupId)??tasks.at(-1)??null;remainingIds=remainingCleanupIds(cleanupTask,tasks);uncertainCount=new Set(tasks.flatMap(t=>t.items.filter(i=>i.status==='uncertain'&&!i.recheck).map(i=>i.personId))).size;
   recheckTask=task?.accountId===state.accountId?task:null;paintCleanup();selection();if(cleanupId&&!taskFocused&&cleanupTask){taskFocused=true;q('#cleanup-progress').scrollIntoView({block:'center'});q('#cleanup-progress').focus({preventScroll:true})}if(continueCleanup&&!autoContinued&&remainingIds.length){autoContinued=true;void preview({sourceTaskId:cleanupTask.id})}
  }catch(e){if(active&&ticket===taskTicket)message(explain(e.message),true)}
 }
 function paintCleanup(){
  const box=q('#cleanup-progress');if(!box)return;q('[data-open-task-result]').hidden=!cleanupTask;box.hidden=(!cleanupTask&&!recheckTask)||(cleanupTask?.status==='running'&&cleanupId!==cleanupTask.id&&!!document.querySelector('[data-cleanup-toast-host]'));if(!cleanupTask)return;
  q('#dismiss-cleanup').hidden=!remainingIds.length||taskHistory.some(t=>t.status==='running');q('#continue-cleanup').hidden=!remainingIds.length||taskHistory.some(t=>t.status==='running');q('#continue-cleanup').textContent='继续处理剩余 '+remainingIds.length+' 人';
  q('#cleanup-task-select').innerHTML=taskHistory.map(t=>'<option value="'+esc(t.id)+'" '+(t.id===cleanupTask.id?'selected':'')+'>'+new Date(t.createdAt).toLocaleString('zh-CN',{hour12:false})+' · '+({running:'执行中',completed:'已完成',stopped:'已停止',interrupted:'已中断'})[t.status]+'</option>').join('');
  const counts={};for(const item of cleanupTask.items)counts[item.status]=(counts[item.status]||0)+1;
  const title=(cleanupTask.preview?.action==='follow-back'?{running:'正在后台回关',completed:'本次回关已结束',stopped:'回关已停止',interrupted:'回关已中断'}:{running:'正在后台整理',completed:'本次整理已结束',stopped:'整理已停止',interrupted:'整理已中断'})[cleanupTask.status]||'整理状态待核实';
  const rechecked=cleanupTask.items.filter(i=>i.status==='uncertain'&&i.recheck).length;
  const outcome=taskOutcome(cleanupTask);box.dataset.state=cleanupTask.status;
  q('#cleanup-summary').textContent=title;
  paintTaskStats(q('[data-cleanup-stats]'),outcome.stats);
  const reason=q('[data-cleanup-reason]');reason.hidden=cleanupTask.status!=='interrupted';
  reason.textContent=cleanupTask.status==='interrupted'?({LIST_SCROLL:'执行页的名单被手动滚动，后续任务已停止；请先核对本次结果。',RELATION_CONTROL:'执行页的关系按钮或确认窗口被手动操作，后续任务已停止；结果不明确的项目请先补查。'}[cleanupTask.interaction?.kind]||cleanupFailureMessage(cleanupTask)||explain(cleanupTask.errorCode||cleanupTask.reason)):'';
  disposeResultCards();disposeResultCards=paintCleanupResults(q('[data-task-result-list]'),{task:cleanupTask,account:state,filter:resultFilter,page:resultPage,onFilter:value=>{resultFilter=value;resultPage=0;paintCleanup()},onPage:value=>{resultPage=value;paintCleanup()}});
  q('.task-result-notes').hidden=!uncertainCount&&!recheckTask;
  q('#start-recheck').title='核实当前账号全部待核实结果，不重复执行关注或取关';
  q('#cleanup-recheck-note').hidden=!uncertainCount;
  const running=recheckTask?.status==='running';
  q('#start-recheck').hidden=!executable||!uncertainCount||running||cleanupTask.status==='running';
  q('#start-recheck').textContent=`核实全部待确认结果（${uncertainCount} 人）`;q('#start-recheck').disabled=recheckStarting;
  q('#stop-recheck').hidden=!running;q('#stop-recheck').disabled=recheckStopping;
  const report=recheckTask?.report;
  q('#recheck-progress').hidden=!recheckTask;
  q('#recheck-progress').dataset.state=recheckTask?.status??'idle';
  q('#recheck-progress').textContent=running?(recheckStopping?'正在停止补查…':'正在后台补查关系，可继续使用其他页面。'):
   recheckTask?`${({completed:'补查已结束',stopped:'补查已停止',interrupted:'补查已中断',failed:'补查未完成'})[recheckTask.status]||'补查状态待确认'}${report?` · 已检查 ${report.attempted} 人 · 补记 ${report.rechecked} 条结果`:''}${report?.errors?.length?' · 部分结果仍待核实':''}`:'';
  q('#stop-cleanup').hidden=cleanupTask.status!=='running';q('#stop-cleanup').disabled=false;
 }
 function showSubmittedTask(task){
  plan=null;cleanupTask=task;cleanupId=task.id;
  for(const item of task.items)cleanupItems.set(item.personId,{...item,action:task.preview?.action,taskStatus:task.status});
  if(!active)return;
  q('dialog').close();paintCleanup();
  message(task.status==='running'?'本批任务已保存，正在后台准备或执行。请保留专用执行页开启。':task.status==='completed'?'本次整理已结束，请查看处理结果。':'本次整理已停止，请查看处理结果。');
 }
 async function execute(){
  if(!plan||!executable||busy||starting)return;const selected=plan;starting=true;busy=true;selection();q('#execute-cleanup').disabled=true;q('#close-preview').disabled=true;q('#recheck').disabled=true;
  try{showSubmittedTask(await request('confirm-start',{previewId:selected.id}))}
  catch(error){
   if(!active)return;
   if(['CLEANUP_CHANNEL_CLOSED','CLEANUP_CONTEXT_INVALIDATED'].includes(error.message)){
    plan=null;
    q('#preview-status').textContent='确认回执中断，正在查询这批任务的保存记录。';
    let savedTask=null;
    try{
     const ledger=await request('status');
     savedTask=ledger.tasks.find(task=>task.previewId===selected.id&&task.accountId===selected.accountId&&task.preview?.instanceId===selected.instanceId);
    }catch{}
    if(!active)return;
    if(savedTask){showSubmittedTask(savedTask);return}
    q('#preview-status').textContent='暂时无法确认本批是否已提交。请关闭预览，先核对「处理记录」。';
   }else{
    const retryable=['SCAN_TASK_ACTIVE','RUNNER_ALREADY_ACTIVE','RECHECK_TASK_ACTIVE','TASK_RECOVERY_FAILED','UPDATE_REQUIRED','FEATURE_EMERGENCY_DISABLED','FEATURE_NOT_OPEN'].includes(error.message);
    if(!retryable)plan=null;
    q('#preview-status').textContent=explain(error.message)+(retryable?'':' 请关闭预览，核对处理结果后重新预览。');
   }
   void refreshCleanup();
  }
  finally{starting=false;busy=false;if(active){q('#execute-cleanup').disabled=!plan;q('#close-preview').disabled=false;q('#recheck').disabled=!plan;selection()}}
 }
 async function stopCleanup(){if(!cleanupTask||cleanupTask.status!=='running')return;q('#stop-cleanup').disabled=true;try{cleanupTask=await request('stop',{id:cleanupTask.id});if(active){paintCleanup();message('已停止；无法确认的操作会保留为待核实，不自动重试。')}}catch(e){if(active)message(explain(e.message),true)}finally{if(active)void refreshCleanup()}}

 async function startRecheck(){
  if(!active||!executable||recheckStarting||recheckTask?.status==='running'||!uncertainCount)return;
  recheckStarting=true;invalidate();paintCleanup();selection();
  try{const task=await request('recheck-start',{accountId:state.accountId,maxTargets:uncertainCount,durationMs:900000});if(active){recheckTask=task;message('已开始后台补查，只核实关系，不会再次关注或取关。')}}
  catch(e){if(active)message(explain(e.message),true)}finally{recheckStarting=false;if(active){paintCleanup();selection();void refreshCleanup()}}
 }
 async function stopRecheck(){
  if(!active||recheckTask?.status!=='running'||recheckStopping)return;recheckStopping=true;paintCleanup();
  try{await request('recheck-stop',{id:recheckTask.id});if(active)message('正在停止补查，已保存的结果会保留。')}
  catch(e){if(active)message(explain(e.message),true)}finally{recheckStopping=false;if(active)void refreshCleanup()}
 }

 const q=s=>root.querySelector(s);
 function flush(){
  if(!active||!pending||busy||draftInvalid)return;
  if(pending.instanceId===state.instanceId&&pending.revision<=state.revision){pending=null;return}
  const focused=root.ownerDocument.activeElement;
  if(root.contains(focused)&&focused?.matches('input,select,textarea'))return;
  state=pending;pending=null;invalidate({preserveSelection:true});render();void loadOrder();
 }
 async function sync(){
  if(empty||!active)return;
  const ticket=++readTicket;
  try{
   const latest=await db.get(account.accountId);
   if(!active||ticket!==readTicket||!latest||latest.accountId!==state.accountId)return;
   if(latest.instanceId===state.instanceId&&latest.revision<=state.revision){pending=null;return;}
   pending=latest;invalidate({preserveSelection:true});selection();
   if(q('dialog')?.open)q('dialog').close();
   flush();
  }catch{if(active&&ticket===readTicket)message('本机记录刷新失败，已有记录仍保留。',true)}
 }
 let syncTimer=null;
 const scheduleSync=()=>{if(syncTimer||document.hidden)return;syncTimer=setTimeout(()=>{syncTimer=null;if(active&&!document.hidden)void sync()},500)};
 const onVisible=()=>{clearTimeout(syncTimer);syncTimer=null;if(!document.hidden)void sync()};
 document.addEventListener('visibilitychange',onVisible);
 const taskChanged=(changes,area)=>{if(area!=='local')return;if(changes['blue-friends:cleanup-tasks:v1']||changes['blue-friends:cleanup-recheck-task:v1'])void refreshCleanup();if(changedAccountIds(changes).has(account?.accountId))scheduleSync()};
 const onFocus=()=>{if(!document.hidden){clearTimeout(syncTimer);syncTimer=null;void sync()}},onBlur=()=>queueMicrotask(flush);
 api?.storage?.onChanged?.addListener(taskChanged);window.addEventListener('focus',onFocus);root.addEventListener('focusout',onBlur);

 function invalidate({preserveSelection=false}={}){cancelPlan();if(!preserveSelection){chosen.clear();page=0}q('dialog')?.close()}
 function render(){
  autoCheck?.dispose();autoCheck=null;
  disposeCards();disposeResultCards();disposePreviewCards();stickyObserver?.disconnect();
  root.querySelectorAll('[data-profile-avatar]').forEach(clearAvatar);
  if(!active)return;draftInvalid=false;
  if(metric)allowedIds=new Set(statisticPersonIds(state,metric,clock()));
  const p={...state.preferences,kind:viewKind},now=clock(),followBack=scope==='incoming',actionLabel=followBack?'回关':'取关',ids=(followBack?selectFollowBackCandidates(state):selectManagedUnfollowCandidates(state,clock())).filter(id=>!allowedIds||allowedIds.has(id)),eligible=new Set(ids);
  root.ownerDocument.documentElement.dataset.motion=p.motion?'on':'off';
  chosen=new Set([...chosen].filter(id=>eligible.has(id)));
  const unavailableReason=v=>{if(v.cleanupUnfollowedAt&&v.relation==='unknown')return '已取关，无需重复处理';if(v.relation==='unknown'&&v.accountStatus)return v.accountStatus==='restricted'?'账号暂时受限，稍后更新检测':'关系暂时无法读取，稍后更新检测';if(confirmedLabel(v)&&v.relation!=='unknown')return '';if(followBack)return '尚无明确粉丝关系，请检测关注我的人';if(state.favorites.includes(v.id))return '特别关注保护中';if(isRecentProtected(state,v,clock())&&v.relation==='outgoing')return recentProtectionUntil(v)===null?'记录时间未知，暂受保护':'保护期内';if(v.relation==='unknown')return '关系待核实，请更新检测';if(v.relation==='mutual')return '双方互关，当前清理条件不包含';if(v.relation==='incoming')return '我未回关对方，不能执行取关';const at=p.kind==='lost'?v.lostAt:v.firstObservedFollowingAt??v.firstRecordedAt;return '证据或筛选条件不满足，请更新检测或调整条件';};
  const allRows=(scope==='all'?Object.values(state.people).filter(v=>(v.name+' '+v.handle).toLowerCase().includes(query.toLowerCase())).map(v=>({...v,queryObservedAt:v.relationObservedAt})):journalRows(state,{...p,favorite:scope==='favorite',incoming:followBack,query},now)).filter(person=>!allowedIds||allowedIds.has(person.id)).sort((a,b)=>(listOrder.get(a.id)??Infinity)-(listOrder.get(b.id)??Infinity)),pages=Math.max(1,Math.ceil(allRows.length/pageSize));page=Math.min(page,pages-1);const rows=allRows.slice(page*pageSize,(page+1)*pageSize);
  const showBatch=scope==='candidates'||scope==='all';
  filteredUnfollowIds=showBatch?allRows.filter(person=>eligible.has(person.id)).map(person=>person.id):[];
  root.innerHTML=`<div class="page-head" ${embedded?'hidden':''}><div><div class="eyebrow">YOUR RELATIONSHIP JOURNAL</div><h1 data-copy="查看关系并管理关注名单">查看关系并管理关注名单</h1><p class="sub">时间表示检测时间。关系来自本机观察记录。</p></div><span class="save-status">${empty?'尚无本机账号':'设置自动保存到本机'}</span></div><section class="panel relations"><div class="relation-heading"><div class="relation-heading-title"><h2>${metric?`${esc(METRIC_LABELS[metric])} · ${allowedIds.size} 人`:embedded?'本次检测名单':'关系手帐'}</h2>${!empty&&!state.latestComplete?'<span class="relation-partial" tabindex="0" title="本次仅检测了部分账号，名单不代表全部关注关系。未覆盖的账号保留原记录。">部分检测 ⓘ</span>':''}</div><div class="relation-heading-actions">${metric?`<a class="text-link" href="#relations?account=${state.accountId}">查看全部关系</a>`:''}<button class="btn secondary" data-open-task-result hidden><i data-lucide="history"></i>处理记录</button></div></div>
   <div class="toolbar"><div class="segments">${[...(allowedIds?[['all',metric?'全部记录':'本次全部']]:[]),['pending','对方未回关我'],['incoming','我未回关对方'],['lost','曾互关，现已取关我'],['favorite','特别关注']].map(([key,title])=>`<button data-kind="${key}" ${key==='lost'?'title="曾记录双方互关，后检测到对方取消关注。你已取关的账号也保留在此；不代表实际取关时间或先后顺序。"':''} class="${(scope==='candidates'?key===p.kind:key===scope)?'active':''}" aria-pressed="${scope==='candidates'?key===p.kind:key===scope}">${copyMarkup(title)}</button>`).join('')}</div><label class="search"><i data-lucide="search"></i><input id="relation-search" placeholder="搜索账号" aria-label="搜索账号" value="${esc(query)}"></label></div>
   <select id="kind" hidden aria-label="整理对象"><option value="pending" ${p.kind==='pending'?'selected':''}>对方未回关我</option><option value="lost" ${p.kind==='lost'?'selected':''}>曾互关，现已取关我</option></select>
   <div class="relation-filter-row" ${scope==='favorite'?'hidden':''}><div class="filters relation-period" ${scope==='all'||scope==='favorite'?'hidden':''}><span class="muted">${helpMarkup("按首次记录或检测变化时间筛选，不是实际关注时间","查询时段")}</span><div class="segments">${[[1,'1 天'],[3,'3 天'],[7,'7 天'],['all','全部'],['custom','自定义']].map(([key,title])=>`<button data-days="${key}" class="${String(p.days)===String(key)?'active':''}" aria-pressed="${String(p.days)===String(key)}">${copyMarkup(title)}</button>`).join('')}</div><select id="days" hidden aria-label="观察时段">${[1,3,7].map(n=>`<option value="${n}" ${p.days===n?'selected':''}>最近 ${n} 天</option>`).join('')}<option value="all" ${p.days==='all'?'selected':''}>全部记录</option><option value="custom" ${p.days==='custom'?'selected':''}>自定义时段</option></select></div>
   <div class="relation-filter-options" aria-label="名单筛选与保护"><label class="relation-filter-field" ${scope==='all'||scope==='favorite'?'hidden':''}><input id="blue" type="checkbox" ${p.blueOnly?'checked':''}>${helpMarkup("仅显示上次记录为蓝 V 的账号","只看蓝 V")}</label><label class="relation-filter-field" ${scope==='all'||scope==='favorite'?'hidden':''}><input id="unverified" type="checkbox" ${p.unverifiedOnly?'checked':''}>${helpMarkup("只显示已记录为未认证的账号；黄 V、灰 V 和认证状态未知的账号不包含在内。","只看未认证")}</label><label class="relation-filter-field" ${followBack?'hidden':''}><input id="protect-recent" type="checkbox" ${isRecentProtectionEnabled(state)?'checked':''}>${helpMarkup("按本机首次记录或互关变化计时，不是实际关注时间。保护中的账号仍显示，但不进入单独或批量取关。特别关注始终受保护。",`保护近 ${RECENT_PROTECTION_HOURS} 小时记录`)}</label></div></div>
   ${p.days==='custom'&&scope!=='all'&&scope!=='favorite'?`<div class="custom-range"><label>起始时间<input id="from" type="datetime-local" value="${inputTime(p.from)}"></label><label>结束时间<input id="to" type="datetime-local" value="${inputTime(p.to)}"></label><span id="range-error" role="status"></span></div>`:''}
   ${empty?`<p class="notice">这里还没有关系记录。首次使用可连接 X 并检测。升级后变空，请在 Chrome 原个人资料中核对扩展 ID <code>${esc(api?.runtime?.id || '')}</code>。已有关系备份可在<a href="#backup">备份与恢复</a>中预览。</p>`:''}
   <div class="list-heading"><small>${allRows.length} 个账号</small><label class="page-size-label">每页 <select id="relation-page-size" aria-label="每页显示人数">${[30,100,200,500].map(n=>`<option value="${n}" ${pageSize===n?'selected':''}>${n} 人</option>`).join('')}</select></label></div>
   <div data-action-sentinel aria-hidden="true"></div><div class="relation-actions" role="toolbar" aria-label="名单批量操作"><div class="selection-summary"><span data-selection-top role="status"></span><button id="selection-clear" class="text-link" hidden>清空选择</button></div><div class="relation-action-buttons">
    <button class="btn" data-preview-selected>预览并批量${actionLabel}</button>
    <div class="relation-batch" role="group" aria-label="分批取关" ${showBatch?'':'hidden'}>
     <label>每批取关 <select id="unfollow-batch-size" aria-label="每批取关人数">${UNFOLLOW_BATCH_SIZES.map(size=>`<option value="${size}" ${batchSize===size?'selected':''}>${size} 人</option>`).join('')}</select></label>
     <button type="button" class="btn secondary" data-preview-batch>预览本批</button>
    </div>
    <span class="help-label" data-tooltip="跨分页处理当前名单，不受搜索、时段或蓝 V 筛选影响；排除特别关注、保护期内及待核实账号。点击后先预览确认。" ${followBack?'hidden':''}><button class="btn secondary" data-preview-all ${followBack?'hidden':''}>全部取关未回关</button><span class="help-trigger" tabindex="0" role="img" aria-label="说明">ⓘ</span></span><button class="btn secondary" data-stop-current hidden>停止任务</button></div></div>

   <div class="table table-wrap"><table><thead><tr><th><input id="select-all" aria-label="选择本页可${actionLabel}的账号" type="checkbox" ${rows.some(v=>eligible.has(v.id))?'':'disabled'}></th><th>账号</th><th>关系状态</th><th>${scope==='all'?'最近关系记录':'首次观察 / 变化'}</th><th>特别关注</th><th>操作</th></tr></thead><tbody>${rows.map(v=>`<tr data-person-row="${v.id}"><td>${eligible.has(v.id)?`<input data-select="${v.id}" type="checkbox" aria-label="选择 ${esc(v.name||v.handle||v.id)}" ${chosen.has(v.id)?'checked':''}>`:`<input type="checkbox" disabled aria-label="${esc(unavailableReason(v))}" title="${esc(unavailableReason(v))}">`}</td><td>${profileMarkup(v)}</td><td><span class="relation-label pill" title="${esc(v.lastKnownRelation?`上次明确记录：${({mutual:'双方互关',outgoing:'对方未回关我',incoming:'我未回关对方',none:'无关注关系'})[v.lastKnownRelation.relation]||'未知'} · ${stamp(v.lastKnownRelation.observedAt)}；不代表当前状态`:v.accountStatus==='restricted'?'X 提示账号受限；关系以本次取得的明确字段为准':'')}">${copyMarkup(confirmedLabel(v)||journalLabel(state,v))}${v.accountStatus==='restricted'&&v.relation!=='unknown'?' · 暂时受限':''}</span></td><td><small>${stamp(v.queryObservedAt)}</small></td><td><button data-favorite="${v.id}" aria-pressed="${state.favorites.includes(v.id)}" aria-label="${state.favorites.includes(v.id)?'取消':'加入'}特别关注：${esc(v.name||v.handle||v.id)}" class="star ${state.favorites.includes(v.id)?'on':''}"><i data-lucide="star"></i></button></td><td>${eligible.has(v.id)?`<button class="btn secondary" data-single="${v.id}">${actionLabel}</button>`:`<span class="muted" data-row-unavailable="${v.id}">${esc(unavailableReason(v))}</span>`}<span class="row-operation-status" data-row-status="${v.id}" role="status"></span></td></tr>`).join('')}</tbody></table></div>
   ${!rows.length?(metric?'<div class="empty"><h3>当前分类中没有符合条件的账号</h3><p class="muted">可清空搜索或查看全部关系。</p></div>':'<div class="empty"><h3>这个时段，还没有符合条件的记录</h3><p class="muted">可以调整查询时段、关系类别或认证筛选；较早的记录仍然保留。</p></div>'):''}
   <div class="history-pagination"><button id="journal-prev" class="btn secondary" ${page===0?'disabled':''}>上一页</button><span>第 ${page+1} / ${pages} 页 · 每页 ${pageSize} 人</span><button id="journal-next" class="btn secondary" ${page+1>=pages?'disabled':''}>下一页</button></div>
   <div class="selection-bar bulkbar"><span id="selection-count"></span><button id="preview" class="btn secondary"><i data-lucide="list-checks"></i>预览并批量${actionLabel}</button></div>
   <section id="cleanup-progress" class="task-result-card" tabindex="-1" hidden><div class="task-result-heading"><div><small>本次操作</small><h3 id="cleanup-summary"></h3></div><label>整理记录 <select id="cleanup-task-select" aria-label="选择整理记录"></select></label></div><div class="task-stats" data-cleanup-stats></div><p data-cleanup-reason class="task-result-reason" hidden></p><div class="task-result-actions"><button id="continue-cleanup" class="btn" hidden>继续处理剩余</button><button id="start-recheck" class="btn secondary" hidden>补查待核实</button><button id="stop-recheck" class="btn secondary" hidden>停止补查</button><button id="stop-cleanup" class="btn secondary">停止整理</button><button id="dismiss-cleanup" class="text-link" hidden>不再处理剩余</button></div><div data-task-result-list></div><details class="task-result-notes"><summary>核实说明与进度</summary><p id="cleanup-recheck-note" class="muted" hidden>补查只核实待确认的结果，不会重复关注或取关。</p><p id="recheck-progress" class="muted" role="status" hidden></p></details></section><p class="muted">${executable?'确认后在后台逐人复核，只处理所选名单；特别关注始终保护。':'当前仅生成本机预览，不执行取关。'}</p></section>
   <section class="panel settings-block"><h3>顺手一点，也有趣一点</h3><div data-auto-check></div><label class="toggle-line"><span>轻量趣味动效 <small class="muted">· 同时遵循系统减少动态效果设置</small></span><input id="motion" type="checkbox" ${p.motion?'checked':''}></label><label class="toggle-line"><span>插件内成长提示 <small class="muted">· 提醒规则尚待确定，暂未启用</small></span><input type="checkbox" disabled aria-label="插件内成长提示尚未启用"></label></section>
   <dialog id="cleanup-preview"><h2><span data-copy="确认本次清理名单">确认本次清理名单</span></h2><div id="preview-body"></div><p class="notice">${executable?`${followBack?'确认后会关注已关注你、但你尚未关注的所选账号。':'确认后会取消关注符合条件的所选账号。'}执行前逐人复核，遇到无法确认的结果会停止；可随时停止后续处理。`:'这里只生成本机预览，不会进行取关。'}</p><div class="toolbar"><button id="execute-cleanup" class="btn" ${executable?'':'hidden'}>确认并开始${actionLabel}</button><button id="recheck">重新核对本机状态</button><button id="close-preview">关闭预览</button></div><p id="preview-status" role="status"></p></dialog>`;
  q('[data-open-task-result]').onclick=()=>{cleanupId=cleanupTask?.id;paintCleanup();q('#cleanup-progress').scrollIntoView({block:'center',behavior:'smooth'});q('#cleanup-progress').focus({preventScroll:true})};
  q('#kind').onchange=e=>{if(!['pending','lost'].includes(e.target.value))return;viewKind=e.target.value;scope='candidates';page=0;try{localStorage.setItem(viewKey,viewKind)}catch{message('分类已切换，但暂时无法记住浏览位置。',true)}render()};
  q('#days').onchange=e=>{const days=['custom','all'].includes(e.target.value)?e.target.value:Number(e.target.value);const patch={days};if(days==='custom')Object.assign(patch,{from:p.from??Math.max(0,Math.floor((clock()-7*DAY)/60000)*60000),to:p.to??Math.floor(clock()/60000)*60000});save(a=>setPreferences(a,patch,clock()),{silent:true})};
  root.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{feedback.clear();invalidate({preserveSelection:true});if(['favorite','incoming','all'].includes(button.dataset.kind)){scope=button.dataset.kind;page=0;render()}else{q('#kind').value=button.dataset.kind;q('#kind').dispatchEvent(new Event('change'))}});
  root.querySelectorAll('[data-days]').forEach(button=>button.onclick=()=>{q('#days').value=button.dataset.days;q('#days').dispatchEvent(new Event('change'))});
  q('#relation-search').oninput=e=>{query=e.target.value;page=0;const cursor=e.target.selectionStart;render();q('#relation-search').focus();q('#relation-search').setSelectionRange(cursor,cursor)};
  q('#protect-recent').onchange=e=>{const protectRecent=e.target.checked;save(a=>setPreferences(a,{protectRecent},clock()),{silent:true})};
  q('#motion').onchange=e=>{const motion=e.target.checked;save(a=>setPreferences(a,{motion},clock()),{anchorSelector:'#motion'})};
  q('#unverified').onchange=e=>{const unverifiedOnly=e.target.checked;if(unverifiedOnly)q('#blue').checked=false;save(a=>setPreferences(a,{unverifiedOnly},clock()),{anchorSelector:'#unverified',silent:true})};
  q('#blue').onchange=e=>{const blueOnly=e.target.checked;if(blueOnly)q('#unverified').checked=false;save(a=>setPreferences(a,{blueOnly},clock()),{anchorSelector:'#blue',silent:true})};
  if(p.days==='custom'&&scope!=='all'&&scope!=='favorite')for(const id of ['from','to'])q('#'+id).onchange=()=>{const from=new Date(q('#from').value).getTime(),to=new Date(q('#to').value).getTime();if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>to||to>clock()){draftInvalid=true;invalidate();selection();q('#range-error').textContent='尚未保存：请填写有效时段，结束时间不能晚于现在。';return}save(a=>setPreferences(a,{days:'custom',from,to},clock()),{silent:true})};
  root.querySelectorAll('[data-favorite]').forEach(b=>b.onclick=()=>{const id=b.dataset.favorite,enabled=!state.favorites.includes(id);save(a=>setFavorite(a,id,enabled),{preserveSelection:true,anchorSelector:`[data-favorite="${id}"]`})});
  root.querySelectorAll('[data-select]').forEach(el=>el.onchange=()=>{el.checked?chosen.add(el.dataset.select):chosen.delete(el.dataset.select);selection()});
  q('#select-all').onchange=e=>{for(const v of rows)if(eligible.has(v.id)&&!root.querySelector(`[data-select="${v.id}"]`)?.disabled){e.target.checked?chosen.add(v.id):chosen.delete(v.id)}render()};
  q('#journal-prev').onclick=()=>{page--;render()};q('#journal-next').onclick=()=>{page++;render()};q('#selection-clear').onclick=()=>{chosen.clear();render()};
  root.querySelectorAll('[data-single]').forEach(b=>b.onclick=()=>{if(busy||cleanupTask?.status==='running'||recheckTask?.status==='running')return;chosen=new Set([b.dataset.single]);selection();void preview()});
  q('#preview').onclick=()=>preview();q('[data-preview-selected]').onclick=()=>preview();q('[data-preview-all]').onclick=()=>preview({allUnreturned:true});q('[data-stop-current]').onclick=stopCleanup;
  q('#unfollow-batch-size').onchange=e=>{
   const size=Number(e.target.value);
   if(UNFOLLOW_BATCH_SIZES.includes(size)){batchSize=size;selection()}
  };
  q('[data-preview-batch]').onclick=()=>preview({batch:true});
  q('#relation-page-size').onchange=e=>{const size=Number(e.target.value);if(![30,100,200,500].includes(size))return;pageSize=size;page=0;try{localStorage.setItem('blue-friends:relation-page-size',String(size))}catch{message('每页数量已调整，但暂时无法保存设置。',true)}render()};
  if(typeof IntersectionObserver==='function'){stickyObserver=new IntersectionObserver(entries=>{if(active)q('.relation-actions')?.classList.toggle('is-floating',entries[0].boundingClientRect.top<12)},{rootMargin:'-12px 0px 0px 0px',threshold:0});stickyObserver.observe(q('[data-action-sentinel]'))}

  q('#close-preview').onclick=()=>{cancelPlan();q('dialog').close()};q('dialog').onclose=cancelPlan;q('dialog').oncancel=e=>{if(starting)e.preventDefault()};q('#recheck').onclick=recheck;q('#execute-cleanup').onclick=execute;q('#stop-cleanup').onclick=stopCleanup;q('#dismiss-cleanup').onclick=async()=>{if(!globalThis.confirm('不再继续这次未执行的名单？历史和待核实结果仍然保留。'))return;try{await request('dismiss',{id:cleanupTask.id,accountId:state.accountId});await refreshCleanup()}catch(e){message(explain(e.message),true)}};q('#continue-cleanup').onclick=()=>preview({sourceTaskId:cleanupTask.id});q('#cleanup-task-select').onchange=e=>{cleanupId=e.target.value;resultFilter='all';resultPage=0;void refreshCleanup()};q('#start-recheck').onclick=startRecheck;q('#stop-recheck').onclick=stopRecheck;paintCleanup();
  if(releaseFeatures.automaticChecks)autoCheck=mountAutoCheck(root.querySelector('[data-auto-check]'),{accountId:state.accountId,api});
  disposeCards=mountProfileCards(q('.table-wrap'),state.people);
  globalThis.lucide?.createIcons();selection();
  clearTimeout(protectionTimer);
  if(isRecentProtectionEnabled(state)){const expiries=Object.values(state.people).map(recentProtectionUntil).filter(t=>t>now);if(expiries.length){const refresh=()=>{if(!active)return;if(busy||plan||draftInvalid){protectionTimer=setTimeout(refresh,1000);return}render()};protectionTimer=setTimeout(refresh,Math.min(2147483647,Math.max(1,Math.min(...expiries)-now)))}}

 }
 function selection(){
  const locked=busy||starting||!!pending||recheckStarting||cleanupTask?.status==='running'||recheckTask?.status==='running';
  const batchCount=batchTargets().length;
  const batchDisabled=locked||draftInvalid||!batchCount;
  q('#unfollow-batch-size').disabled=batchDisabled;
  const batchButton=q('[data-preview-batch]');
  batchButton.disabled=batchDisabled;
  batchButton.textContent=`预览本批（${batchCount} 人）`;

  for(const id of chosen)if(blocked(id))chosen.delete(id);
  root.querySelectorAll('[data-row-status]').forEach(el=>{const i=currentItem(el.dataset.rowStatus);el.textContent=starting&&plan?.ids.includes(el.dataset.rowStatus)?'正在提交任务…':!i?'':i.recheck?(i.recheck.following?'已核实 · 当前仍在关注':'已核实 · 当前未关注'):({queued:i.taskStatus==='running'?'已提交 · 等待执行':'未执行',inflight:i.phase==='rechecking-result'?'正在自动复核结果 · 不会重复取关':i.phase==='verifying-result'?'已提交 · 正在核对结果…':'正在核验并执行…',succeeded:i.action==='follow-back'?'已回关':'已取关',uncertain:'结果待核实 · 请先补查',skipped:relationSkipLabel(i)||(i.reason==='ACCOUNT_RESTRICTED'?'已跳过 · 账号暂时受限':i.reason==='PROFILE_NOT_FOUND'?'已跳过 · X 提示：此账号不存在':i.reason==='ACCOUNT_SUSPENDED'?'已跳过 · X 提示：账号已停用':'已跳过 · 关系不符合'),cancelled:'未执行 · 可重新预览',failed:i.action==='follow-back'?'当前仍未关注 · 未自动重试':'当前仍在关注 · 未自动重试'})[i.status]||''});
  root.querySelectorAll('[data-person-row]').forEach(row=>{const v=state.people[row.dataset.personRow];if(!v)return;row.querySelector('.relation-label').textContent=confirmedLabel(v)||journalLabel(state,v);if(confirmedLabel(v)){const reason=row.querySelector('[data-row-unavailable]');if(reason)reason.textContent=''}});
  root.querySelectorAll('[data-select]').forEach(el=>{el.disabled=!!blocked(el.dataset.select);el.checked=chosen.has(el.dataset.select)});
  root.querySelectorAll('[data-single]').forEach(el=>{el.disabled=locked||!!blocked(el.dataset.single);el.title=locked?'当前任务进行中，完成后可操作下一位':'';const i=currentItem(el.dataset.single);el.textContent=blocked(el.dataset.single)?(i.status==='succeeded'?(i.action==='follow-back'?'已回关':'已取关'):i.status==='uncertain'?'待核实':'处理中…'):locked?'请稍候':scope==='incoming'?'回关':'取关'});
  root.querySelectorAll('[data-protection]').forEach(el=>el.textContent=chosen.has(el.dataset.protection)?'已选入预览':'未选入清理');q('#selection-count').textContent=`已选 ${chosen.size} 人（含其他页）· 全选仅作用于本页 · ${scope==='incoming'?'回关不受取关等待期限制':'特别关注始终排除'}`;q('#preview').disabled=busy||!!pending||draftInvalid||!chosen.size||cleanupTask?.status==='running'||recheckStarting||recheckTask?.status==='running';q('[data-preview-selected]').disabled=q('#preview').disabled;q('#selection-clear').hidden=!chosen.size;q('[data-selection-top]').textContent=`已选 ${chosen.size} 人`;const all=allUnreturned();q('[data-preview-all]').disabled=locked||draftInvalid||!all.length;q('[data-preview-all]').textContent=`全部取关未回关（${all.length}）`;q('[data-stop-current]').hidden=cleanupTask?.status!=='running';const boxes=[...root.querySelectorAll('[data-select]')].filter(el=>!el.disabled);q('#select-all').disabled=!boxes.length;q('#select-all').checked=boxes.length>0&&boxes.every(el=>chosen.has(el.dataset.select));q('#select-all').indeterminate=boxes.some(el=>chosen.has(el.dataset.select))&&!q('#select-all').checked}
 async function save(fn,{preserveSelection=false,anchorSelector=null,silent=false}={}){
  const focused=root.ownerDocument.activeElement;
  const selector=anchorSelector??(focused?.dataset.favorite?`[data-favorite="${focused.dataset.favorite}"]`:focused?.dataset.days?`[data-days="${focused.dataset.days}"]`:focused?.dataset.kind?`[data-kind="${focused.dataset.kind}"]`:focused?.id?'#'+focused.id:null);
  const anchor=()=>{const control=selector&&q(selector);return control??q('.relation-filter-options')};
  const notify=(text,error=false,pending=false)=>feedback.show(text,error,{anchor,pending});
  if(empty){state=fn(state);invalidate();render();if(!silent)message('当前仅浏览筛选，未保存账号或设置。');return}
  if(!active||busy)return;busy=true;invalidate({preserveSelection});root.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);feedback.clear();if(!silent)notify('保存中…',false,true);
  let failure=null;
  try{const saved=await db.mutate(account.accountId,fn);if(active)state=saved;
   if(api?.storage?.local?.set)void api.storage.local.set({'blue-friends:favorites-changed':{accountId:saved.accountId,revision:saved.revision,nonce:crypto.randomUUID()}}).catch(()=>{})}catch(e){failure='未保存，保留原设置。请重试：'+e.message}finally{busy=false;if(active){render();if(failure||!silent)notify(failure??'✓ 已保存',!!failure);if(pending)void sync()}}
 }
 async function preview({allUnreturned:allMode=false,sourceTaskId=null,batch=false,auditDraft=null}={}){
  if(!active||busy||draftInvalid||cleanupTask?.status==='running'||recheckTask?.status==='running'){
   if(active && auditDraft)message('请等当前关系任务结束，再返回关注体检生成预览。',true);
   return;
  }
  if(batch&&(pending||recheckStarting))return;
  const followBack=sourceTaskId?cleanupTask.preview?.action==='follow-back':scope==='incoming';
  const batchLimit=batch?batchSize:null;
  const action=sourceTaskId?(cleanupTask.preview.action??'unfollow-selected'):auditDraft?'audit-unfollow':followBack?'follow-back':'unfollow-selected';
  const ids=auditDraft?auditDraft.rows.map(r=>r.id):sourceTaskId?remainingIds:batch?batchTargets():allMode?allUnreturned():[...chosen];if(!ids.length)return;busy=true;selection();
  try{const latest=await db.get(account.accountId);if(!active)return;if(!latest||latest.instanceId!==state.instanceId||latest.revision!==state.revision&&!sourceTaskId){if(latest)state=latest;invalidate();render();message('记录已经变化，请重新选择后预览。',true);return}
   const prepared=executable?await request('preview',{accountId:state.accountId,selectedIds:ids,...(sourceTaskId?{sourceTaskId}:{}),action}):createDirectedPreview(latest,ids,clock(),crypto.randomUUID(),action);if(!active){if(executable)void request('cancel',{id:prepared.id}).catch(()=>{});return}plan=prepared;q('#execute-cleanup').textContent='确认并开始'+(followBack?'回关':'取关');q('#cleanup-preview>.notice').textContent=followBack?'确认后关注所选账号，执行前逐人复核，可随时停止后续处理。':'确认后取消关注所选账号，执行前逐人复核，可随时停止后续处理。';q('#execute-cleanup').disabled=false;
   const batchNote=batch?`<p class="notice">按当前筛选和列表顺序选取，本批最多 ${batchLimit} 人，范围含其他页。</p>`:'';
   const mutual=new Set(plan.mutualIds);
   const reviewNote=plan.action==='audit-unfollow'?`<p class="notice">关注体检 · 已选 ${plan.ids.length} 人，其中 ${mutual.size} 人与你互关。确认后也会取关名单中标注「互关」的账号。</p>`:'';
   const reasons=new Map(auditDraft?.rows.map(r=>[r.id,r.reasons.join('、')])??[]);
   q('#preview-body').innerHTML=`<p>账号 ID ${plan.accountId} · 共 ${plan.ids.length} 人</p>${reviewNote}${batchNote}${sourceTaskId?'<p class="notice">只继续原任务中未执行且仍符合条件的账号；已成功、已跳过、待核实及特别关注不会重复提交。</p>':''}${allMode?`<p class="notice">${metric?'范围：当前分类名单':allowedIds?'范围：本次检测名单':'范围：全部本机记录'}，跨所有分页，不受搜索、时段或蓝 V 筛选影响。已排除特别关注、保护期内、互关、未知关系及待核实结果；尚未检测的账号不在本次范围内。</p>`:''}<p class="muted">${followBack?'对方已关注我，我尚未关注对方':'按当前保护设置核对所选账号；特别关注始终排除'} · 请在五分钟内确认开始</p><ul class="preview-people">${plan.ids.map(id=>`<li>${profileMarkup(latest.people[id])}${mutual.has(id)?'<b>互关</b>':''}${reasons.get(id)?'<small>'+esc(reasons.get(id))+'</small>':''}</li>`).join('')}</ul>`;disposePreviewCards();disposePreviewCards=mountProfileCards(q('#preview-body'),latest.people);q('#preview-status').textContent='本机候选核对通过；尚未核验真实 X 状态。';q('#recheck').disabled=false;q('dialog').showModal();
  }catch(e){if(active&&e.message!=='SCAN_TASK_ACTIVE')message('无法生成预览：'+explain(e.message),true)}finally{busy=false;if(active)selection()}
 }
 async function recheck(){const checking=plan;if(!checking||!active)return;q('#recheck').disabled=true;try{const latest=await db.get(account.accountId);if(!active||plan!==checking)return;const result=latest?checkPreview(latest,checking,account.accountId,clock()):{ok:false};q('#preview-status').textContent=result.ok?'本机候选仍然有效；真实 X 状态尚未复核。':'预览已失效，请关闭并重新生成。';if(!result.ok){cancelPlan();q('#execute-cleanup').disabled=true}}catch(e){if(active&&plan===checking){cancelPlan();q('#execute-cleanup').disabled=true;q('#preview-status').textContent='无法核对本机记录，请关闭后重试。'}}finally{if(active&&q('#recheck'))q('#recheck').disabled=!plan}}
 render();void loadOrder();void refreshCleanup();return {sync,previewAudit:draft=>preview({auditDraft:draft}),dispose(){clearTimeout(syncTimer);document.removeEventListener('visibilitychange',onVisible);orderCache.clear();clearTimeout(protectionTimer);feedback.dispose();stickyObserver?.disconnect();autoCheck?.dispose();orderTicket++;disposeCards();disposeResultCards();disposePreviewCards();root.querySelectorAll('[data-profile-avatar]').forEach(clearAvatar);active=false;readTicket++;pending=null;api?.storage?.onChanged?.removeListener(taskChanged);window.removeEventListener('focus',onFocus);root.removeEventListener('focusout',onBlur);invalidate()},getAccount:()=>empty?null:state};
}
