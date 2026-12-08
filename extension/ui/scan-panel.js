import {mountConnectionDiagnostic} from './connection-diagnostic.js';
import {accountReadDeadline} from '../src/extension/account-session.js';
import {scanResumeBlockReason} from '../src/core/scan-resume.js';
import {scanFailureMessage} from '../src/core/scan-failure.js';
import {cachedDisplayProfile,canDisplayCachedProfile} from './account-display.js';
import {createCompletionLayout,createScanLayout} from './scan-completion.js';
import {openConnectionPage} from './connection.js';
import {paintVerification} from './x-verification.js';
import {paintAvatar,clearAvatar} from './avatar.js';
import {firstRecordedIndex} from '../src/core/journal.js';
import {createScanEstimate,scanEstimateText} from '../src/core/scan-estimate.js';
import {openDatabase} from '../src/storage/database.js';
async function loadSavedHistory(accountId){const db=await openDatabase();try{return await db.reconcileScanAccount(accountId)}finally{db.close()}}
const key='blue-friends:scan-task:v1',prefsKey='blue-friends:scan-ui:v1';
const titles={running:'正在后台检测',paused:'检测已暂停',interrupted:'检测已中断',completed:'本次范围检测完成',stopped:'已停止，记录已保留'};
const reasons={UPDATE_REQUIRED:'请先升级插件；本次记录已保留，可导出备份。',FEATURE_EMERGENCY_DISABLED:'此功能暂时停用；本次记录已保留，请等待恢复。',FEATURE_NOT_OPEN:'此功能当前未开放；本次记录已保留。',USER_INTERACTION:'你正在操作专用检测页，已暂停以免干扰；记录已保留，可点击继续。',TAB_FOREGROUND:'这是旧版本留下的暂停记录，可点击继续；当前版本允许查看检测页。',TARGETS_NOT_COVERED:'列表读取结束，仍有目标未覆盖，不能据此判断取关。',ACCOUNT_CHANGED:'登录账号发生变化，请重新确认账号。',PAGE_ERROR:'页面尚未就绪或读取中断，可稍后继续。',TAB_TAKEN_OVER:'检测页地址发生变化或原页面绑定已失效，任务已暂停；已读取记录保留。',TAB_CLOSED:'检测页面已关闭。',READ_BUDGET_EXHAUSTED:'本次读取额度已用完，已保留实际覆盖记录。',NO_PROGRESS:'暂未读到新账号，已暂停等待。',WORKER_RESTARTED:'后台已重启，请确认后继续。'};
export function mountScanPanel(root,{api=globalThis.chrome,onResults=()=>{},loadHistory=loadSavedHistory,clock=Date.now,compact=false,hideIdentity=false,viewingTaskId=null,visible=true}={}){
 let initialized=false,task=null,profile=null,disposed=false,busy=false,version=0,scope='partial',listKind='following',history=null,accountReason='NOT_CHECKED',refreshing=false,taskRevision=0,cachedProfile=null,needsLogin=false;
 root.innerHTML='<section class="panel task-panel" aria-label="检测进度"><div class="panel-head"><h3 data-title>先留下一份初始记录</h3><span class="pill blue">本机检测</span></div><div class="scan-account" data-scan-account hidden><span class="avatar mint" data-scan-avatar></span><div><span class="scan-name-line"><b data-scan-name></b><span class="verified-blue" data-scan-badge hidden title="当前识别为蓝 V"></span></span><small data-scan-handle></small></div></div><p data-progress role="status">正在读取任务状态…</p><p class="help" data-estimate hidden></p><div class="toolbar" data-actions></div><details data-settings><summary>调整范围</summary><div class="scope-choices" role="radiogroup" aria-label="检测名单"><span class="scan-option-label">检测名单</span><label><input type="radio" name="scanList" value="following" checked>我关注的人</label><label><input type="radio" name="scanList" value="followers">关注我的人</label></div><div class="scope-choices" data-range-row role="group" aria-label="检测范围"><span class="scan-option-label">检测范围</span><label><input type="radio" name="scanScope" value="partial" checked>指定数量</label><label data-amount><input type="number" min="1" step="1" value="1000" aria-label="最多检测人数">人</label><label><input type="radio" name="scanScope" value="full">全量检测</label></div><p data-scope-note class="help">首次建议先检测 1,000 人，较快获得可处理名单；需要覆盖整份名单时再选全量。数量是本次范围，不是插件总量上限。</p></details><div class="toolbar" data-shortcuts></div><div data-custom hidden><label>开始<input type="datetime-local" data-from></label><label>结束<input type="datetime-local" data-to></label><button class="btn secondary" data-window-start>检测此时段</button></div><small class="help" hidden>记录时间不是实际关注时间。</small><p data-error role="alert"></p></section>';
 {const section=root.querySelector('.task-panel'),details=section.querySelector('[data-settings]');if(compact)details.dataset.compactSettings='';for(const selector of ['[data-shortcuts]','[data-custom]','small.help'])details.append(section.querySelector(selector));}
 const completion=createCompletionLayout(root,{onRefresh:()=>void perform('connect')});
 const layout=createScanLayout(root,{hideIdentity,onRefresh:()=>void perform('connect')});
 const estimate=createScanEstimate();
 const requestedProfile=()=>profile?.accountId?profile:accountReason==='OPEN_X_REQUIRED'&&cachedProfile?.accountId?cachedProfile:null;
 const q=s=>root.querySelector(s),amount=q('input[type=number]');
 const diagnostic=mountConnectionDiagnostic(q('.task-panel'),{api});
 const message=text=>q('[data-error]').textContent=text;
 async function send(action,args={}){if(!api?.runtime?.sendMessage)throw Error('请在 Chrome 插件中使用检测。');const r=await api.runtime.sendMessage({type:'blue-friends:scan-'+action,...args});if(r?.status!=='ok')throw Error(r?.reason||'操作未完成');return r.task}
 function button(text,action,disabled=false){const b=document.createElement('button');b.className=['connect','start','resume'].includes(action)?'btn primary':'btn secondary';b.textContent=text;b.dataset.scanAction=action;b.disabled=busy||disabled;if(action==='start'&&!requestedProfile()?.accountId)b.title='先通过账号区连接 X 或打开已登录的 X 页面；确认账号后即可检测。';b.onclick=()=>void perform(action);q('[data-actions]').append(b)}
 function updateEstimate(){
  if(disposed)return;const node=q('[data-estimate]');
  node.hidden=task?.status!=='running'||task.accountId!==profile?.accountId;
  node.textContent=node.hidden?'':scanEstimateText(estimate.read(task,clock()));
 }
 function render(){
  if(disposed)return;
  diagnostic.update(!hideIdentity&&!refreshing&&!profile?accountReason:null);
  layout.reset();completion.reset();
  const shown=profile??cachedProfile;const showCached=!profile&&shown&&canDisplayCachedProfile(accountReason);
  q('[data-scan-account]').hidden=hideIdentity;
  q('[data-scan-account]').dataset.placeholder=String(!(profile||showCached));
  if(profile||showCached){q('[data-scan-name]').textContent=shown.name||shown.handle;q('[data-scan-handle]').textContent='@'+shown.handle+(profile?' · 当前已识别':' · 上次识别，当前待核验');paintAvatar(q('[data-scan-avatar]'),shown)}else {clearAvatar(q('[data-scan-avatar]'));q('[data-scan-avatar]').innerHTML='<i data-lucide="user-round" aria-hidden="true"></i>';q('[data-scan-name]').textContent=refreshing?'正在识别 X 账号':'你的 X 账号';q('[data-scan-handle]').textContent=refreshing?'正在读取账号信息…':accountReason==='PERMISSION_REQUIRED'?'尚未连接 · 连接后显示账号资料':'账号待确认';}
  paintVerification(q('[data-scan-badge]'),profile??(showCached?shown:null),{stale:!profile});globalThis.lucide?.createIcons();
  estimate.observe(task);updateEstimate();
  q('.task-panel').dataset.scanState=task?.status??'idle';q('[data-progress]').setAttribute('aria-busy',String(task?.status==='running'));
  const candidate=requestedProfile(),own=task&&candidate?.accountId===task.accountId,active=task&&['running','paused','interrupted'].includes(task.status);
  const hasHistory=history?.lastObservationAt!=null||(own&&task.rows?.length>0);

  q('[data-title]').textContent=task?(task.mode==='full'&&task.status==='completed'&&task.reason==='END_OF_LIST'?(task.listKind==='followers'?'粉丝列表全量检测完成':'关注列表全量检测完成'):titles[task.status]||'检测状态'):hasHistory?'更新检测':'先留下一份初始记录';
  q('[data-progress]').textContent=task?(own?task.mode==='full'?`全量检测 · 已保存 ${task.rows?.length||0} 人。${task.reason==='END_OF_LIST'?'已确认本次名单结束。':scanFailureMessage(task,reasons[task.reason])||(task.status==='running'?'正在核对所选名单，未读取的旧记录仍保留。':'本次尚未确认列表结束，已有记录仍保留。')}`:task.targetIds?`${task.window?.days==='pending'?'待处理名单 · 不限记录日期':task.window?.days==='custom'?'自定义时段':`近 ${task.window?.days} 天`} · 目标覆盖 ${task.rows?.length||0} / ${task.limit} 人；读取额度已用 ${task.attempted} / ${task.readBudget} 人（含已预留批次）。${scanFailureMessage(task,reasons[task.reason])||''}`:`已读取 ${task.rows?.length||0} 人 · 本次设定 ${task.limit} 人。${scanFailureMessage(task,reasons[task.reason])||''}`:'存在其他账号的任务，请先识别对应的 X 账号。'):hasHistory?'已有本机记录；更新检测仅补充本次覆盖的账号。':'首次检测建立本机记录，不补造安装前历史。';
  if(!profile?.accountId&&!candidate){
   q('[data-title]').textContent=active?`${titles[task.status]} · 账号待确认`:refreshing?'正在识别 X 账号…':accountReason==='PERMISSION_REQUIRED'?'连接 X 以启用检测':showCached?'已保存账号 · 当前待核验':'识别当前 X 账号';
   q('[data-progress]').textContent=accountReason==='PERMISSION_REQUIRED'?'授权后自动识别当前登录账号；已有本机记录仍保留。':accountReason==='OPEN_X_REQUIRED'?'请打开已登录的 X 页面，再点击重新识别。':({ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',ACCOUNT_REGION_MISMATCH:'X 账号区域尚未一致；请选中已登录的 X 页面，再点击重新识别。',ACCOUNT_CONFLICT:'多个 X 页面显示不同账号；请选中本次要使用的账号页面后重试。',IDENTITY_CONFLICT:'X 账号信息存在冲突，请确认当前账号后重试。',ACCOUNT_REGION_UNAVAILABLE:'X 账号区域尚未加载完成，请稍后重新识别。'})[accountReason]||'账号尚未确认；本机历史仍可查看，检测需先确认当前账号。';
  }
  if(candidate&&!profile?.accountId&&!active){q('[data-title]').textContent=hasHistory?'更新检测':'开始首次检测';q('[data-progress]').textContent='点击检测后会自动打开后台 X 页面，核验登录账号后开始，无需提前打开 X。'}
  if(busy&&!active)q('[data-progress]').textContent='正在后台核验登录账号并准备检测，请稍候…';
  if(candidate?.accountId)q('[data-progress]').textContent=(task?.listKind==='followers'||!task&&listKind==='followers'?'关注我的人 · ':'我关注的人 · ')+q('[data-progress]').textContent;
  q('[data-actions]').replaceChildren();
  if(needsLogin&&accountReason!=='PERMISSION_REQUIRED')button('登录 X','login');
  if(!candidate?.accountId&&!hideIdentity&&!refreshing&&accountReason!=='NOT_CHECKED')button(accountReason==='PERMISSION_REQUIRED'?'连接 X':accountReason==='OPEN_X_REQUIRED'?'打开 X':'重新识别','connect',refreshing);

  if(own&&task.status==='running')q('[data-progress]').textContent+=' 正在后台检测，可切换页面或关闭弹窗；请保留专用 X 检测标签页。';
  if(active){if(own){if(task.status==='running')button('暂停','pause');else {const pending=['USER_PAUSED','TAB_FOREGROUND','USER_INTERACTION','RATE_LIMITED','WORKER_RESTARTED'].includes(task.reason)?task.pausedLease:null,retained=pending?.retainOnPause===true&&typeof pending.receiptToken==='string'&&!!pending.receiptToken&&Number.isSafeInteger(pending.budget)&&pending.budget>0&&pending.budget<=50&&pending.budget<=task.attempted,exhausted=task.attempted>=(task.readBudget??task.limit)&&!retained,unavailable=!!scanResumeBlockReason(task)||['TAB_CLOSED','TAB_TAKEN_OVER','TARGETS_NOT_COVERED'].includes(task.reason);button('继续','resume',exhausted||unavailable);if(exhausted||unavailable)q('[data-progress]').textContent+=' 本次无法直接继续；可查看结果，结束本次后调整范围重新检测。';}}if(own&&['paused','interrupted'].includes(task.status))button('重新检测','restart');button('停止','stop')}
  else if(candidate?.accountId){button(hasHistory||cachedProfile&&task?.accountId===cachedProfile.accountId?'更新检测':'开始首次检测','start',!candidate?.accountId||refreshing)}
  if(task?.accountId&&task.id!==viewingTaskId&&(task.rows?.length||task.targetIds?.length))button(profile?.accountId===task.accountId?'查看并管理本次名单':'查看并管理上次名单','results');
  if(own&&task.status==='completed')q('[data-progress]').textContent+=' 下一步：查看并管理本次名单，选择要取关或回关的人，预览并确认后执行。检测本身不会改变关注关系。';
  q('[data-settings]').hidden=!!active||!candidate?.accountId;
  if(!active)q('[data-settings]>summary').textContent=compact?'检测范围与快捷检测':scope==='full'?'检测范围：全量 · 调整':'检测范围：'+Number(amount.value).toLocaleString('zh-CN')+' 人 · 调整';
  if(compact)q('[data-compact-settings]').hidden=!!active||!candidate?.accountId;
  q('[data-shortcuts]').replaceChildren();
  const shortcutsAvailable=hasHistory&&!!candidate?.accountId&&listKind==='following'&&scope!=='full'&&!active&&!busy&&!needsLogin;
  q('[data-shortcuts]').hidden=!shortcutsAvailable;
  if(shortcutsAvailable){for(const days of [1,3,7]){const b=document.createElement('button');b.className='btn secondary';b.textContent=`近 ${days} 天`;b.disabled=busy||!!active||scope==='full';b.onclick=()=>void perform('start',{days});q('[data-shortcuts]').append(b)}
   const heading=document.createElement('span');heading.className='scan-option-label';heading.textContent='快捷检测';q('[data-shortcuts]').prepend(heading);
   const custom=document.createElement('button');custom.className='btn secondary';custom.textContent='自定义时段';custom.disabled=busy||!!active||scope==='full';custom.onclick=()=>q('[data-custom]').hidden=!q('[data-custom]').hidden;q('[data-shortcuts]').append(custom);
   const pending=document.createElement('button');pending.className='btn secondary';pending.textContent='更新待处理名单';pending.disabled=busy||!!active||scope==='full';pending.title='复查全部待处理记录，不限记录日期；未覆盖仍保留待核实。';pending.onclick=()=>void perform('start',{days:'pending'});q('[data-shortcuts]').append(pending);
   const times=history?.people?[...firstRecordedIndex(history).values()]:[],first=times.length?times.reduce((a,b)=>Math.min(a,b),Infinity):null;
   const coverage=first==null?'':` 本机记录始于 ${new Date(first).toLocaleString('zh-CN')}；不足所选天数时只复查已有记录，不补造更早历史。`;
   const note=document.createElement('small');note.textContent=scope==='full'?'切回指定数量后可使用时段快捷检测。':`时段按钮按本机记录时间复查，更新待处理名单不限日期；最多读取列表 ${amount.value} 人，未覆盖不代表取关。${coverage}`;q('[data-shortcuts]').append(note);
  }
  q('[data-window-start]').disabled=busy||!!active||scope==='full'||!candidate?.accountId;
  if(!shortcutsAvailable)q('[data-custom]').hidden=true;
  if(own&&task.status==='completed'&&!needsLogin)completion.apply(task,{busy,refreshing});
  else layout.apply({refreshDisabled:busy||refreshing||!!active,showStatus:!!task||busy||refreshing||!candidate?.accountId||needsLogin});
  // Popup identity/connection already lives above this panel. Hide only an empty shell.
  root.hidden=!visible||(hideIdentity&&!initialized)||(hideIdentity&&!candidate?.accountId&&!active&&!needsLogin&&!q('[data-scan-action=results]')&&!q('[data-error]').textContent);

 }
 async function refresh(){
  const ticket=++version,revision=taskRevision;refreshing=true;if(profile)cachedProfile=profile;render();
  try{
   if(!cachedProfile){try{const cache=await accountReadDeadline(api?.storage?.local?.get('blue-friends:last-profile'),3000),p=cachedDisplayProfile(cache);if(p&&/^\d{1,25}$/.test(p.accountId)&&/^[A-Za-z0-9_]{1,15}$/.test(p.handle))cachedProfile=p}catch{}}
   if(disposed||ticket!==version)return;
   const next=await accountReadDeadline(send('status'),12000);
   if(disposed||ticket!==version)return;
   const r=await accountReadDeadline(api.runtime.sendMessage({type:'blue-friends:account-refresh'}),12000);
   const nextProfile=r?.status==='ok'&&r?.account?.status==='identified'?r.account.profile:null;
   const historyId=nextProfile?.accountId??(r?.account?.reason==='OPEN_X_REQUIRED'?cachedProfile?.accountId:null);
   const saved=historyId?await accountReadDeadline(loadHistory(historyId),12000):null;
   if(disposed||ticket!==version)return;
   profile=nextProfile;if(profile){cachedProfile=profile;needsLogin=false;}history=saved;accountReason=r?.account?.reason||r?.reason||'ACCOUNT_READ_FAILED';if(revision===taskRevision)task=next;
  }catch(e){if(!disposed&&ticket===version){profile=null;history=null;accountReason=e.message==='ACCOUNT_READ_TIMEOUT'?'ACCOUNT_READ_TIMEOUT':'ACCOUNT_READ_FAILED';message(e.message==='ACCOUNT_READ_TIMEOUT'?'账号信息读取超时，请重试。':e.message)}}
  finally{if(!disposed&&ticket===version){initialized=true;refreshing=false;render()}}
 }

 async function perform(action,window=null){
  if(busy||(refreshing&&!['pause','stop','results'].includes(action)))return;
  if(action==='login'){try{await openConnectionPage(api)}catch{message('无法打开 X，请手动打开 x.com 登录。')}return;}
  if(action==='connect'){
   busy=true;message('');render();
   try{
    if(accountReason==='OPEN_X_REQUIRED'){await openConnectionPage(api);return;}
    if(accountReason==='PERMISSION_REQUIRED'){
     const granted=await api.permissions.request({origins:['https://x.com/*']});
     if(!granted){message('未获得 X 访问权限，可随时重新连接。');return}
    }
    if(!disposed)await refresh();
   }catch{if(!disposed)message('连接未完成，请重试。')}finally{busy=false;if(!disposed)render()}
   return;
  }
  if(action==='results'){onResults(task);return}
  if(action==='restart'){if(!globalThis.confirm('结束这次暂停的检测并重新开始？已读取的记录会保留。'))return;await perform('stop');if(task?.status==='stopped'&&!disposed)await perform('start');return}
  busy=true;message('');render();
  try{
   if(action==='start'){
    const limit=Number(amount.value);if(scope!=='full'&&(!Number.isSafeInteger(limit)||limit<1))throw Error('请输入有效的检测人数。');
    const candidate=requestedProfile();
    if(!candidate?.accountId)throw Error('请先连接 X 并完成账号识别。');
    task=await send('start',{accountId:candidate.accountId,handle:candidate.handle,...(listKind==='followers'?{listKind}:{}),...(scope==='full'?{mode:'full'}:{limit}),...(window?{window}:{})});
   }else task=await send(action,{id:task.id});
  }catch(e){if(e.message==='X_LOGIN_REQUIRED')needsLogin=true;message(({ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',X_LOGIN_REQUIRED:'X 登录已失效，请打开 X 完成登录后再检测。',ACCOUNT_PAGE_TIMEOUT:'后台 X 页面未能及时就绪，请稍后再试；本次尚未开始检测。',ACCOUNT_PAGE_CHANGED:'账号核验页已跳转，本次未开始检测。请确认 X 登录状态。',ACCOUNT_MISMATCH:'当前登录账号与所选记录不一致，请重新识别账号后再检测。',RECHECK_TASK_ACTIVE:'正在补查关系，请等待完成，或到关系管理停止补查后再检测。',TASK_RECOVERY_FAILED:'后台任务状态恢复失败，本次未开始检测。请重新加载插件后再试。',CLEANUP_TASK_ACTIVE:'正在批量清理，请结束当前任务后再检测。',CLEANUP_RESULTS_PENDING:'上次清理结果尚未保存完成，请先完成结果恢复。',EMPTY_PENDING_SCAN:'当前没有需要更新的待处理记录。',EMPTY_SCAN_WINDOW:'这个时段尚无可复查的本机记录，请先按人数检测。',INVALID_SCAN_WINDOW:'请填写有效时段，结束时间不能晚于现在。'})[e.message]||e.message)}finally{busy=false;render()}
 }
 function scopeChanged(){q('[data-amount]').hidden=scope==='full';amount.disabled=scope==='full';q('[data-scope-note]').textContent=scope==='full'?`读取当前账号的整个${listKind==='followers'?'粉丝':'关注'}列表，直到确认列表结束；可随时暂停。`:'首次建议先检测 1,000 人，较快获得可处理名单；需要覆盖整份名单时再选全量。数量是本次范围，不是插件总量上限。'}
 async function save(){try{await api?.storage?.local?.set({[prefsKey]:{amount:amount.value,scope,listKind}})}catch{message('设置未能保存，请重试。')}}
 root.querySelectorAll('[name=scanList]').forEach(r=>r.onchange=()=>{listKind=r.value;scopeChanged();q('[data-custom]').hidden=true;void save();render()});
 root.querySelectorAll('[name=scanScope]').forEach(r=>r.onchange=()=>{scope=r.value;scopeChanged();void save();render()});amount.onchange=()=>{void save();render()};
 q('[data-window-start]').onclick=()=>void perform('start',{days:'custom',from:new Date(q('[data-from]').value).getTime(),to:new Date(q('[data-to]').value).getTime()});
 const changed=(changes,area)=>{if(area==='local'&&changes[key]){taskRevision++;task=changes[key].newValue??null;render()}};
 api?.storage?.onChanged?.addListener(changed);
 // Clicking inside the embedded workbench focuses its frame before mouseup.
 // Refreshing the scan panel then moves the relationship buttons under the pointer.
 const embeddedWindow=window.parent!==window;
 const onVisible=()=>{if(!document.hidden&&!busy)void refresh()};
 const focusTarget=embeddedWindow?document:window;
 const focusEvent=embeddedWindow?'visibilitychange':'focus';
 const onPermission=()=>void refresh();
 focusTarget.addEventListener(focusEvent,onVisible);api?.permissions?.onRemoved?.addListener(onPermission);api?.permissions?.onAdded?.addListener(onPermission);
 const estimateTimer=setInterval(updateEstimate,1000);
 // Paint the approved neutral state before any asynchronous preference read.
 refreshing=true;render();
 const ready=(async()=>{try{const prefs=(await accountReadDeadline(api?.storage?.local?.get(prefsKey),3000))?.[prefsKey];if(!disposed&&prefs){if(/^\d+$/.test(prefs.amount))amount.value=prefs.amount;scope=prefs.scope==='full'?'full':'partial';listKind=prefs.listKind==='followers'?'followers':'following';q(`[name=scanList][value=${listKind}]`).checked=true;q(`[value="${scope}"]`).checked=true;scopeChanged()}}catch{}if(!disposed)await refresh()})();
 function setContext(next){
  if(disposed)return;
  const changed=compact!==next.compact||viewingTaskId!==next.viewingTaskId,showing=next.visible&&!visible;
  compact=next.compact;viewingTaskId=next.viewingTaskId;visible=next.visible;
  const settings=q('[data-settings]');if(compact)settings.dataset.compactSettings='';else delete settings.dataset.compactSettings;
  if(visible&&(changed||showing)&&!busy&&!refreshing)void refresh();else if(changed)render();else root.hidden=!visible||(hideIdentity&&!initialized)||(hideIdentity&&!requestedProfile()?.accountId&&!['running','paused','interrupted'].includes(task?.status)&&!needsLogin&&!q('[data-scan-action=results]')&&!q('[data-error]').textContent);
 }
 return {ready,refresh,setContext,dispose(){diagnostic.dispose();clearAvatar(q('[data-scan-avatar]'));disposed=true;clearInterval(estimateTimer);version++;api?.storage?.onChanged?.removeListener(changed);focusTarget.removeEventListener(focusEvent,onVisible);api?.permissions?.onRemoved?.removeListener(onPermission);api?.permissions?.onAdded?.removeListener(onPermission)}};
}
