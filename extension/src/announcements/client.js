const DAY=86400000;
const parts=v=>{if(typeof v!=='string'||!/^\d{1,5}(\.\d{1,5}){2,3}$/.test(v))throw Error('INVALID_VERSION');const p=v.split('.').map(Number);if(p.some(n=>n>65535))throw Error('INVALID_VERSION');return [...p,...Array(4-p.length).fill(0)]};
const compare=(a,b)=>{const x=parts(a),y=parts(b);for(let i=0;i<4;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0};
const time=t=>Number.isSafeInteger(t)&&t>=0&&t<=8.64e15;
export function validateFeed(value){
 if(!value||!time(value.serverTime)||!Array.isArray(value.announcements)||value.announcements.length>200)throw Error('INVALID_FEED');
 const ids=new Set();
 for(const a of value.announcements){
  if(!a||typeof a.id!=='string'||! /^[a-zA-Z0-9_-]{8,100}$/.test(a.id)||ids.has(a.id)||!Number.isSafeInteger(a.publication)||a.publication<1)throw Error('INVALID_ANNOUNCEMENT');ids.add(a.id);
  if(typeof a.title!=='string'||!a.title.trim()||a.title.length>100||typeof a.body!=='string'||!a.body.trim()||a.body.length>5000||!['normal','important'].includes(a.severity))throw Error('INVALID_CONTENT');
  if(!time(a.startsAt)||!time(a.endsAt)||!time(a.publishedAt)||a.endsAt<=a.startsAt||a.publishedAt>value.serverTime)throw Error('INVALID_TIME');
  parts(a.minVersion);if(a.maxVersion!==null){parts(a.maxVersion);if(compare(a.minVersion,a.maxVersion)>0)throw Error('INVALID_VERSION_RANGE')}
  if(a.link!==null){let u;try{u=new URL(a.link)}catch{throw Error('INVALID_LINK')}if(u.protocol!=='https:'||u.username||u.password||a.link.length>2000)throw Error('INVALID_LINK')}
 }
 return structuredClone(value);
}
export const readKey=a=>a.id+':'+a.publication;
export function visibleAnnouncements(state,endpoint,version,now){
 parts(version);const cache=state?.cache;
 if(!cache||cache.endpoint!==endpoint||!time(cache.receivedAt)||now<cache.receivedAt||now-cache.receivedAt>DAY)return [];
 try{validateFeed(cache.feed)}catch{return []}
 const serverNow=cache.feed.serverTime+(now-cache.receivedAt);
 return cache.feed.announcements.filter(a=>a.startsAt<=serverNow&&serverNow<a.endsAt&&compare(version,a.minVersion)>=0&&(a.maxVersion===null||compare(version,a.maxVersion)<=0)).map(a=>({...a,read:!!state.read?.[readKey(a)]}));
}
export class AnnouncementClient{
 constructor({store,endpoint=null,version,fetcher=globalThis.fetch.bind(globalThis),clock=Date.now,timeoutMs=5000}){
  parts(version);if(endpoint){const u=new URL(endpoint);if(u.username||u.password||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname))))throw Error('INVALID_ENDPOINT')}
  Object.assign(this,{store,endpoint,version,fetcher,clock,timeoutMs});this.inflight=null;
 }
 async current(status='cached'){const state=await this.store.read();return {status,items:visibleAnnouncements(state,this.endpoint,this.version,this.clock()),updatedAt:state?.cache?.receivedAt??null}}
 async sync(){
  if(!this.endpoint)return this.current('unconfigured');if(this.inflight)return this.inflight;
  this.inflight=this.fetchUpdate();try{return await this.inflight}finally{this.inflight=null}
 }
 async fetchUpdate(){
  const requestedAt=this.clock(),controller=new AbortController();let timer;
  try{
   const url=new URL(this.endpoint);url.searchParams.set('version',this.version);
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('TIMEOUT'))},this.timeoutMs)});
   const run=async()=>{const response=await this.fetcher(url.href,{signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});if(!response.ok)throw Error('HTTP_ERROR');if(Number(response.headers?.get('content-length'))>3_500_000)throw Error('FEED_TOO_LARGE');const text=await response.text();if(text.length>3_500_000)throw Error('FEED_TOO_LARGE');return {feed:validateFeed(JSON.parse(text)),receivedAt:response.receivedAt,offline:response.offline===true}};
   const result=await Promise.race([run(),timeout]),feed=result.feed,receivedAt=time(result.receivedAt)?result.receivedAt:this.clock();
   await this.store.update(state=>{if(state.cache?.endpoint===this.endpoint&&state.cache.requestedAt>requestedAt)return state;return {...state,cache:{endpoint:this.endpoint,requestedAt,receivedAt,feed}}});
   return this.current(result.offline?'offline':'online');
  }catch{return this.current('offline')}finally{clearTimeout(timer)}
 }
 async claimImportant(canShow=()=>true){
  let claimed=null;const now=this.clock();
  await this.store.update(state=>{
   if(!canShow())return state;
   const item=visibleAnnouncements(state,this.endpoint,this.version,now).filter(a=>a.severity==='important'&&!a.read&&!state.shown?.[readKey(a)]).sort((a,b)=>b.publishedAt-a.publishedAt)[0];
   if(!item)return state;claimed=item;
   const shown=Object.fromEntries(Object.entries({...state.shown,[readKey(item)]:now||1}).sort((a,b)=>b[1]-a[1]).slice(0,2000));
   return {...state,shown};
  });return claimed;
 }
 async markRead(item){
  const key=readKey(item),now=this.clock();
  await this.store.update(state=>{if(!visibleAnnouncements(state,this.endpoint,this.version,now).some(a=>readKey(a)===key))throw Error('ANNOUNCEMENT_NO_LONGER_VISIBLE');const read={...state.read,[key]:now||1};const entries=Object.entries(read).sort((a,b)=>b[1]-a[1]).slice(0,2000);return {...state,read:Object.fromEntries(entries)}});
  return this.current();
 }
}
