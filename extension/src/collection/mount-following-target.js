// One synchronous step in an owned document. No timers, clicks or fetches.
// The worker must establish that the selected target's page is already loaded.
export function mountFollowingTarget({url,handle,personId,expiresAt,reset=false},root=document){
 const own=(o,k)=>o&&typeof o==='object'?Object.getOwnPropertyDescriptor(o,k)?.value:undefined;
 const scoped=()=>location.href===url&&root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')===`/${handle}`;
 if(typeof personId!=='string'||!/^\d{1,25}$/.test(personId)||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt-Date.now()>2000)return {error:'INVALID_MOUNT_SCOPE'};
 if(!scoped())return {error:'PAGE_SCOPE_CHANGED'};
 const target=()=>root.querySelectorAll(`[data-testid="primaryColumn"] [data-testid="UserCell"] button[data-testid="${personId}-unfollow"], [data-testid="primaryColumn"] [data-testid="UserCell"] button[data-testid="${personId}-follow"]`);
 const matches=target();if(matches.length>1)return {error:'AMBIGUOUS_TARGET'};
 if(matches.length===1)return {rendered:true,scrollY:window.scrollY};
 if(root.querySelector('[role="dialog"], [role="alertdialog"]'))return {error:'DIALOG_OPEN'};
 const cell=root.querySelector('[data-testid="primaryColumn"] [data-testid="UserCell"]');if(!cell)return {error:'NO_CELL'};
 const keys=Object.keys(cell).filter(k=>k.startsWith('__reactFiber$'));if(keys.length!==1)return {error:'FIBER_UNAVAILABLE'};
 const controllers=new Set(),visited=new Set();let fiber=own(cell,keys[0]);
 for(let depth=0;fiber&&depth<140;depth++,fiber=own(fiber,'return')){
  if(visited.has(fiber))return {error:'FIBER_CYCLE'};visited.add(fiber);
  const state=own(fiber,'stateNode');
  if(typeof own(state,'_getItemsWithPositions')==='function'&&typeof own(state,'_updatePositioning')==='function'&&typeof own(state,'_measureRelativeViewportRect')==='function'&&typeof own(state,'_update')==='function')controllers.add(state);
 }
 if(controllers.size!==1)return {error:'VIRTUALIZER_UNCONFIRMED'};
 const controller=[...controllers][0],update=own(controller,'_update');
 // A changed implementation must be reviewed rather than executing an unknown callback.
 if(Function.prototype.toString.call(update)!=='()=>{let e=this._measureRelativeViewportRect();if(!e||this._isFullScreened)return;let t=this._getAnchor(e);this._measureHeights(),t&&(this._updateRenderedItems(t,e),this._areAnchorsInvalidated=!1)}')return {error:'VIRTUALIZER_CHANGED'};
 if(!cell.isConnected||!scoped()||Date.now()>=expiresAt)return {error:'PAGE_SCOPE_CHANGED'};
 const before=window.scrollY;
 if(reset)window.scrollTo(0,0);else window.scrollBy(0,600);
 Reflect.apply(update,controller,[]);
 if(!scoped())return {error:'PAGE_SCOPE_CHANGED'};
 return {rendered:false,advanced:window.scrollY!==before,scrollY:window.scrollY};
}
