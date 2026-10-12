// Parse data only: never evaluate JavaScript or return unrelated page fields.
// Sources must be JSON payloads, or the explicitly supported JSON assignment.
export function resolveAccountIdentity(sources,handle,{includeDisplay=false}={}){
 // null selects the already-loaded document; no fetch or navigation is needed.
 if(sources===null){
  let current=null;
  try{const url=new URL(document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')||'', 'https://x.com');
   if(url.origin==='https://x.com'&&!url.username&&!url.password&&!url.search&&!url.hash)current=url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1];
  }catch{}
  if(!current)return {status:'unavailable',reason:'IDENTITY_NOT_FOUND',detail:'ACCOUNT_NAVIGATION_UNAVAILABLE',accountId:null};
  if(current.toLowerCase()!==handle?.toLowerCase())return {status:'unavailable',reason:'ACCOUNT_CHANGED',accountId:null};
  sources=Array.from(document.querySelectorAll('script:not([src])')).map(s=>s.textContent||'').filter(s=>/^\s*window\.__INITIAL_STATE__\s*=/.test(s));
 }
 if(!Array.isArray(sources)||sources.length>32||!/^[A-Za-z0-9_]{1,15}$/.test(handle||''))throw Error('INVALID_IDENTITY_SCOPE');
 const ids=new Set(),avatars=new Set(),names=new Set(),certifications=new Set();let bytes=0,nodes=0,invalidMatch=false;
 for(const source of sources){
  if(typeof source!=='string')throw Error('INVALID_IDENTITY_SOURCE');
  bytes+=source.length;if(bytes>4*1024*1024)return {status:'unavailable',reason:'SOURCE_LIMIT',accountId:null};
  let text=source.trim();
  if(text.startsWith('window.__INITIAL_STATE__')){
   const match=/^window\.__INITIAL_STATE__\s*=\s*/.exec(text);
   if(!match)continue;text=text.slice(match[0].length);
   if(text[0]!=='{')continue;
   let depth=0,quoted=false,escaped=false,end=-1;
   for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue}
    if(c==='"'){quoted=true;continue}
    if(c==='{')depth++;
    if(c==='}'&&--depth===0){end=i+1;break}
   }
   if(end<0||!/^\s*(;|$)/.test(text.slice(end)))continue;
   text=text.slice(0,end);
  }
  let value;try{value=JSON.parse(text)}catch{continue}
  const pending=[value];
  while(pending.length){
   if(++nodes>100000)return {status:'unavailable',reason:'SOURCE_LIMIT',accountId:null};
   const item=pending.pop();if(!item||typeof item!=='object')continue;
   if(!Array.isArray(item)&&typeof item.screen_name==='string'&&item.screen_name.toLowerCase()===handle.toLowerCase()&&Object.hasOwn(item,'id_str')){
    if(typeof item.id_str==='string'&&/^[1-9]\d{0,24}$/.test(item.id_str)){ids.add(item.id_str);if(includeDisplay){
     if(typeof item.name==='string'&&item.name.trim())names.add(item.name.trim().slice(0,200));
     const type=item.verified_type;
     if(type==='Business')certifications.add('gold');
     else if(type==='Government')certifications.add('grey');
     else if(type==null||type===''){if(item.is_blue_verified===true)certifications.add('blue');else if(item.is_blue_verified===false)certifications.add('none')}
    }try{const url=new URL(item.profile_image_url_https);if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&url.hostname==='pbs.twimg.com'&&url.pathname.startsWith('/profile_images/'))avatars.add(url.href)}catch{}}
    else invalidMatch=true;
   }
   for(const child of Object.values(item))if(child&&typeof child==='object')pending.push(child);
  }
 }
 if(ids.size>1||invalidMatch)return {status:'unavailable',reason:'IDENTITY_CONFLICT',accountId:null};
 if(!ids.size)return {status:'unavailable',reason:'IDENTITY_NOT_FOUND',accountId:null};
 return {status:'resolved',handle,accountId:[...ids][0],source:'matched-account-object',...(avatars.size===1?{avatar:[...avatars][0]}:{}),...(includeDisplay&&names.size===1?{name:[...names][0]}:{}),...(includeDisplay&&certifications.size===1?{verification:[...certifications][0]}:{})};
}

// Missing evidence is not evidence of a different account. Callers may wait
// only for NOT_READY, with the same document and ownership still pinned.
export function accountIdentityError(identity,accountId,handle){
 if(identity?.status==='resolved')return identity.accountId===accountId&&identity.handle?.toLowerCase()===handle.toLowerCase()?null:'ACCOUNT_MISMATCH';
 if(identity?.reason==='ACCOUNT_NAVIGATION_UNAVAILABLE')return 'ACCOUNT_NAVIGATION_UNAVAILABLE';
 if(identity?.reason==='ACCOUNT_CHANGED')return 'ACCOUNT_MISMATCH';
 if(identity?.reason==='IDENTITY_NOT_FOUND')return 'ACCOUNT_IDENTITY_NOT_READY';
 if(identity?.reason==='IDENTITY_CONFLICT')return 'ACCOUNT_IDENTITY_CONFLICT';
 if(identity?.reason==='SOURCE_LIMIT')return 'ACCOUNT_IDENTITY_SOURCE_LIMIT';
 return 'ACCOUNT_IDENTITY_UNAVAILABLE';
}
