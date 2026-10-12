// Serializable MAIN-world adapter for already-rendered cards. No network or actions.
// The worker must independently bind observer ID and document before/after this read.
export function readComponentRelations({handle,targets,deadline,allowUnfollowed=false},root=document){
 const validId=id=>typeof id==='string'&&/^\d{1,25}$/.test(id);
 if(typeof allowUnfollowed!=='boolean'||!/^[A-Za-z0-9_]{1,15}$/.test(handle||'')||!Array.isArray(targets)||targets.length>20||targets.some(t=>!validId(t.id))||new Set(targets.map(t=>t.id)).size!==targets.length||!Number.isFinite(deadline))throw Error('INVALID_COMPONENT_SCOPE');
 const own=(o,k)=>{if(!o||typeof o!=='object')return undefined;const d=Object.getOwnPropertyDescriptor(o,k);return d&&'value' in d?d.value:undefined};
 const profile=root.querySelector('[data-testid="AppTabBar_Profile_Link"]');
 if(!profile)return {reason:'ACCOUNT_NAVIGATION_UNAVAILABLE',rows:[]};
 if(profile?.getAttribute('href')?.toLowerCase()!==`/${handle.toLowerCase()}`)return {reason:'account-mismatch',rows:[]};
 const rows=[];
 for(const target of targets){
  if(Date.now()>=deadline)return {reason:'deadline',rows};
  const result={id:target.id,handle:null,following:null,followedBy:null,blue:null,reason:'unavailable'};
  const selector=allowUnfollowed?`button:is([data-testid="${target.id}-unfollow"],[data-testid="${target.id}-follow"])`:`button[data-testid="${target.id}-unfollow"]`;
  const buttons=root.querySelectorAll(`[data-testid="primaryColumn"] ${selector}`);
  if(buttons.length!==1){rows.push({...result,reason:allowUnfollowed&&buttons.length===0?'target-not-rendered':'ambiguous-target'});continue}
  const cell=buttons[0].closest('[data-testid="UserCell"]');
  if(!cell||cell.querySelectorAll(allowUnfollowed?'button:is([data-testid$="-unfollow"],[data-testid$="-follow"])':'button[data-testid$="-unfollow"]').length!==1){rows.push({...result,reason:'ambiguous-target'});continue}
  const paths=new Set();for(const a of cell.querySelectorAll('a[href]')){const m=/^\/([A-Za-z0-9_]{1,15})$/.exec(a.getAttribute('href')||'');if(m)paths.add(m[1].toLowerCase())}
  const keys=Object.keys(cell).filter(k=>k.startsWith('__reactFiber$'));
  if(keys.length!==1){rows.push({...result,reason:'component-unavailable'});continue}
  let fiber=own(cell,keys[0]),conflict=false,restricted=false,depth=0;const seen=new Set(),candidates=[],views=[];
  for(;fiber&&depth<18;depth++,fiber=own(fiber,'return')){
   if(Date.now()>=deadline)return {reason:'deadline',rows};
   if(seen.has(fiber)){conflict=true;break}seen.add(fiber);
   const props=own(fiber,'memoizedProps');if(!props||own(props,'userId')!==target.id)continue;
   const view=own(props,'isFollowedBy');if(typeof view==='boolean')views.push(view);
   const user=own(props,'user');if(user===undefined)continue;
   const id=own(user,'id_str'),name=own(user,'screen_name'),following=own(user,'following'),followedBy=own(user,'followed_by');
   if(id!==target.id||typeof name!=='string'||!/^[A-Za-z0-9_]{1,15}$/.test(name)||!paths.has(name.toLowerCase())||(target.handle&&name.toLowerCase()!==target.handle.toLowerCase())){conflict=true;continue}
   if(own(user,'suspended')===true||['fake_account','temporarily_restricted'].includes(own(user,'profile_interstitial_type'))){restricted=true;result.handle=name;continue}
   if(typeof following!=='boolean'||typeof followedBy!=='boolean'){conflict=true;continue}
   const rawBlue=own(user,'is_blue_verified'),type=own(user,'verified_type');
   const verification=type==='Business'?'gold':type==='Government'?'grey':type?'unknown':rawBlue===true?'blue':'unknown';
   const blue=verification==='gold'||verification==='grey'?false:type?null:rawBlue;
   candidates.push({handle:name,following,followedBy,...(verification!=='unknown'?{verification}:{}),blue:typeof blue==='boolean'?blue:null});
  }
  const first=candidates[0];
  if(restricted)Object.assign(result,{reason:'account-restricted',accountStatus:'restricted',observedAt:Date.now()});
  else if(conflict||candidates.some(c=>c.handle.toLowerCase()!==first.handle.toLowerCase()||c.following!==first.following||c.followedBy!==first.followedBy))result.reason='component-conflict';
  else if(!first)result.reason='explicit-fields-unavailable';
  else if(first.following!==(buttons[0].getAttribute('data-testid')===`${target.id}-unfollow`)||!views.length||views.some(v=>v!==first.followedBy))result.reason='view-conflict';
  else{
   const marker=cell.querySelector('[data-testid="userFollowIndicator"]')?.textContent?.trim();
   if(['关注了你','Follows you'].includes(marker)&&!first.followedBy)result.reason='marker-conflict';
   else Object.assign(result,first,{blue:candidates.every(c=>c.blue===first.blue&&c.verification===first.verification)?first.blue:null,verification:candidates.every(c=>c.verification===first.verification&&c.blue===first.blue)?first.verification:undefined,reason:'explicit-fields',observedAt:Date.now()});
  }
  // Do not return a value for a detached/replaced card or a changed observer.
  if(!cell.isConnected||buttons[0].closest('[data-testid="UserCell"]')!==cell)return {reason:'document-changed',rows:[]};
  if(profile.getAttribute('href')?.toLowerCase()!==`/${handle.toLowerCase()}`)return {reason:'account-mismatch',rows:[]};
  rows.push(result);
 }
 return {reason:'read',rows};
}
