// One dispatch per persisted claim, pinned to a owned list document and target.
export function followBackClick({taskId,token,personId,targetHandle,observerHandle,url,expiresAt,reportErrors=false,profile=false},root=document){
 try{
 const fail=code=>{throw Error(code)};
 if(typeof taskId!=='string'||!taskId||typeof token!=='string'||!token||!/^\d{1,25}$/.test(personId||'')||![targetHandle,observerHandle].every(h=>typeof h==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(h))||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now()||expiresAt-Date.now()>2000)fail('INVALID_CLICK_SCOPE');
 const scope=()=>{if(!root.querySelector('[data-testid=AppTabBar_Profile_Link]'))fail('ACCOUNT_NAVIGATION_UNAVAILABLE');if(location.href!==url||globalThis.__blueFriendsCleanupInteraction===true||Date.now()>=expiresAt||root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.toLowerCase()!==`/${observerHandle.toLowerCase()}`)fail('PAGE_SCOPE_CHANGED')};
 scope();
 const key='__blueFriendsFollowBackDispatches_v1',receipts=globalThis[key]??(globalThis[key]=new Set()),id=JSON.stringify([taskId,token]);
 if(receipts.has(id))fail('CLICK_ALREADY_DISPATCHED');
 if(root.querySelector('[role="dialog"], [role="alertdialog"]'))fail('EXISTING_DIALOG');
 const buttons=root.querySelectorAll(`[data-testid="primaryColumn"] button[data-testid="${personId}-follow"]`);
 if(buttons.length!==1)fail('AMBIGUOUS_TARGET');
 const button=buttons[0],cell=button.closest('[data-testid="UserCell"]');
 const labels=[button.textContent,button.getAttribute('aria-label')].map(t=>(t||'').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim());
 if(labels.some(t=>(t.match(/@[A-Za-z0-9_]{1,15}\b/g)||[]).some(h=>h.slice(1).toLowerCase()!==targetHandle.toLowerCase()))||labels.some(t=>/subscribe|subscription|订阅|訂閱/i.test(t))||!labels.some(t=>/^(Follow|Follow back|关注|回关|關注|回關|跟随|跟隨)(?:\s+@[A-Za-z0-9_]{1,15})?$/i.test(t)&&(t.match(/@[A-Za-z0-9_]{1,15}\b/g)||[]).every(h=>h.slice(1).toLowerCase()===targetHandle.toLowerCase())))fail('FOLLOW_CONTROL_UNCONFIRMED');
 if(profile?(!button.isConnected||!!cell||new URL(url).pathname.toLowerCase()!==`/${targetHandle.toLowerCase()}`):(!cell||!cell.isConnected))fail('TARGET_CHANGED');
 if(button.disabled||button.getAttribute('aria-disabled')==='true'||(!profile&&(cell.querySelectorAll('button[data-testid$="-follow"]').length!==1||![...cell.querySelectorAll('a[href]')].some(a=>a.getAttribute('href')?.toLowerCase()===`/${targetHandle.toLowerCase()}`))))fail('TARGET_CHANGED');
 scope();receipts.add(id);button.click();return {dispatched:true};
 }catch(error){if(!reportErrors)throw error;const allowed=["ACCOUNT_NAVIGATION_UNAVAILABLE","AMBIGUOUS_TARGET", "CLICK_ALREADY_DISPATCHED", "EXISTING_DIALOG", "FOLLOW_CONTROL_UNCONFIRMED", "INVALID_CLICK_SCOPE", "PAGE_SCOPE_CHANGED", "TARGET_CHANGED"];return {error:allowed.includes(error?.message)?error.message:'CLICK_SCRIPT_FAILED'}}
}
