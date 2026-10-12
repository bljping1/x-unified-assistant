// Wide and collapsed desktop navigation verified on a live X page.
// Read the account navigation, never the profile currently being browsed.
export function readCurrentAccount(root=document){
 const unavailable=reason=>({status:'unavailable',reason,profile:null});
 const links=root.querySelectorAll('[data-testid="AppTabBar_Profile_Link"]');
 const switches=root.querySelectorAll('[data-testid="SideNav_AccountSwitcher_Button"]');
 if(!links.length)return unavailable('ACCOUNT_NAVIGATION_UNAVAILABLE');
 if(links.length!==1||switches.length!==1)return unavailable('ACCOUNT_REGION_UNAVAILABLE');
 let match=null;
 try{const url=new URL(links[0].getAttribute('href')||'', 'https://x.com');
  if(url.origin==='https://x.com'&&!url.username&&!url.password&&!url.search&&!url.hash)match=/^\/([A-Za-z0-9_]{1,15})\/?$/.exec(url.pathname);
 }catch{}
 if(!match)return unavailable('ACCOUNT_REGION_UNAVAILABLE');
 const handle=match[1],region=switches[0];
 const leaves=Array.from(region.querySelectorAll('span')).filter(n=>!n.querySelector('span'));
 const handles=leaves.map(n=>n.textContent.trim()).filter(s=>/^@[A-Za-z0-9_]{1,15}$/.test(s));
 // Collapsed X navigation omits the username. This is only a candidate;
 // account-probe must resolve its numeric identity and recheck navigation.
 if(handles.length>1||(handles.length===1&&handles[0].toLowerCase()!==`@${handle.toLowerCase()}`))return unavailable('ACCOUNT_REGION_MISMATCH');
 // Keep the whole containing span to preserve emoji/nested display names.
 const nameNode=Array.from(region.querySelectorAll('span')).find(n=>!n.parentElement.closest('span')&&n.textContent.trim()&&!n.textContent.trim().startsWith('@')&&!n.querySelector('svg'));
 let avatar=null;
 const images=region.querySelectorAll('img'),urls=new Set();
 for(const image of images){try{const url=new URL(image.currentSrc||image.getAttribute('src'));if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&url.hostname==='pbs.twimg.com'&&url.pathname.startsWith('/profile_images/'))urls.add(url.href)}catch{}}
 if(urls.size===1)avatar=[...urls][0];
 const badges=region.querySelectorAll('svg[data-testid="icon-verified"],svg[data-icon="icon-verified-business-color"],svg[data-icon="icon-verified-premium-color"]');
 let verification='unknown';
 if(badges.length===1){
  const badge=badges[0],label=badge.getAttribute('aria-label');
  const view=badge.ownerDocument.defaultView;
  if(['认证账号','Verified account'].includes(label)){if(badge.getAttribute('data-icon')==='icon-verified-business-color')verification='gold';else if(badge.getAttribute('data-icon')==='icon-verified-premium-color'||view?.getComputedStyle(badge).color==='rgb(29, 155, 240)')verification='blue';}
 }
 return {status:'identified',profile:{handle,name:nameNode?.textContent.trim().slice(0,200)||null,avatar,
  accountId:null,verification,observedAt:Date.now(),source:handles.length?'account-navigation':'collapsed-account-navigation'}};
}
