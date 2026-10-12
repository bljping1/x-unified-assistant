// Injected only into the owned scan document in the extension's isolated world.
// Website messages cannot invoke controls; the worker validates sender/tab/URL.
export function installTaskNotice(url,action){
 const cleanup=action==='取关'||action==='回关',slot=cleanup?'__blueFriendsCleanupNotice':'__blueFriendsScanNotice';
 if(location.href!==url||globalThis[slot])return;
 const host=document.createElement('div');host.id=cleanup?'blue-friends-cleanup-notice':'blue-friends-scan-notice';
 const shadow=host.attachShadow({mode:'closed'});
 shadow.innerHTML=`<style>:host{all:initial;position:fixed;top:12px;left:50%;transform:translateX(-50%);width:min(760px,calc(100vw - 24px));z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;color:#172b46}section{box-sizing:border-box;padding:16px 20px;border:1px solid #b9d6fa;border-radius:18px;background:#f3f8ff;box-shadow:0 8px 28px #102d5126;display:flex;gap:16px;align-items:center}.copy{flex:1;min-width:0}strong{display:block;font-size:17px;line-height:1.5}strong:before{content:'';display:inline-block;width:9px;height:9px;margin-right:9px;border-radius:50%;background:#2685ea;animation:pulse 1.6s infinite}p{font-size:14px;line-height:1.6;margin:5px 0 0;color:#516780}.actions{display:flex;gap:8px;flex-wrap:wrap}button{font:600 14px system-ui;padding:9px 12px;border-radius:10px;cursor:pointer;border:1px solid #bad1ec;background:white;color:#245890}button:first-child{background:#237de0;color:white;border-color:#237de0}button:focus-visible{outline:3px solid #8ebaf0;outline-offset:2px}button:disabled{opacity:.55;cursor:default}section[data-paused] strong:before{background:#d18a21;animation:none}@keyframes pulse{50%{opacity:.35}}@media(prefers-reduced-motion:reduce){strong:before{animation:none}}@media(max-width:560px){section{align-items:flex-start;flex-direction:column;gap:10px;padding:13px 16px}}</style><section role="region" aria-label="关系检测状态"><div class="copy"><strong role="status"></strong><p></p></div><div class="actions"><button type="button">暂停检测</button><button type="button">返回关系管理</button></div></section>`;
 (document.body||document.documentElement).append(host);
 const section=shadow.querySelector('section'),title=shadow.querySelector('strong'),detail=shadow.querySelector('p'),buttons=shadow.querySelectorAll('button');
 let canResume=false,acting=false;
 let state='running',disposed=false,busy=false,timer;
 const send=(action,interaction)=>chrome.runtime.sendMessage({type:cleanup?'blue-friends:cleanup-page':'blue-friends:scan-page',action,...(interaction?{interaction}:{})});
 buttons[0].textContent=cleanup?'停止任务':'暂停检测';
 section.setAttribute('aria-label',cleanup?'关系整理执行状态':'关系检测状态');
 function render(status,info={}){
  canResume=!cleanup&&info.canResume===true;
  state=status;const paused=status!=='running';section.toggleAttribute('data-paused',paused);buttons[0].disabled=acting||(paused&&!canResume);buttons[0].hidden=!cleanup&&paused&&!canResume;buttons[0].textContent=cleanup?'停止任务':paused?'继续检测':'暂停检测';
  title.textContent=cleanup?(paused?'任务已停止 · 请返回关系管理查看结果':`正在${action} · 请勿关闭此标签页`):(paused?(canResume?'检测已暂停 · 可继续检测':'检测已暂停 · 请查看原因'):'正在检测 · 请勿关闭此标签页');
  detail.textContent=paused?(cleanup?'不会自动重试；结果不明确的操作请先补查。':(info.detail||(canResume?'已保存的记录会保留，可点击继续检测。':'请返回关系管理查看任务状态和处理方式。'))): '可切换标签、查看页面或点击空白。请勿关闭、刷新或跳转此页；可正常滚动查看；手动操作关注按钮会'+(cleanup?'停止后续任务。':'暂停检测。');
 }
 function dispose(){disposed=true;clearTimeout(timer);host.remove();for(const type of ['pointerdown','click','keydown'])document.removeEventListener(type,interact,true);delete globalThis[slot];}
 async function pause(interaction){
  if(state!=='running')return;
  if(cleanup)globalThis.__blueFriendsCleanupInteraction=true;
  render(cleanup?'stopped':'paused');
  try{const r=await send(cleanup?(interaction?'interact':'stop'):'pause',interaction);if(r?.status==='unavailable')dispose()}catch{}
 }
 // One event policy for all task types. Do not treat viewing or blank clicks as takeover.
 function interact(event){
  if(state!=='running'||!event.isTrusted||event.composedPath().includes(host))return;
  if(event.type==='keydown'&&(event.ctrlKey||event.metaKey||event.altKey))return;
  const target=event.target instanceof Element?event.target:null;
  if(!target)return;
  let reason=null;
  if(['pointerdown','click','keydown'].includes(event.type)&&(event.type!=='keydown'||['Enter',' '].includes(event.key))){
   const control=target.closest('[data-testid$="-unfollow"],[data-testid$="-follow"],[data-testid="confirmationSheetConfirm"],[data-testid="confirmationSheetCancel"]'),test=control?.getAttribute('data-testid')||'';
   if(/(?:^|-)(?:unfollow|follow)$/.test(test)||test==='confirmationSheetConfirm'||test==='confirmationSheetCancel'||(target.closest('[role="dialog"],[role="alertdialog"]')&&target.closest('button,[role="button"]')))reason='RELATION_CONTROL';
  }
  if(reason)void pause(reason);
 }
 buttons[0].addEventListener('click',async e=>{if(!e.isTrusted||acting)return;if(!cleanup&&canResume){acting=true;buttons[0].disabled=true;try{const r=await send('resume');if(r.status==='unavailable'){canResume=false;detail.textContent='暂时无法继续，请返回关系管理查看任务状态。';}else render(r.status,r)}catch{detail.textContent='暂时无法继续，请返回关系管理查看任务状态。';}finally{acting=false;buttons[0].disabled=!canResume&&state!=='running';}}else void pause()});
 buttons[1].addEventListener('click',e=>{if(e.isTrusted)void send('return').catch(()=>{})});
 for(const type of ['pointerdown','click','keydown'])document.addEventListener(type,interact,{capture:true,passive:true});
 async function refresh(){
  if(disposed||busy)return;if(acting){timer=setTimeout(refresh,1000);return;}busy=true;
  try{if(location.href!==url){dispose();return;}const r=await send('status');if(['completed','stopped','unavailable',...(cleanup?['interrupted']:[])].includes(r.status)){dispose();return;}render(r.status,r);}catch{render('paused');}
  finally{busy=false;if(!disposed)timer=setTimeout(refresh,1000);}
 }
 globalThis[slot]={dispose};render('running');void refresh();
}
