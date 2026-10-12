(function(){
// Serializable MAIN-world response observer. No request replay, headers or cookies.
// Controller must reserve a durable budget before arm and verify document/account
// independently before accepting take(). Text is transient, never a public proof.
function installFollowingResponseTap(config,env=globalThis){
 const {url,accountId}=config||{};let expiresAt=config?.expiresAt;
 if(typeof url!=='string'||env.location.href!==url||!/^\d{1,25}$/.test(accountId||'')||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt-Date.now()>300000)throw Error('INVALID_TAP_SCOPE');
 const pageURL=new URL(url);if(pageURL.origin!=='https://x.com'||!/^\/[A-Za-z0-9_]{1,15}\/(following|followers)$/.test(pageURL.pathname)||!/^[a-f0-9]{32}$/.test(pageURL.searchParams.get('bf_task')||''))throw Error('INVALID_TAP_SCOPE');
 const operation=pageURL.pathname.endsWith('/followers')?'Followers':'Following';
 const proto=env.XMLHttpRequest.prototype,originalOpen=proto.open,originalSend=proto.send,originalFetch=env.fetch;
 const requests=new WeakMap(),listeners=new Set(),tokens=new Set();let state='idle',lease=null,packet=null,error=null,reader=null,lastAcknowledgedToken=null,lastRenewal=null,conflict=false,lastAcknowledgedCursor;
 function close(reason='stopped'){
  state='closed';error=reason;lease=null;packet=null;
  if(env.fetch===wrappedFetch)env.fetch=originalFetch;if(proto.open===wrappedOpen)proto.open=originalOpen;if(proto.send===wrappedSend)proto.send=originalSend;
  for(const clean of [...listeners])clean();listeners.clear();
  if(reader){void reader.cancel().catch(()=>{});reader=null;}
  env.removeEventListener('pagehide',onPageHide);
 }
 function live(){if(state==='closed')return false;if(Date.now()>=expiresAt||env.location.href!==url){close('scope-expired');return false;}return true;}
 function scope(value){try{const u=new URL(value,url);if(u.origin!=='https://x.com'||!/^\/i\/api\/graphql\/[^/]+\/(Following|Followers)$/.test(u.pathname)||u.pathname.split('/').at(-1)!==operation)return null;const raw=u.searchParams.get('variables');if(!raw||raw.length>16000)return null;const v=JSON.parse(raw);if(v.userId!==accountId||!(v.cursor==null||typeof v.cursor==='string'&&v.cursor.length<=4096))return null;return {cursor:v.cursor??null};}catch{return null;}}
 function begin(request){
  if(!live()||!request)return null;
  // Observe actual scoped pagination, never wheel/scroll events. A duplicate
  // current/acknowledged request cannot advance past an uncollected cursor.
  if((state==='armed'||state==='buffered'&&packet?.status===429)&&request.cursor===lease.cursor){state='receiving';packet=null;return {...lease};}
  if(tokens.size&&request.cursor!==lease?.cursor&&request.cursor!==lastAcknowledgedCursor)conflict=true;
  return null;
 }
 function valid(ticket){return live()&&state==='receiving'&&lease?.token===ticket.token;}
 function finish(ticket,status,text){if(!valid(ticket))return;if(typeof text!=='string'||text.length>2000000||new TextEncoder().encode(text).length>2000000){close('response-too-large');return;}packet={token:ticket.token,requestedUserId:accountId,requestCursor:ticket.cursor,status,text};state='buffered';}
 function wrappedOpen(method,value,...rest){const result=Reflect.apply(originalOpen,this,[method,value,...rest]);requests.set(this,scope(value));return result;}
 function wrappedSend(...args){
  const ticket=begin(requests.get(this));
  if(ticket){const xhr=this;const clean=()=>{xhr.removeEventListener('load',load);xhr.removeEventListener('error',failed);xhr.removeEventListener('abort',failed);xhr.removeEventListener('timeout',failed);listeners.delete(clean);};
   const load=()=>{clean();if(!valid(ticket))return;try{const finalScope=scope(xhr.responseURL);if(!finalScope||finalScope.cursor!==ticket.cursor){close('response-url-changed');return;}if(xhr.responseType&&xhr.responseType!=='text'){close('unsupported-response-type');return;}finish(ticket,xhr.status,xhr.responseText);}catch{close('response-read-failed');}};
   const failed=()=>{clean();if(valid(ticket))close('request-failed');};listeners.add(clean);xhr.addEventListener('load',load);xhr.addEventListener('error',failed);xhr.addEventListener('abort',failed);xhr.addEventListener('timeout',failed);
  }
  try{return Reflect.apply(originalSend,this,args)}catch(e){if(ticket&&valid(ticket))close('request-failed');throw e;}
 }
 function wrappedFetch(...args){
  const input=args[0];const ticket=begin(scope(typeof input==='string'||input instanceof URL?String(input):input?.url));
  let promise;try{promise=Reflect.apply(originalFetch,this,args)}catch(e){if(ticket&&valid(ticket))close('request-failed');throw e;}
  if(ticket)void promise.then(async response=>{
   if(!valid(ticket))return;const responseScope=scope(response.url);if(!responseScope||responseScope.cursor!==ticket.cursor){close('response-url-changed');return;}
   try{
    reader=response.clone().body.getReader();const localReader=reader;const chunks=[];let size=0;
    while(valid(ticket)){const next=await localReader.read();if(!valid(ticket))return;if(next.done)break;size+=next.value.byteLength;if(size>2000000){close('response-too-large');return;}chunks.push(next.value);}
    if(!valid(ticket))return;reader=null;const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}finish(ticket,response.status,new TextDecoder().decode(bytes));
   }catch{if(valid(ticket))close('response-read-failed');}
  },()=>{if(valid(ticket))close('request-failed');}).catch(()=>{if(valid(ticket))close('response-read-failed');});
  // Return the original promise, never replace the page's network result.
  return promise;
 }
 function onPageHide(){close('pagehide')}
 env.fetch=wrappedFetch;proto.open=wrappedOpen;proto.send=wrappedSend;env.addEventListener('pagehide',onPageHide);
 return {
  status(){live();return {state,error,hasPacket:!!packet,paginationConflict:conflict};},
  arm({token,cursor=null}){if(live()&&['armed','receiving','buffered'].includes(state)&&lease?.token===token&&lease.cursor===cursor)return;if(!live())throw Error('TAP_CLOSED');if(state!=='idle'||typeof token!=='string'||!token||tokens.has(token)||!(cursor===null||typeof cursor==='string'&&cursor.length>0&&cursor.length<=4096))throw Error('INVALID_TAP_LEASE');tokens.add(token);lease={token,cursor};state='armed';},
  retryRateLimit({token,cursor}){
   if(!live())throw Error('TAP_CLOSED');
   if(conflict)throw Error('PAGINATION_CONFLICT');
   if(lease?.token!==token||lease.cursor!==cursor||!['armed','receiving','buffered'].includes(state))throw Error('RESPONSE_RECEIPT_MISMATCH');
   // Only discard an explicit 429. A later same-cursor response may already exist.
   if(state==='buffered'&&packet.status===429){packet=null;state='armed';}
   return {state};
  },
  take({token}){if(!live()||state!=='buffered'||token!==lease?.token)throw Error('PACKET_UNAVAILABLE');return {...packet};},
  acknowledge({token}){if(live()&&state==='idle'&&token===lastAcknowledgedToken)return;if(!live()||state!=='buffered'||token!==lease?.token)throw Error('STALE_TAP_ACK');lastAcknowledgedToken=token;lastAcknowledgedCursor=lease.cursor;packet=null;lease=null;state='idle';},
  renew({token,previousExpiresAt,nextExpiresAt}){
   if(!live())throw Error('TAP_CLOSED');
   if(state!=='idle'||!lastAcknowledgedToken||token!==lastAcknowledgedToken)throw Error('INVALID_TAP_RENEWAL');
   if(lastRenewal?.token===token&&lastRenewal.previousExpiresAt===previousExpiresAt&&lastRenewal.nextExpiresAt===nextExpiresAt&&expiresAt===nextExpiresAt)return {expiresAt};
   if(previousExpiresAt!==expiresAt||!Number.isSafeInteger(nextExpiresAt)||nextExpiresAt<=expiresAt||nextExpiresAt-Date.now()>300000)throw Error('INVALID_TAP_RENEWAL');
   expiresAt=nextExpiresAt;lastRenewal={token,previousExpiresAt,nextExpiresAt};return {expiresAt};
  },
  close
 };
}

// Bundled as a classic document_start script by build_extension.py.
function startFollowingBootstrap(env=globalThis){
 const url=new URL(env.location.href),marker=url.searchParams.get('bf_task');
 if(!/^[a-f0-9]{32}$/.test(marker||''))return null;
 const key=`__blueFriendsFollowing_${marker}`;
 if(Object.prototype.hasOwnProperty.call(env,key))return null;
 const token=url.searchParams.get('bf_token'),expiry=url.searchParams.get('bf_until');
 if(typeof token!=='string'||!token||token.length>100||!/^\d{1,16}$/.test(expiry||''))return null;
 let tap;
 try{tap=installFollowingResponseTap({url:env.location.href,accountId:url.searchParams.get('bf_account'),expiresAt:Number(expiry)},env);tap.arm({token,cursor:null});Object.defineProperty(env,key,{value:tap,configurable:true});}
 catch{tap?.close('bootstrap-failed');return null;}
 return {key};
}

startFollowingBootstrap();
})();
