// Serialized ISOLATED-world click primitive. The worker must verify account,
// document, live relation and persisted claim immediately before EACH invocation.
// An uncertain dispatch is never replayed, even if its result was lost.
export function cleanupClickStep({step,taskId,token,personId,targetHandle,observerHandle,url,expiresAt,profile=false,reportErrors=false},root=document){
 try{
 const fail=code=>{throw Error(code)};
 if(!['open','inspect','select-menu','confirm'].includes(step)||typeof taskId!=='string'||!taskId||typeof token!=='string'||!token||!/^\d{1,25}$/.test(personId||'')||![targetHandle,observerHandle].every(h=>typeof h==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(h))||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt-Date.now()>2000)fail('INVALID_CLICK_SCOPE');
 const scope=()=>{if(!root.querySelector('[data-testid=AppTabBar_Profile_Link]'))fail('ACCOUNT_NAVIGATION_UNAVAILABLE');
  if(location.href!==url||globalThis.__blueFriendsCleanupInteraction===true||Date.now()>=expiresAt||root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.toLowerCase()!==`/${observerHandle.toLowerCase()}`)fail('PAGE_SCOPE_CHANGED');
 };
 scope();
 const key='__blueFriendsCleanupDispatches_v1';
 const receipts=globalThis[key]??(globalThis[key]=new Map());
 const id=JSON.stringify([taskId,token]);
 // X subscription buttons may reuse `${personId}-unfollow`. Semantic action
 // labels are mandatory; a test ID alone must never grant dispatch authority.
 const clean=value=>(value||'').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim();
 const target=targetHandle.toLowerCase();
 const actionLabel=value=>{
  const text=clean(value),mentions=text.match(/@[A-Za-z0-9_]{1,15}\b/g)||[];
  if(mentions.some(h=>h.slice(1).toLowerCase()!==target))return false;
  return /^(Following|Unfollow|正在关注|已关注|取消关注|正在關注|已關注|取消關注|正在跟随|已跟随|取消跟随|正在跟隨|已跟隨|取消跟隨)(?:\s+@[A-Za-z0-9_]{1,15})?$/i.test(text);
 };
 const buttons=[...root.querySelectorAll('[data-testid="primaryColumn"] button')].filter(b=>{
  if(profile&&b.closest('[data-testid="UserCell"],article'))return false;
  const aria=clean(b.getAttribute('aria-label')),text=clean(b.textContent);
  if(/subscribe|subscription|订阅|訂閱/i.test(aria+' '+text))return false;
  const mentions=(aria+' '+text).match(/@[A-Za-z0-9_]{1,15}\b/g)||[];if(mentions.some(h=>h.slice(1).toLowerCase()!==target))return false;
  const bound=b.getAttribute('data-testid')===`${personId}-unfollow`||mentions.some(h=>h.slice(1).toLowerCase()===target);
  return bound&&(actionLabel(aria)||actionLabel(text));
 });
 // A direct-action variant can replace/remove its button before a sheet exists.
 // This is only a cue for the worker's explicit relationship read, never success.
 if(step==='inspect'&&buttons.length===0){
  const prior=receipts.get(id);
  if(!prior||!['opened','menu-selected'].includes(prior.phase)||prior.personId!==personId||prior.targetHandle!==targetHandle||prior.url!==url)fail('CONFIRMATION_NOT_BOUND');
  return {ready:false,actionSettling:true};
 }
 if(buttons.length!==1)fail('UNFOLLOW_CONTROL_UNCONFIRMED');
 const button=buttons[0],cell=profile?root.querySelector('[data-testid="primaryColumn"]'):button.closest('[data-testid="UserCell"]');
 if(profile&&new URL(url).pathname.toLowerCase()!==`/${target}`)fail('TARGET_CHANGED');
 if(!cell||!cell.isConnected||button.disabled||button.getAttribute('aria-disabled')==='true'||!profile&&![...cell.querySelectorAll('a[href]')].some(a=>a.getAttribute('href')?.toLowerCase()===`/${target}`))fail('TARGET_CHANGED');
 const dialogs=()=>[...root.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
 if(step==='open'){
  if(receipts.has(id))fail('CLICK_ALREADY_DISPATCHED');
  if(dialogs().length||root.querySelector('[role="menu"]'))fail('EXISTING_DIALOG');
  // Store before dispatch: exceptions and lost replies do not allow a second click.
  receipts.set(id,{personId,targetHandle,button,cell,url,openedAt:Date.now(),phase:'opened'});
  scope();button.click();return {step:'open',dispatched:true};
 }
 const receipt=receipts.get(id);
 if(!receipt||!['opened','menu-selected'].includes(receipt.phase)||receipt.personId!==personId||receipt.targetHandle!==targetHandle||receipt.url!==url||receipt.button!==button||receipt.cell!==cell)fail('CONFIRMATION_NOT_BOUND');
 const all=dialogs();
 if(all.length===0){
  const menus=[...root.querySelectorAll('[role="menu"]')];
  if(!menus.length&&step==='inspect')return {ready:false};
  if(menus.length!==1||button.getAttribute('aria-haspopup')!=='menu'||receipt.phase!=='opened')fail('AMBIGUOUS_CONFIRMATION');
  const items=[...menus[0].querySelectorAll('[role="menuitem"]')].filter(e=>{
   const text=clean(e.textContent);return /^(Unfollow|取消关注|取消關注|取消跟随|取消跟隨)\s+@/i.test(text)&&actionLabel(text)&&e.getAttribute('aria-disabled')!=='true';
  });
  if(items.length!==1||receipt.menu&&receipt.menu!==menus[0]||receipt.menuItem&&receipt.menuItem!==items[0])fail('CONFIRMATION_TARGET_UNCONFIRMED');
  receipt.menu=menus[0];receipt.menuItem=items[0];
  if(step==='inspect')return {ready:false,menuReady:true};
  if(step!=='select-menu'||!items[0].isConnected)fail('CONFIRMATION_NOT_BOUND');
  scope();receipt.phase='menu-selected';items[0].click();return {step:'select-menu',dispatched:true};
 }
 if(step==='select-menu'||all.length!==1)fail('AMBIGUOUS_CONFIRMATION');
 const dialog=all[0],confirm=dialog.querySelectorAll('[data-testid="confirmationSheetConfirm"]');
 const mentions=(dialog.textContent.match(/@[A-Za-z0-9_]{1,15}\b/g)||[]).map(v=>v.slice(1).toLowerCase());
 const confirmLabel=confirm[0]?.textContent?.trim();
 if(!['Unfollow','取消关注','取消關注','取消跟随','取消跟隨'].includes(confirmLabel))fail('CONFIRMATION_ACTION_UNCONFIRMED');
 if(!mentions.includes(targetHandle.toLowerCase())||mentions.some(h=>h!==targetHandle.toLowerCase())||confirm.length!==1||confirm[0].disabled||confirm[0].getAttribute('aria-disabled')==='true'||!confirm[0].isConnected)fail('CONFIRMATION_TARGET_UNCONFIRMED');
 // Bind the actual inspected dialog; fresh per-click authorization has its own deadline.
 if(receipt.dialog&&receipt.dialog!==dialog)fail('CONFIRMATION_NOT_BOUND');
 receipt.dialog=dialog;
 if(step==='inspect')return {ready:true};
 scope();receipt.phase='confirmed';confirm[0].click();return {step:'confirm',dispatched:true};
 }catch(error){if(!reportErrors)throw error;const allowed=["ACCOUNT_NAVIGATION_UNAVAILABLE","AMBIGUOUS_CONFIRMATION", "CLICK_ALREADY_DISPATCHED", "CONFIRMATION_ACTION_UNCONFIRMED", "CONFIRMATION_NOT_BOUND", "CONFIRMATION_TARGET_UNCONFIRMED", "EXISTING_DIALOG", "INVALID_CLICK_SCOPE", "PAGE_SCOPE_CHANGED", "TARGET_CHANGED", "UNFOLLOW_CONTROL_UNCONFIRMED"];return {error:allowed.includes(error?.message)?error.message:'CLICK_SCRIPT_FAILED'}}
}
