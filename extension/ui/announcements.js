import {UPSTREAM_VERSION} from '../src/control/policy.js';
import {CONTROL_KEY} from '../src/control/policy.js';
import {AnnouncementClient} from '../src/announcements/client.js';
import {openAnnouncementStore} from '../src/announcements/storage.js';
// Production deployment verified 2026-09-15; public read-only feed, no credentials.
export const ANNOUNCEMENT_ENDPOINT='https://x.bktao.com/api/announcements';
export async function mountAnnouncements(root,{endpoint=ANNOUNCEMENT_ENDPOINT,version=UPSTREAM_VERSION,store:providedStore,fetcher,clock,timeoutMs,compact=false,autoImportant=true}={}){
 let store,client,state,disposed=false,expanded=false,refreshing=false,error='',timer,autoTimer,autoPending=autoImportant,openDialog=null,sharedForce=false,sharedReadOnly=false,changed=null;
 root.innerHTML='<section class="bulletin"><small>公告正在读取…</small></section>';
 const el=(tag,text,cls)=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node};
 function render(){
  if(disposed)return;if(openDialog?.dataset.id&&!state.items.some(a=>a.id===openDialog.dataset.id&&String(a.publication)===openDialog.dataset.publication))openDialog.close();root.replaceChildren();const panel=el('section','','bulletin'),head=el('div','','bulletin-head');const unread=state.items.filter(a=>!a.read).length;
  if(compact){panel.className='notice bulletin';const summary=el('span','蓝朋友公告 · '+(state.items.find(a=>!a.read)?.title??state.items[0]?.title??(state.status==='offline'?'公告服务暂时离线':'暂无有效公告')));const open=el('button','看看公告');open.onclick=()=>openNotices();panel.append(summary,open);root.append(panel);return}
  const toggle=el('button',`公告${unread?' · '+unread+' 条未读':''}`,'bulletin-toggle');toggle.setAttribute('aria-expanded',String(expanded));toggle.onclick=()=>{expanded=!expanded;render()};head.append(toggle);
  const refresh=el('button',refreshing?'检查中…':'检查更新','bulletin-refresh');refresh.disabled=refreshing||state.status==='unconfigured';refresh.onclick=()=>sync(true);head.append(refresh);panel.append(head);
  const labels={online:'公告已更新',cached:'本机缓存',offline:'公告服务暂时离线',unconfigured:'开发版 · 公告服务尚未配置'};panel.append(el('small',labels[state.status]+(state.updatedAt?' · 上次更新 '+new Date(state.updatedAt).toLocaleString():''),'muted'));
  if(error)panel.append(el('p',error,'error'));
  const items=expanded?state.items:state.items.filter(a=>!a.read).slice(0,1);
  if(!items.length&&expanded)panel.append(el('p',state.status==='offline'?'没有仍有效的离线公告。':'暂无有效公告。','muted'));
  for(const item of items){const article=el('article','','bulletin-item');const title=el('button',(item.severity==='important'?'重要 · ':'')+item.title,'bulletin-title');title.onclick=()=>detail(item).catch(()=>{error='暂时无法读取公告详情，请重试。';render()});article.append(title);article.append(el('small',item.read?'已读':'未读','muted'));if(expanded)article.append(el('p',item.body.slice(0,160)+(item.body.length>160?'…':'')));panel.append(article)}
  root.append(panel);
 }
 function showDialog(dialog){
  openDialog?.close();openDialog=dialog;dialog.className='bulletin-dialog';dialog.onclose=()=>{dialog.remove();if(openDialog===dialog)openDialog=null};document.body.append(dialog);dialog.showModal();
 }
 async function openNotices(){
  if(disposed)return;
  if(client&&state){try{state=await client.current(state.status)}catch{error='公告存储暂时不可用。'}}
  if(disposed)return;
  const dialog=document.createElement('dialog');dialog.setAttribute('aria-label','蓝朋友公告');dialog.append(el('div','BLUE FRIENDS / NOTICE','eyebrow'),el('h2','蓝朋友公告'));
  const items=state?.items??[];
  dialog.append(el('p',state?.status==='offline'?(items.length?'当前离线，以下仅显示仍有效的本机缓存。':'当前离线，暂无仍有效的本机公告。'):items.length?'给每一份真诚，留一个位置。':'暂无有效公告。','muted'));
  if(error)dialog.append(el('p',error,'error'));
  for(const item of items){const entry=el('button',item.title+' · '+(item.read?'已读':'未读'),'notice-entry');entry.onclick=()=>detail(item).catch(()=>{entry.textContent='暂时无法读取，请重试：'+item.title});dialog.append(entry)}
  const close=el('button','知道啦','btn');close.onclick=()=>dialog.close();dialog.append(close);const refresh=el('button','检查更新','btn secondary');refresh.disabled=!client||refreshing;refresh.onclick=async()=>{refresh.disabled=true;await sync(true);if(!disposed&&openDialog===dialog&&dialog.open)await openNotices()};dialog.append(refresh);showDialog(dialog);
 }
 async function detail(item){
  const current=await client.current(state.status);if(disposed)return;state=current;if(!current.items.some(a=>a.id===item.id&&a.publication===item.publication)){render();return}
  openDialog?.close();const dialog=document.createElement('dialog');openDialog=dialog;dialog.dataset.id=item.id;dialog.dataset.publication=String(item.publication);dialog.className='bulletin-dialog';dialog.setAttribute('aria-label','公告详情');dialog.append(el('div','BLUE FRIENDS / NOTICE','eyebrow'),el('h2',item.title),el('p',item.body,'bulletin-body'));
  if(item.link){const a=el('a','打开相关链接 · '+new URL(item.link).hostname);a.href=item.link;a.target='_blank';a.rel='noopener noreferrer';dialog.append(a)}
  const close=el('button','关闭','btn');close.onclick=()=>dialog.close();dialog.append(close);dialog.onclose=()=>{dialog.remove();if(openDialog===dialog)openDialog=null};document.body.append(dialog);dialog.showModal();
  try{state=await client.markRead(item);if(!disposed){error='';render();}}
  catch{if(!disposed){error='已读状态未保存，下次可能仍会提示。';dialog.append(el('p',error,'error'))}}
 }
 async function autoNotice(){
  if(disposed||!autoPending||!state)return;
  if(document.visibilityState==='hidden'||document.querySelector('dialog[open]')){autoTimer=setTimeout(autoNotice,1000);return}
  autoPending=false;
  try{const item=await client.claimImportant(()=>!disposed&&document.visibilityState!=='hidden'&&!document.querySelector('dialog[open]'));if(item&&!disposed)await detail(item)}catch{ /* Keep manual access available if storage fails. */ }
 }
 async function sync(force=false,readOnly=false){if(refreshing||disposed)return;sharedForce=force;sharedReadOnly=readOnly;refreshing=true;render();try{state=await client.sync();error=''}catch{error='公告存储暂时不可用；本机关系功能不受影响。'}finally{refreshing=false;render();void autoNotice()}}
 try{
 const api=globalThis.chrome,shared=!providedStore&&!fetcher&&endpoint===ANNOUNCEMENT_ENDPOINT&&api?.runtime?.sendMessage;
 if(shared){fetcher=async()=>{
  const response=await api.runtime.sendMessage({type:sharedReadOnly?'blue-friends:control-status':sharedForce?'blue-friends:control-refresh':'blue-friends:control-open'});if(response?.error)throw Error('UNAVAILABLE');
  const saved=(await api.storage.local.get(CONTROL_KEY))?.[CONTROL_KEY],item=saved?.announcements;if(!item?.feed)throw Error('NO_CACHED_FEED');
  return {ok:true,receivedAt:item.receivedAt,offline:saved.offline===true,text:async()=>JSON.stringify(item.feed)};
 };changed=(changes,area)=>{if(area==='local'&&changes[CONTROL_KEY]&&!disposed&&client&&state)void sync(false,true)};api.storage.onChanged.addListener(changed)}
 store=providedStore??await openAnnouncementStore();client=new AnnouncementClient({store,endpoint,version,...(fetcher?{fetcher}:{}),...(clock?{clock}:{}),...(timeoutMs?{timeoutMs}:{})});state=await client.current(endpoint?'cached':'unconfigured');render();void sync();timer=setInterval(async()=>{try{state=await client.current(state.status);render()}catch{}},60000)}catch{root.replaceChildren(el('p','公告暂不可用，本机记录仍可使用。','muted'))}
 return {dispose(){disposed=true;clearInterval(timer);clearTimeout(autoTimer);openDialog?.close();if(changed)globalThis.chrome?.storage?.onChanged?.removeListener(changed);if(!providedStore)store?.close()},refresh:sync,open:openNotices};
}
