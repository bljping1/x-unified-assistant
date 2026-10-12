// Classic isolated-world content script; no page-world message bridge or X requests.
(()=>{
 if(globalThis.__blueFriendsInline)return;
 const excluded=()=>location.origin!=='https://x.com'||['bf_task','bf_cleanup','bf_recheck'].some(k=>new URL(location.href).searchParams.has(k));
 if(excluded())return;globalThis.__blueFriendsInline=true;
 const extensionOwner=chrome.runtime.id;
 const leaseKey='data-bf-runtime-'+extensionOwner,lease=crypto.randomUUID();document.documentElement.setAttribute(leaseKey,lease);
 const alive=()=>document.documentElement.getAttribute(leaseKey)===lease;
 const ownedNode=n=>!n.dataset.bfOwner||n.dataset.bfOwner===extensionOwner;
 // Reloading an extension creates a new isolated world but leaves its old DOM.
 // Remove orphaned UI before mounting the new runtime; no page reload needed.
 for(const n of document.querySelectorAll('[data-bf-inline],[data-bf-inline-panel]'))if(ownedNode(n))n.remove();
 const icon='<svg width="18" height="18" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="7" fill="#2361ec"/><g transform="translate(2.2 2.2) scale(.8167)" color="white"><circle cx="7.5" cy="7.5" r="2.7" fill="currentColor"/><circle cx="16.5" cy="7.5" r="2.7" fill="currentColor"/><path d="M3 19v-1.3a4.5 4.5 0 0 1 9 0V19m0-1.3a4.5 4.5 0 0 1 9 0V19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>';
 const theme=()=>{const c=getComputedStyle(document.body||document.documentElement).color.match(/\d+/g)?.slice(0,3).map(Number);return c&&c[0]+c[1]+c[2]>420?'dark':'light'};
 let lastTheme=null;
 const updateTheme=()=>{const value=theme();if(value===lastTheme){if(panel)panel.style.colorScheme=value;return}lastTheme=value;for(const r of records.values())if(r.host.style.colorScheme!==value)r.host.style.colorScheme=value;if(panel&&panel.style.colorScheme!==value)panel.style.colorScheme=value};
 const records=new Map();let panel=null,active=null,timer=null,epoch=0,url=location.href,owner=null,favorites=new Set(),unconnected=new Set(),lostBlue=new Set(),restricted=new Set(),warningState='',stateBusy=false,stateAgain=false,saving=false,observerPath='',visibleSignature='';
 let showUnconnected=false;const inlineSettingsKey='blue-friends:inline-settings:v1';
 const relationCache=new Map(),inView=new Set(),nearView=new Map(),dirtyRoots=new Set();const personSelector='[data-testid="UserCell"],[data-testid="User-Name"],[data-testid="UserName"]';let cacheEpoch=0,scrollTimer=null,scrolling=false,moving=false,refreshQueued=false,forceQueued=false,lastReadAt=0,readTimer=null;
 const scrollSamples=new WeakMap();
 const idle=fn=>window.requestIdleCallback?requestIdleCallback(deadline=>{if(!deadline.didTimeout&&deadline.timeRemaining()<4){setTimeout(()=>idle(fn),100);return}fn(deadline)},{timeout:120}):setTimeout(fn,32);
 const visibility=new IntersectionObserver(entries=>{const cached=[];for(const e of entries){if(e.isIntersecting){inView.add(e.target);const r=records.get(e.target),c=r&&relationCache.get(cacheKey(r));if(c&&c.displayUntil>Date.now()){reuse(r);cached.push(r)}}else inView.delete(e.target)}if(cached.length)paint(cached);if(!scrolling)refresh(false)},{threshold:0});
 const nearby=new IntersectionObserver(entries=>{for(const e of entries){if(e.isIntersecting)nearView.set(e.target,Math.max(0,e.boundingClientRect.top-innerHeight,-e.boundingClientRect.bottom));else nearView.delete(e.target)}if(!scrolling)refresh(false)},{rootMargin:'360px 0px',threshold:0});
 const cacheKey=r=>observerPath.toLowerCase()+'|'+r.handle.toLowerCase();
 const invalidate=handle=>{cacheEpoch++;const key=handle?observerPath.toLowerCase()+'|'+handle.toLowerCase():null;if(key)relationCache.delete(key);else relationCache.clear();for(const r of records.values())if(!key||cacheKey(r)===key)unconnected.delete(r.marker)};
 const remember=(key,value)=>{relationCache.delete(key);const now=Date.now();relationCache.set(key,{value,until:now+120000,displayUntil:now+300000});while(relationCache.size>500)relationCache.delete(relationCache.keys().next().value)};
 const reuse=r=>{const c=relationCache.get(cacheKey(r));if(c&&c.displayUntil>Date.now()){if(c.value&&!/(?:-unfollow|userFollowIndicator)/.test(r.relationView??''))unconnected.add(r.marker);else unconnected.delete(r.marker)}else unconnected.delete(r.marker);return c};
 const pendingRecords=(includeNearby=true)=>{if(!showUnconnected)return [];const seen=new Set();const visible=visibleRecords();const near=includeNearby&&!document.hidden?[...nearView].filter(([root])=>{const r=records.get(root),c=r&&relationCache.get(cacheKey(r));return !inView.has(root)&&r&&(!c||c.until<=Date.now())&&valid(r)}).sort((a,b)=>a[1]-b[1]).slice(0,4).map(([root])=>records.get(root)).filter(r=>r?.root.isConnected):[];return [...visible,...near].filter(valid).filter(r=>{const key=cacheKey(r),c=reuse(r);if(seen.has(key))return false;seen.add(key);return !c||c.until<=Date.now()}).sort((a,b)=>Number(!inView.has(a.root))-Number(!inView.has(b.root))||Number(relationCache.has(cacheKey(a)))-Number(relationCache.has(cacheKey(b))))};
 const visibleRecords=()=>[...inView].map(root=>records.get(root)).filter(r=>r?.root.isConnected).slice(0,50);
 const send=request=>chrome.runtime.sendMessage({...request,pageUrl:location.href});
 const handleOf=root=>{
  if(root.dataset.testid==='UserName'){const m=/^\/([A-Za-z0-9_]{1,15})$/.exec(location.pathname);return m?.[1]??null}
  for(const a of root.querySelectorAll('a[href]')){try{const u=new URL(a.getAttribute('href'),location.origin),m=/^\/([A-Za-z0-9_]{1,15})$/.exec(u.pathname);if(u.origin===location.origin&&m&&!['home','explore','notifications','messages','settings','compose','search','i'].includes(m[1]))return m[1]}catch{}}
  return null;
 };
 let openTimer=null,closeTimer=null;
 const cancelClose=()=>{clearTimeout(closeTimer);closeTimer=null};
 const hide=()=>{clearTimeout(openTimer);openTimer=null;cancelClose();epoch++;panel?.remove();panel=null;active=null};
 const closeSoon=()=>{clearTimeout(openTimer);openTimer=null;cancelClose();closeTimer=setTimeout(hide,240)};
 const hoverOpen=r=>{clearTimeout(openTimer);cancelClose();if(active===r&&panel)return;openTimer=setTimeout(()=>{openTimer=null;void show(r)},180)};
 function placePanel(){if(!panel||!active)return;const rect=active.host.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(rect.left,innerWidth-312))+'px';panel.style.top=Math.max(12,Math.min(rect.bottom+8,innerHeight-230))+'px'}
 window.addEventListener('resize',placePanel);window.addEventListener('scroll',placePanel,{passive:true,capture:true});
 const valid=r=>r.root.isConnected&&r.host.isConnected&&handleOf(r.root)?.toLowerCase()===r.handle.toLowerCase()&&!excluded();
 const isSelf=r=>{try{return new URL(observerPath,location.origin).pathname.toLowerCase()==='/'+r.handle.toLowerCase()}catch{return false}};
 async function openSpace(){const result=await send({type:'blue-friends:inline-open-space'});if(result.status!=='ok')throw Error(result.reason)}
 function paint(items=records.values()){for(const r of items){
  const self=isSelf(r),saved=!self&&favorites.has(r.handle.toLowerCase()),limited=!self&&restricted.has(r.handle.toLowerCase()),lost=!self&&!limited&&lostBlue.has(r.handle.toLowerCase()),meet=showUnconnected&&!self&&!saved&&!limited&&!lost&&unconnected.has(r.marker)&&warningState!==location.pathname;const appearance=[self,saved,limited,lost,meet].join(':');if(r.appearance===appearance)continue;r.appearance=appearance;r.button.removeAttribute('title');r.button.setAttribute('aria-label',self?'蓝朋友 · 进入蓝友空间':limited?'蓝朋友 · 账号暂时受限，关系待核实':lost?'蓝朋友 · 渣蓝（本机记录）':saved?'蓝朋友 · 已特别关注':'蓝朋友 · 查看名片与特别关注');r.button.setAttribute('aria-pressed',String(saved));
  if(r.text){r.text.dataset.tone=limited?'limited':lost?'lost':saved?'favorite':meet?'unconnected':'normal';r.text.textContent=self?'进入蓝友空间':limited?'暂时受限':lost?'渣蓝':saved?'已特别关注':meet?'未浇蓝朋友':'加入特别关注';r.text.hidden=!meet&&!limited&&!lost&&r.root.dataset.testid!=='UserName';r.text.title=meet?'你们暂未关注彼此':limited?'此账号暂时受限，无法确认当前关系。':lost?'本机历史：曾检测到对方取消互关；不代表取关先后。':'';r.text.setAttribute('aria-pressed',String(saved))}
 }}
 function refresh(force=true){forceQueued=forceQueued||force;if(refreshQueued||scrolling||excluded())return;refreshQueued=true;idle(deadline=>{refreshQueued=false;if(scrolling||excluded())return;const force=forceQueued;if(!force&&!pendingRecords(false).length&&deadline?.didTimeout)return;if(force||pendingRecords().length){const wait=moving?120-(performance.now()-lastReadAt):0;if(wait>0){if(!readTimer)readTimer=setTimeout(()=>{readTimer=null;refresh(false)},wait);return}forceQueued=false;void readState(force,!deadline?.didTimeout)}else paint()})}
 async function readState(force=true,allowPrefetch=true){
  if(!alive()||excluded())return;if(stateBusy){forceQueued=forceQueued||force;stateAgain=true;return}stateBusy=true;lastReadAt=performance.now();const started=location.href,observer=document.querySelector('[data-testid=AppTabBar_Profile_Link]')?.getAttribute('href');
  const pending=pendingRecords(allowPrefetch),visible=pending.filter(r=>inView.has(r.root));
  const batch=(visible.length?visible.slice(0,moving?2:4):pending.slice(0,1)).map(r=>({marker:r.marker,handle:r.handle,key:cacheKey(r)})),generation=cacheEpoch;
  const lightweight=!force&&!!owner;
  try{const result=await send({type:lightweight?'blue-friends:inline-targets':'blue-friends:inline-state',accountId:owner,targets:batch.map(({marker,handle})=>({marker,handle}))});if(generation!==cacheEpoch||started!==location.href||observer!==document.querySelector('[data-testid=AppTabBar_Profile_Link]')?.getAttribute('href'))return;
   if(result.status==='ok'){if(owner&&owner!==result.accountId){invalidate();owner=null;hide();stateAgain=true;return}owner=result.accountId;const matched=new Set((result.unconnected??[]).map(p=>p.marker));for(const r of batch){remember(r.key,matched.has(r.marker));for(const surface of records.values())if(cacheKey(surface)===r.key&&valid(surface))reuse(surface)}if(!lightweight){restricted=new Set((result.restricted??[]).map(p=>p.handle?.toLowerCase()).filter(Boolean));lostBlue=new Set((result.lostBlue??[]).map(p=>p.handle?.toLowerCase()).filter(Boolean));favorites=new Set(result.favorites.map(p=>p.handle?.toLowerCase()).filter(Boolean))}}
   else{invalidate();owner=null;favorites.clear();unconnected.clear();lostBlue.clear();restricted.clear();hide()}paint();
  }catch{invalidate();owner=null;favorites.clear();unconnected.clear();lostBlue.clear();restricted.clear();paint()}finally{stateBusy=false;if(stateAgain){stateAgain=false;refresh(false)}else if(batch.length&&batch.every(r=>relationCache.has(r.key))&&pendingRecords().length)refresh(false)}
 }
 const errors={ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',ACCOUNT_NOT_READY:'暂时无法确认登录账号，请稍后重试。',ACCOUNT_CHANGED:'账号或目标已变化，请重新打开。',PAGE_CHANGED:'页面已变化，请重新打开。',TARGET_UNVERIFIED:'暂时无法核实此用户，请到其主页重试。',PERMISSION_REQUIRED:'请先在蓝朋友中连接 X。'};
 async function show(r,direct=false){
  if(!alive())return;
  if(!direct&&active===r&&panel){cancelClose();return}hide();if(!valid(r))return;const ticket=epoch;active=r;
  panel=document.createElement('span');panel.dataset.bfInlinePanel='';panel.dataset.bfOwner=extensionOwner;panel.style.cssText='position:fixed;z-index:2147483645';const shadow=panel.attachShadow({mode:'open'});
  shadow.innerHTML='<style>:host{color-scheme:light dark;font:14px/1.5 system-ui}section{box-sizing:border-box;width:300px;max-width:calc(100vw - 24px);padding:18px;border:1px solid #c7d8ef;border-radius:18px;background:light-dark(#fff,#17212d);color:light-dark(#19304e,#edf4ff);box-shadow:0 10px 36px #102e5133}header{display:flex;align-items:center;justify-content:space-between;gap:12px}b{font-size:15px}p{margin:10px 0;color:light-dark(#61718b,#b4c4d9);font-size:13px}button{font:600 14px system-ui;cursor:pointer;border:1px solid #b8cdf2;border-radius:10px;padding:9px 12px;background:light-dark(#eef4ff,#243c58);color:light-dark(#2362d5,#bed6ff)}button:disabled{opacity:.55;cursor:default}button:focus-visible{outline:2px solid #498cff;outline-offset:2px}header button{padding:3px 8px;border:0;background:none}#toggle{width:100%}[hidden]{display:none!important}small{display:block;margin-top:8px;color:light-dark(#61718b,#b4c4d9)}</style><section role="dialog" aria-label="蓝朋友名片"><header><b>蓝朋友</b><button aria-label="关闭">×</button></header><p id="identity"></p><button id="toggle" disabled>正在核实…</button><small id="detected-at" hidden></small><small role="status">仅保存在本机；加入后清理时保留。</small></section>';
  shadow.querySelector('#identity').textContent='@'+r.handle;shadow.querySelector('header button').onclick=hide;document.documentElement.append(panel);
  panel.addEventListener('pointerenter',cancelClose);panel.addEventListener('pointerleave',closeSoon);panel.addEventListener('focusin',cancelClose);
  panel.addEventListener('focusout',()=>{setTimeout(()=>{if(panel&&!panel.shadowRoot.activeElement&&!r.host.shadowRoot.activeElement)closeSoon()},0)});
  updateTheme();placePanel();
  const current=()=>ticket===epoch&&active===r&&valid(r),button=shadow.querySelector('#toggle'),status=shadow.querySelector('[role=status]');
  if(isSelf(r)){
   shadow.querySelector('header b').textContent='我的蓝友空间';button.textContent='进入蓝友空间';button.disabled=false;status.textContent='查看检测结果，管理你的蓝友关系。';
   const enter=async()=>{if(!current()||button.disabled)return;button.disabled=true;try{await openSpace();if(current())hide()}catch{if(current()){status.textContent='打开未完成，请重试。';button.disabled=false}}};
   button.onclick=e=>{if(e.isTrusted)void enter()};if(direct)await enter();return;
  }
  let person;
  function render(){const time=shadow.querySelector('#detected-at');time.hidden=!person.lostBlue;time.textContent=person.lostBlue?'检测记录时间：'+(Number.isSafeInteger(person.lostBlueDetectedAt)?new Date(person.lostBlueDetectedAt).toLocaleString('zh-CN',{hour12:false}):'未记录'):'';button.hidden=!!person.lostBlue||person.accountStatus==='restricted';shadow.querySelector('header b').textContent=person.lostBlue?'渣蓝 · 本机记录':'蓝朋友';button.textContent=person.favorite?'取消特别关注':'加入特别关注';button.disabled=false;button.setAttribute('aria-pressed',String(person.favorite));shadow.querySelector('#identity').textContent=person.name+' · @'+person.handle;status.textContent=person.accountStatus==='restricted'?'此账号暂时受限，当前关系无法确认；已移出渣蓝及未回关清理名单。':person.lostBlue?(person.unfollowed?'你已取关，保留此前的渣蓝记录。':'曾互关，现对方未关注你。')+'检测记录时间不代表实际取关时间或先后。':person.favorite?'已特别关注，清理时会保留。':'仅保存清理保护，不会自动关注对方。'}
  async function save(){
   if(!current()||button.disabled||!person)return;button.disabled=true;saving=true;button.setAttribute('aria-busy','true');
   if(r.text){r.appearance=null;r.text.textContent='正在核验中…';r.text.setAttribute('aria-busy','true')}
   r.button.setAttribute('aria-label','蓝朋友 · 正在核验特别关注');status.textContent='正在核验…';
   try{const result=await send({type:'blue-friends:inline-favorite',marker:r.marker,handle:r.handle,accountId:person.accountId,personId:person.personId,enabled:!person.favorite});if(!current())return;
    if(result.status!=='ok')throw Error(result.reason);person=result;render();if(person.favorite)favorites.add(r.handle.toLowerCase());else favorites.delete(r.handle.toLowerCase());paint();
   }catch(e){if(current()){status.textContent=errors[e.message]||'保存未完成，请重新打开后重试。';button.disabled=true;paint()}}finally{saving=false;button.removeAttribute('aria-busy');r.text?.removeAttribute('aria-busy')}
  }
  button.onclick=event=>{if(event.isTrusted)void save()};
  try{const result=await send({type:'blue-friends:inline-person',marker:r.marker,handle:r.handle});if(!current())return;if(result.status!=='ok')throw Error(result.reason);person=result;render();if(direct&&!person.favorite&&!person.lostBlue&&person.accountStatus!=='restricted')await save()}
  catch(e){if(current()){button.textContent='暂不可操作';status.textContent=errors[e.message]||'暂时无法读取，请重新打开后重试。'}}
 }
 function position(root,host){
  const badge=root.querySelector('[data-testid="icon-verified"],[data-icon="icon-verified-business-color"],[data-icon="icon-verified-premium-color"]');
  const name=[...root.querySelectorAll('a[href]')].find(a=>a.textContent.trim()&&!a.textContent.trim().startsWith('@'));
  if(!badge){
   // A name link can wrap both nickname and @handle; never append to that outer column.
   const container=name||(root.dataset.testid==='UserName'?root.firstElementChild:null);
   if(container){
    const walker=document.createTreeWalker(container,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.textContent.trim()&&!n.textContent.trim().startsWith('@')&&!n.parentElement.closest('[data-bf-inline],script,style')?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT});
    const text=walker.nextNode();
    if(text){const nickname=text.parentElement;if(host.parentElement!==nickname||nickname.lastChild!==host)nickname.append(host);return;}
   }
  }
  let anchor=badge||name;
  if(anchor){
   // Stay inside the actual horizontal name row, not after an outer link containing both name and @handle.
   for(let node=anchor.parentElement;node&&root.contains(node);node=node.parentElement){const css=getComputedStyle(node);if(['flex','inline-flex'].includes(css.display)&&css.flexDirection.startsWith('row')){while(anchor.parentElement!==node)anchor=anchor.parentElement;break}if(node===root)break}
   if(anchor.namespaceURI==='http://www.w3.org/2000/svg'&&anchor.tagName.toLowerCase()!=='svg')anchor=anchor.closest('svg');
   if(anchor&&anchor!==root){if(anchor.nextSibling!==host)anchor.after(host);return}
  }
  const row=root.firstElementChild||root;if(host.parentElement!==row)row.append(host);
 }
 const relationViewOf=root=>[...root.querySelectorAll('[data-testid$="-follow"],[data-testid$="-unfollow"],[data-testid="userFollowIndicator"]')].map(n=>n.getAttribute('data-testid')).join(',');
 function mount(root){
  const handle=handleOf(root);if(!handle)return;
  let r=records.get(root);
  for(const n of root.querySelectorAll('[data-bf-inline]'))if((n.closest('[data-testid=UserCell]')||n.closest(personSelector))===root&&ownedNode(n)&&n!==r?.host)n.remove();
  if(r&&r.handle===handle&&r.host.isConnected){position(root,r.host);return;}
  if(r){if(active===r)hide();visibility.unobserve(root);nearby.unobserve(root);nearView.delete(root);inView.delete(root);r.host.remove();unconnected.delete(r.marker);records.delete(root)}
  const marker=crypto.randomUUID();root.setAttribute('data-bf-person',marker);
  const host=document.createElement('span');host.setAttribute('data-bf-inline','');host.dataset.bfOwner=extensionOwner;host.style.cssText='display:inline-flex;vertical-align:middle;flex-shrink:0;margin-left:4px;position:relative;align-items:center;white-space:nowrap;line-height:1;align-self:center';
  const shadow=host.attachShadow({mode:'open'});shadow.innerHTML='<style>:host{color-scheme:light dark}button{display:inline-flex;align-items:center;justify-content:center;cursor:pointer;border:0;background:transparent;color:#3982fa;padding:2px;border-radius:6px;vertical-align:middle}button:hover{background:#3982fa20}button:focus-visible{outline:2px solid #3982fa}button[aria-pressed=true]{color:#d39b17}#brand[aria-pressed=true] svg>rect{fill:#d39b17}#brand[aria-pressed=true]:hover{background:#d39b1720}#brand[aria-pressed=true]:focus-visible{outline-color:#d39b17}[hidden]{display:none!important}#text{font:500 11px/1.6 system-ui;padding:2px 6px;margin-left:4px;border:0;border-radius:6px;color:light-dark(#2463cc,#9fc4ff);background:light-dark(#edf3ff,#192c46);white-space:nowrap}#text[data-tone=unconnected]{color:light-dark(#007f83,#74e4d6);background:light-dark(#dcf8f2,#123b3b)}#text[data-tone=favorite]{color:light-dark(#8f6611,#e6b75a);background:light-dark(#fff6df,#302619)}#text[data-tone=lost]{color:light-dark(#a35360,#f0a6b1);background:light-dark(#fbecee,#39252b)}#text[data-tone=limited]{color:light-dark(#65738a,#b7c1cf);background:light-dark(#eef1f5,#28303c)}</style><button type="button" id="brand" aria-label="蓝朋友 · 查看名片与特别关注">'+icon+'</button>';
  const button=shadow.querySelector('#brand');let text;
  {text=document.createElement('button');text.type='button';text.id='text';text.textContent='加入特别关注';text.hidden=root.dataset.testid!=='UserName';shadow.append(text)}
  host.style.colorScheme=lastTheme||theme();
  r={root,host,handle,marker,button,text,relationView:relationViewOf(root)};records.set(root,r);if(/(?:-unfollow|userFollowIndicator)/.test(r.relationView)){invalidate(r.handle);remember(cacheKey(r),false)}reuse(r);paint([r]);position(root,host);visibility.observe(root);nearby.observe(root);
  host.addEventListener('click',e=>{e.preventDefault();e.stopPropagation()});
  button.addEventListener('pointerenter',e=>{if(e.isTrusted&&e.pointerType!=='touch')hoverOpen(r)});
  host.addEventListener('pointerleave',closeSoon);
  button.addEventListener('focus',()=>{cancelClose();void show(r)});
  host.addEventListener('focusout',()=>{setTimeout(()=>{if(!host.shadowRoot.activeElement&&!panel?.shadowRoot.activeElement)closeSoon()},0)});
  button.addEventListener('click',e=>{if(e.isTrusted){e.preventDefault();e.stopPropagation();void show(r)}});
  text?.addEventListener('click',e=>{if(e.isTrusted){e.preventDefault();e.stopPropagation();void show(r,r.text.dataset.tone!=='unconnected')}});paint([r]);
 }
 function scan(){timer=null;if(!alive())return;let changed=false;if(excluded()){hide();for(const r of records.values())r.host.remove();records.clear();return}
  const observer=document.querySelector('[data-testid=AppTabBar_Profile_Link]')?.getAttribute('href')||'';if(observer!==observerPath){invalidate();observerPath=observer;owner=null;favorites.clear();unconnected.clear();lostBlue.clear();restricted.clear();hide();paint();void refresh()}
  if(url!==location.href){cacheEpoch++;url=location.href;hide();void refresh()}
  const warning=[...document.querySelectorAll('[data-testid=primaryColumn] [role=heading],[data-testid=primaryColumn] h1,[data-testid=primaryColumn] h2,[data-testid=primaryColumn] [data-testid=emptyState]')].some(n=>!n.closest('article,[data-testid=UserDescription],[data-testid=UserCell],[role=dialog]')&&/^(?:警告[：:]\s*)?(?:此账号暂时受限|此帳戶暫時受限|Caution: This account is temporarily restricted)/i.test(n.textContent?.trim()??''))?location.pathname:'';if(warning!==warningState){warningState=warning;if(warning)void refresh()}
  for(const [root,r]of records)if(!root.isConnected){if(active===r)hide();unconnected.delete(r.marker);visibility.unobserve(root);nearby.unobserve(root);nearView.delete(root);inView.delete(root);records.delete(root)}
  const sliceStart=performance.now();let processed=0;for(const root of dirtyRoots){
   if(processed>=(moving?2:8)||performance.now()-sliceStart>4)break;dirtyRoots.delete(root);processed++;if(!root.isConnected)continue;
   if(root.closest('[data-testid="UserCell"]')!==root&&root.closest('[data-testid="UserCell"]'))continue;const before=records.get(root);mount(root);const current=records.get(root),view=relationViewOf(root);if(current&&(current!==before||current.relationView!==view)){if(current===before)invalidate(current.handle);current.relationView=view;if(/(?:-unfollow|userFollowIndicator)/.test(view))remember(cacheKey(current),false);for(const surface of records.values())if(cacheKey(surface)===cacheKey(current))reuse(surface);changed=true}
  }
  const signature=visibleRecords().map(r=>r.marker+':'+r.relationView).join('|');if(signature!==visibleSignature){visibleSignature=signature;changed=true}if(changed){const pending=pendingRecords();paint();if(pending.length)void refresh(false)}updateTheme();if(active&&!valid(active))hide();if(dirtyRoots.size)schedule();
 }
 const schedule=()=>{if(!alive())return;if(!timer)timer=setTimeout(()=>idle(()=>{if(scrolling){timer=null;return}scan()}),24)};
 const collect=node=>{if(node?.nodeType!==1)return;const parent=node.closest(personSelector);if(parent)dirtyRoots.add(parent);for(const root of node.querySelectorAll(personSelector))dirtyRoots.add(root)};
 // Use the actual interval within a scroll burst: capping it at 100ms
 // misclassifies 100px / 200ms reading as fast scrolling and starves reads.
 window.addEventListener('scroll',event=>{const target=event.target===document||event.target===window?document.scrollingElement:event.target;if(!target)return;const now=performance.now(),y=target.scrollTop,x=target.scrollLeft,prior=scrollSamples.get(target),distance=prior?Math.hypot(y-prior.y,x-prior.x):Math.hypot(y,x);moving=true;if(distance>0)scrolling=distance/Math.max(16,prior&&now-prior.at<=240?now-prior.at:16)>.7;scrollSamples.set(target,{x,y,at:now});if(!scrolling){if(dirtyRoots.size)schedule();refresh(false)}clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{scrollTimer=null;scrolling=false;moving=false;if(excluded())return;if(dirtyRoots.size)schedule();refresh(false)},240)},{passive:true,capture:true});

 new MutationObserver((changes,watcher)=>{if(!alive()){watcher.disconnect();return}let changed=false;for(const m of changes){const target=m.target.nodeType===1?m.target:m.target.parentElement;if(target?.closest('[data-bf-inline]'))continue;if(m.type==='childList'&&[...m.addedNodes,...m.removedNodes].length&&[...m.addedNodes,...m.removedNodes].every(n=>n.nodeType===1&&n.matches('[data-bf-inline]'))){const root=target?.closest('[data-testid=UserCell]')||target?.closest(personSelector),current=root&&records.get(root);if(root&&[...m.addedNodes].some(n=>ownedNode(n)&&n!==current?.host)){dirtyRoots.add(root);changed=true}continue;}changed=true;const parent=target?.closest(personSelector);if(parent)dirtyRoots.add(parent);for(const node of m.addedNodes)collect(node)}if(changed)schedule()}).observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href','class','style','data-testid']});

 document.addEventListener('pointerdown',e=>{if(e.target.closest?.('[data-testid$="-follow"],[data-testid$="-unfollow"],[data-testid="confirmationSheetConfirm"]')){const root=e.target.closest(personSelector);invalidate(root?handleOf(root):null);paint();schedule();refresh(false)}if(panel&&!e.composedPath().includes(panel)&&!e.composedPath().includes(active?.host))hide()},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()},true);
 window.addEventListener('popstate',()=>{schedule();void refresh()});window.addEventListener('focus',()=>{cacheEpoch++;for(const c of relationCache.values())c.until=0;schedule();void refresh()});
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes[inlineSettingsKey]){showUnconnected=changes[inlineSettingsKey].newValue?.showUnconnected!==false;invalidate();paint();refresh();}if(area==='local'&&(changes['blue-friends:favorites-changed']||Object.keys(changes).some(k=>k.startsWith('blue-friends:account-changed:')))){if(!saving)hide();if(Object.keys(changes).some(k=>k==='blue-friends:account-changed:'+owner))invalidate();void refresh()}});
 void chrome.storage.local.get(inlineSettingsKey).then(data=>{showUnconnected=data[inlineSettingsKey]?.showUnconnected!==false;invalidate();paint();refresh()}).catch(()=>{});
 collect(document.documentElement);scan();void refresh();
})();
