// Experimental one-shot action: use the observed list's native pagination handler.
export function advanceFollowingPage({handle,url},root=document){
 if(location.href!==url||root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')!==`/${handle}`)return {error:'PAGE_SCOPE_CHANGED'};
 const own=(o,k)=>Object.getOwnPropertyDescriptor(o||{},k)?.value;
 const cell=root.querySelector('[data-testid="primaryColumn"] [data-testid="UserCell"]');if(!cell)return {error:'NO_CELL'};
 const keys=Object.keys(cell).filter(k=>k.startsWith('__reactFiber$'));if(keys.length!==1)return {error:'FIBER_UNAVAILABLE'};
 const controllers=new Set();let fiber=own(cell,keys[0]);
 for(let depth=0;fiber&&depth<140;depth++,fiber=own(fiber,'return')){
  const props=own(fiber,'memoizedProps'),state=own(fiber,'stateNode');
  const current=own(state,'props');
  if(typeof own(props,'fetchBottom')!=='function'||!current||own(current,'fetchBottom')!==own(props,'fetchBottom')||typeof own(props,'timelineId')!=='string'||own(current,'timelineId')!==own(props,'timelineId'))continue;
  const handler=own(state,'_handleNearBottom');
  if(typeof handler==='function'&&Function.prototype.toString.call(handler)==='()=>{this._fetchBottom()}')controllers.add(state);
 }
 if(controllers.size!==1)return {error:'PAGINATION_CONTROLLER_UNCONFIRMED'};
 if(!cell.isConnected||location.href!==url)return {error:'PAGE_SCOPE_CHANGED'};
 // Preserve native fetchOptions and local error handling; do not construct a request.
 const controller=[...controllers][0];Reflect.apply(own(controller,'_handleNearBottom'),controller,[]);
 return {invoked:true};
}
