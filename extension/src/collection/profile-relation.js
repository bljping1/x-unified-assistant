// Serializable MAIN-world read. Caller must independently verify the observer's
// numeric identity and pin the owned document before AND after injection.
// Never click a button, issue a request, or infer a relationship from absence.
export function readProfileRelation({url,observerHandle,personId,targetHandle,deadline},root=document){
 const validHandle=h=>typeof h==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(h);
 const at=Date.now();
 if(typeof personId!=='string'||!/^\d{1,25}$/.test(personId)||!validHandle(observerHandle)||!validHandle(targetHandle)||!Number.isSafeInteger(deadline)||deadline<=at||deadline-at>5000)throw Error('INVALID_PROFILE_SCOPE');
 let expected;try{expected=new URL(url)}catch{throw Error('INVALID_PROFILE_SCOPE')}
 if(expected.origin!=='https://x.com'||expected.pathname.toLowerCase()!=='/'+targetHandle.toLowerCase()||expected.username||expected.password)throw Error('INVALID_PROFILE_SCOPE');
 const scoped=()=>location.href===url&&root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.toLowerCase()==='/'+observerHandle.toLowerCase();
 if(!root.querySelector('[data-testid=AppTabBar_Profile_Link]'))return {reason:'ACCOUNT_NAVIGATION_UNAVAILABLE'};
 if(!scoped())return {reason:'scope-changed'};
 const subscription=b=>/subscribe|subscription|订阅|訂閱/i.test((b.textContent||'')+' '+(b.getAttribute('aria-label')||''));
 const buttons=()=>{const found=[...root.querySelectorAll(`[data-testid="primaryColumn"] button:is([data-testid="${personId}-follow"],[data-testid="${personId}-unfollow"])`)].filter(b=>!b.closest('[data-testid="UserCell"]'));const relationship=found.filter(b=>!subscription(b));return relationship.length?relationship:found};
 const primary=root.querySelector('[data-testid="primaryColumn"]');
 // Explicit profile empty-state only; never infer from a missing button or
 // matching words in posts, biographies, recommendations or dialogs.
 const emptyHeaders=[...primary?.querySelectorAll('[data-testid="empty_state_header_text"]')??[]].filter(node=>!node.closest('article,[data-testid="tweet"],[data-testid="UserDescription"],[data-testid="UserCell"],[role="dialog"]')).map(node=>node.textContent?.trim()??'');
 if(emptyHeaders.some(text=>/^(?:此账号不存在|此帳戶不存在|此帳號不存在|This account doesn[’']t exist)[.!。]?$/i.test(text)))return {reason:'profile-not-found',personId,observedAt:at};
 if(emptyHeaders.some(text=>/^(?:Account suspended|账号已被冻结|帳戶已遭停用)[.!。]?$/i.test(text)))return {reason:'account-suspended',personId,observedAt:at};
 const restricted=[...primary?.querySelectorAll('[role="heading"],h1,h2,[data-testid="emptyState"]')??[]].some(node=>!node.closest('[data-testid="tweet"],[data-testid="UserDescription"],[data-testid="UserCell"]')&&/^(?:警告[：:]\s*)?(?:此账号暂时受限|此帳戶暫時受限|Caution: This account is temporarily restricted)/i.test(node.textContent?.trim()??''));
 if(restricted)return {reason:'account-restricted',personId,observedAt:at};
 const matches=buttons();if(matches.length!==1)return {reason:matches.length?'ambiguous-target':'target-not-rendered'};
 const button=matches[0],keys=Object.keys(button).filter(k=>k.startsWith('__reactFiber$'));
 if(keys.length!==1)return {reason:'component-unavailable'};
 const own=(o,k)=>{const d=Object.getOwnPropertyDescriptor(o??{},k);return d&&'value' in d?d.value:undefined};
 const seen=new Set(),candidates=[];let fiber=own(button,keys[0]);
 for(let depth=0;fiber&&depth<32;depth++,fiber=own(fiber,'return')){
  if(Date.now()>=deadline)return {reason:'deadline'};
  if(seen.has(fiber))return {reason:'component-conflict'};seen.add(fiber);
  const props=own(fiber,'memoizedProps');if(own(props,'userId')!==personId)continue;
  const user=own(props,'user');if(user===undefined)continue;
  const id=own(user,'id_str'),handle=own(user,'screen_name'),following=own(user,'following');
  if(id!==personId||!validHandle(handle)||handle.toLowerCase()!==targetHandle.toLowerCase()||typeof following!=='boolean')return {reason:'component-conflict'};
  const followedBy=own(user,'followed_by');candidates.push({handle,following,...(typeof followedBy==='boolean'?{followedBy}:{})});
 }
 const first=candidates[0];if(!first)return {reason:'explicit-fields-unavailable'};
 if(candidates.some(c=>c.following!==first.following||c.followedBy!==first.followedBy))return {reason:'component-conflict'};
 // Subscription test IDs are not relationship evidence. Explicit numeric ID,
 // handle and boolean fields above remain mandatory, even for this anchor.
 if(!subscription(button)&&first.following!==(button.getAttribute('data-testid')===personId+'-unfollow'))return {reason:'view-conflict'};
 const current=buttons();
 if(!scoped()||!button.isConnected||current.length!==1||current[0]!==button)return {reason:'scope-changed'};
 const observedAt=Date.now();if(observedAt>=deadline)return {reason:'deadline'};
 return {reason:'explicit-profile-fields',personId,handle:first.handle,following:first.following,...(typeof first.followedBy==='boolean'?{followedBy:first.followedBy}:{}),observedAt};
}
