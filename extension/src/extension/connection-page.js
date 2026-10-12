const KEY='blue-friends:connection-pages:v1';
export function installConnectionNotice(){
 if(document.getElementById('blue-friends-connection-return'))return;
 const host=document.createElement('div');host.id='blue-friends-connection-return';
 const shadow=host.attachShadow({mode:'closed'});shadow.innerHTML=`<style>:host{all:initial;position:fixed;bottom:24px;left:24px;z-index:2147483647}section{font:14px/1.5 system-ui,sans-serif;color:#172640;background:#fff;border:1px solid #dbe5f3;border-radius:16px;padding:14px 16px;box-shadow:0 8px 30px #15264026;max-width:calc(100vw - 80px)}b{display:block;margin-bottom:8px}button{font:600 14px system-ui,sans-serif;border:0;border-radius:10px;background:#245de3;color:#fff;padding:10px 16px;cursor:pointer}small{display:block;color:#62718a;margin-top:8px}</style><section><b>X 统一助手 · 连接 X</b><button type="button">返回关系管理</button><small>确认已登录后，返回识别账号</small></section>`;
 shadow.querySelector('button').onclick=async()=>{const b=shadow.querySelector('button');b.disabled=true;try{const r=await chrome.runtime.sendMessage({type:'blue-friends:connection-return'});if(r?.status==='ok')host.remove();else shadow.querySelector('small').textContent='暂时无法返回，请切换到关系管理页面。'}catch{shadow.querySelector('small').textContent='暂时无法返回，请切换到关系管理页面。'}finally{b.disabled=false}};
 document.documentElement.append(host);
}
export function createConnectionPages(api){
 let queue=Promise.resolve();
 const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p};
 const records=async()=>(await api.storage.session.get(KEY))[KEY]??{};
 const write=r=>api.storage.session.set({[KEY]:r});
 const workspace=api.runtime.getURL('ui/index.html'),popup=api.runtime.getURL('ui/popup.html'),suite=api.runtime.getURL('suite/index.html');
 const workspaceUrl=url=>{try{const u=new URL(url);return u.protocol==='chrome-extension:'&&u.host===api.runtime.id&&['/ui/index.html','/suite/index.html'].includes(u.pathname)}catch{return false}};
 const isX=url=>{try{return new URL(url).origin==='https://x.com'}catch{return false}};
 async function decorate(id,all){const tab=await api.tabs.get(id).catch(()=>null);if(tab?.status==='loading'&&(!tab.url||tab.url==='about:blank')&&(!tab.pendingUrl||isX(tab.pendingUrl)))return;if(!tab||!isX(tab.url)){delete all[id];await write(all);return}if(tab.status==='complete')await api.scripting.executeScript({target:{tabId:id},world:'ISOLATED',func:installConnectionNotice});}
 return {
  message:(request,sender)=>serial(async()=>{
   if(sender?.id!==api.runtime.id)throw Error('UNTRUSTED_SENDER');
   const all=await records();
   if(request.type==='blue-friends:connection-open'){
    if(!workspaceUrl(sender.url)&&sender.url?.split('#')[0]!==popup)throw Error('UNTRUSTED_SENDER');
    if(!await api.permissions.contains({origins:['https://x.com/*']}))throw Error('PERMISSION_REQUIRED');
    const tab=await api.tabs.create({url:'https://x.com/home',active:true});
    all[tab.id]={returnTabId:sender.tab?.id??null,returnUrl:workspaceUrl(sender.url)?sender.url:suite+'#relations'};await write(all);await decorate(tab.id,all);return {status:'ok'};
   }
   const id=sender.tab?.id,record=all[id];
   if(request.type!=='blue-friends:connection-return'||!record||sender.frameId!==0||!isX(sender.url))throw Error('UNTRUSTED_SENDER');
   const source=await api.tabs.get(id);if(!isX(source.url))throw Error('PAGE_CHANGED');
   const original=record.returnTabId?await api.tabs.get(record.returnTabId).catch(()=>null):null;
   const target=workspaceUrl(original?.url)?original:(await api.tabs.query({url:[workspace+'*',suite+'*']})).find(t=>workspaceUrl(t.url));
   if(target){await api.tabs.update(target.id,{active:true});if(target.windowId!=null)await api.windows?.update(target.windowId,{focused:true})}else await api.tabs.create({url:record.returnUrl,active:true});
   delete all[id];await write(all);return {status:'ok'};
  }),
  onUpdated:(id,change)=>serial(async()=>{if(!change.url&&change.status!=='complete')return;const all=await records();if(all[id])await decorate(id,all)}),
  onRemoved:id=>serial(async()=>{const all=await records();if(all[id]){delete all[id];await write(all)}})
 };
}
