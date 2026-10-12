// Serializable MAIN-world read-only dispatch. Authority/response verification stays in worker.
export function jumpFollowingPage({accountId,handle,url,entry,expiresAt,listKind='following'},root=document){
 const own=(o,k)=>Object.getOwnPropertyDescriptor(o||{},k)?.value;
 const scoped=()=>location.href===url&&globalThis.__blueFriendsCleanupInteraction!==true&&root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')===`/${handle}`;
 if(!['following','followers'].includes(listKind)||!/^\d{1,25}$/.test(accountId||'')||!scoped()||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt-Date.now()>2000)return {error:'PAGE_SCOPE_CHANGED'};
 if(entry?.type!=='timelineCursor'||entry.content?.cursorType!=='Bottom'||typeof entry.content.value!=='string'||!entry.content.value||entry.content.value.length>4096||typeof entry.entryId!=='string'||!entry.entryId||entry.entryId.length>512||!/^\d{1,30}$/.test(entry.sortIndex||''))return {error:'INVALID_BOOKMARK'};
 const cell=root.querySelector('[data-testid="primaryColumn"] [data-testid="UserCell"]');if(!cell)return {error:'NO_CELL'};
 const keys=Object.keys(cell).filter(k=>k.startsWith('__reactFiber$'));if(keys.length!==1)return {error:'BOOKMARK_UNAVAILABLE'};
 const modules=new Set(),stores=new Set();let fiber=own(cell,keys[0]);
 for(let depth=0;fiber&&depth<260;depth++,fiber=own(fiber,'return')){
  const p=own(fiber,'memoizedProps'),module=own(p,'module'),store=own(own(p,'value'),'store');
  if(own(module,'timelineId')===`${listKind}GraphQL-${accountId}`&&typeof own(module,'fetchCursor')==='function')modules.add(module);
  if(typeof own(store,'dispatch')==='function'&&typeof own(store,'getState')==='function')stores.add(store);
 }
 if(modules.size!==1||stores.size!==1)return {error:'BOOKMARK_UNAVAILABLE'};
 const module=[...modules][0],store=[...stores][0];
 // A changed upstream implementation must fall back, never invoke a guessed method.
 const expected='(e,t)=>(r,i)=>e&&b.Ti(e)?r(ev({cursorType:b.Pw(e)||"Initial",cursorValue:b._W(e),options:{...t,indentation:e.conversationTreeMetadata?.indents?.length},sourceEntryId:e.entryId})):(e$("Tried to call fetchCursor with an invalid cursor"),Promise.resolve(H))';
 if(Function.prototype.toString.call(module.fetchCursor)!==expected)return {error:'BOOKMARK_UNAVAILABLE'};
 if(!cell.isConnected||!scoped()||Date.now()>=expiresAt)return {error:'PAGE_SCOPE_CHANGED'};
 // Preserve native request/auth handling. No headers, cookies or request replay.
 const request=store.dispatch(module.fetchCursor(entry,{count:20}));
 if(request&&typeof request.catch==='function')request.catch(()=>{});
 return {invoked:true};
}
