// Runs in the extension's own service worker. Each connected audit page may read one profile at a time.
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function readPage(expectedUrl, viewer, id, cutoff) {
  if (location.href !== expectedUrl) return null;
  const link = document.querySelector('[data-testid="AppTabBar_Profile_Link"]');
  if (!link) return null;
  const handle = new URL(link.href, location.origin).pathname.replace(/^\/|\/$/g,'').toLowerCase();
  if (handle !== viewer) return {status:'account'};
  return globalThis.XSuiteActivity30Page?.read(id,cutoff) || null;
}

async function probe(api, {id,handle,viewer}, signal) {
  if (!/^\d{1,25}$/.test(id) || ![handle,viewer].every(h=>typeof h==='string' && /^\w{1,15}$/.test(h))) throw Error('检测账号无效');
  const url = 'https://x.com/'+handle+'/with_replies';
  const tab = await api.tabs.create({url,active:false});
  let taken = false;
  const activated = info => { if (info.tabId === tab.id) taken=true; };
  api.tabs.onActivated.addListener(activated);
  try {
    const deadline = Date.now()+18000;
    do {
      if (signal.aborted || taken) return {status:'stopped'};
      const current = await api.tabs.get(tab.id);
      const href = current.pendingUrl || current.url || '';
      if (href.startsWith('https://x.com/i/flow/login') || href === 'https://x.com/login') return {status:'login'};
      if (current.active || href && href !== 'about:blank' && href !== url) return {status:'stopped'};
      if (current.url === url) {
        const checkedAt=Date.now(),cutoff=checkedAt-30*86400000;
        let frames;
        try {frames=await api.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:readPage,args:[url,viewer,id,cutoff]});}
        catch { /* The profile document may still be loading. */ }
        const r=frames?.find(f=>f.frameId===0)?.result;
        if (r && ['login','rate','account'].includes(r.status)) return {status:r.status};
        if (r?.status==='unknown') return {status:'unknown',reason:r.reason==='identity'?'identity':'incomplete',checkedAt};
        const latest=Number.isSafeInteger(r?.latest) && r.latest>0 && r.latest<=checkedAt ? r.latest : 0;
        if (r?.status==='recent' && latest>=cutoff) return {status:'recent',latest,checkedAt};
        if (r?.status==='quiet' && (r.reason==='zero' || r.reason==='timeline' && latest && latest<cutoff))
          return {status:'quiet',reason:r.reason,latest,checkedAt};
      }
      await wait(550);
    } while (Date.now()<deadline);
    return {status:'unknown',reason:'timeout',checkedAt:Date.now()};
  } finally {
    try {
      const current=await api.tabs.get(tab.id), href=current.pendingUrl || current.url;
      if (!taken && !current.active && (href===url || href==='about:blank' || href?.startsWith('https://x.com/i/flow/login'))) await api.tabs.remove(tab.id);
    } catch { /* The user may already have closed it. */ }
    api.tabs.onActivated.removeListener(activated);
  }
}

export function installActivity30(api) {
  api.runtime.onConnect.addListener(port=>{
    if (port.name!=='x-suite:activity30') return;
    if (port.sender?.id!==api.runtime.id || port.sender.url?.split('#')[0]!==api.runtime.getURL('ui/index.html')) {port.disconnect();return;}
    const stop=new AbortController();
    port.onDisconnect.addListener(()=>stop.abort());
    let busy=false;
    port.onMessage.addListener(async target=>{
      if (busy) return;
      busy=true;
      try {
        const result=await probe(api,target,stop.signal);
        if (!stop.signal.aborted) port.postMessage(result);
      } catch { if (!stop.signal.aborted) port.postMessage({status:'stopped'}); }
      finally {busy=false;}
    });
  });
}
