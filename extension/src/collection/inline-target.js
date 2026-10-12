// Read only the clicked surface's loaded React data; no requests or app actions.
export function readInlineTarget({marker,handle,observer,url,targets},root=document){
 if(Array.isArray(targets))return targets.slice(0,50).map(t=>({marker:t.marker,person:readInlineTarget({marker:t.marker,handle:t.handle,observer,url},root)}));
 if(!/^[a-f0-9-]{36}$/.test(marker||'')||!/^[A-Za-z0-9_]{1,15}$/.test(handle||'')||location.href!==url)return null;
 if(root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.toLowerCase()!==`/${observer.toLowerCase()}`)return null;
 const regions=root.querySelectorAll(`[data-bf-person="${marker}"]`);if(regions.length!==1)return null;
 const region=regions[0];if(!region.isConnected||!['UserCell','UserName','User-Name'].includes(region.getAttribute('data-testid')))return null;
 const paths=[...region.querySelectorAll('a[href]')].map(a=>{try{return new URL(a.getAttribute('href'),location.origin).pathname.toLowerCase()}catch{return ''}});
 if(region.getAttribute('data-testid')==='UserName'){if(location.pathname.toLowerCase()!==`/${handle.toLowerCase()}`)return null;}
 else if(!paths.includes(`/${handle.toLowerCase()}`))return null;
 const own=(v,k)=>{const d=v&&typeof v==='object'?Object.getOwnPropertyDescriptor(v,k):null;return d&&'value'in d?d.value:undefined};
 const relations=[],ids=new Set(),names=new Set(),seenObjects=new WeakSet(),seenFibers=new Set();let visits=0;
 function inspect(value,depth=0){
  if(!value||typeof value!=='object'||depth>6||seenObjects.has(value)||++visits>2500)return;seenObjects.add(value);
  const legacy=own(value,'legacy'),core=own(value,'core');
  const name=own(value,'screen_name')??own(legacy,'screen_name')??own(core,'screen_name');
  const id=own(value,'id_str')??own(value,'rest_id');
  if(typeof name==='string'&&name.toLowerCase()===handle.toLowerCase()&&typeof id==='string'&&/^\d{1,25}$/.test(id)){ids.add(id);const label=own(value,'name')??own(legacy,'name')??own(core,'name');if(typeof label==='string')names.add(label.slice(0,200));const following=own(value,'following')??own(legacy,'following'),followedBy=own(value,'followed_by')??own(legacy,'followed_by');const restricted=own(value,'suspended')===true||own(legacy,'suspended')===true||['fake_account','temporarily_restricted'].includes(own(value,'profile_interstitial_type')??own(legacy,'profile_interstitial_type'));const conflict=['following','followed_by'].some(k=>typeof own(value,k)==='boolean'&&typeof own(legacy,k)==='boolean'&&own(value,k)!==own(legacy,k));const verification=own(value,'verification'),sources=[value,legacy,verification];const blueFlags=sources.map(v=>own(v,'is_blue_verified')).filter(v=>v!==undefined),types=sources.map(v=>own(v,'verified_type')).filter(v=>v!=null&&v!=='');const blue=blueFlags.length>0&&blueFlags.every(v=>v===true)&&types.length===0;relations.push({following,followedBy,blue,restricted:restricted||conflict})}
  for(const key of ['user','author','user_results','result','tweet','quoted_status','legacy','core'])inspect(own(value,key),depth+1);
 }
 // Bounded ancestors cover profile, user-list and tweet author components.
 for(const node of [region,region.closest('[data-testid="tweet"]'),...region.querySelectorAll('a')].filter(Boolean).slice(0,8)){
  const key=Object.keys(node).find(k=>k.startsWith('__reactFiber$'));let fiber=key?own(node,key):null;
  for(let depth=0;fiber&&depth<48;depth++,fiber=own(fiber,'return')){if(seenFibers.has(fiber))break;seenFibers.add(fiber);inspect(own(fiber,'memoizedProps'));}
 }
 if(ids.size!==1||!region.isConnected||location.href!==url)return null;
 const surface=region.getAttribute('data-testid')==='UserName'?(region.closest('[data-testid="primaryColumn"]')??region):region;
 const markerConflict=!!surface.querySelector('[data-testid="userFollowIndicator"],[data-testid$="-unfollow"]');const confirmedUnconnected=visits<2500&&relations.length>0&&relations.every(r=>r.blue&&r.following===false&&r.followedBy===false&&!r.restricted)&&!markerConflict;
 return {id:[...ids][0],handle,name:names.size===1?[...names][0]:handle,confirmedUnconnected};
}
