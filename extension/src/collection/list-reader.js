// Serializable DOM-only reader, run in the extension's isolated world.
// Does not scroll, navigate, click, fetch, or inspect page application state.
export function readFollowingRows({handle,budget,deadline,afterId=null,allowAmbiguous=false},root=document){
 if(!/^[A-Za-z0-9_]{1,15}$/.test(handle||'')||!Number.isSafeInteger(budget)||budget<1||!Number.isFinite(deadline))throw Error('INVALID_READ_SCOPE');
 if(afterId!==null&&!/^\d{1,25}$/.test(afterId))throw Error('INVALID_CURSOR');
 const out={rows:[],attempted:0,reason:'batch-end'};
 if(Date.now()>=deadline)return {...out,reason:'deadline'};
 if(!root.querySelector('[data-testid=AppTabBar_Profile_Link]'))return {...out,reason:'ACCOUNT_NAVIGATION_UNAVAILABLE'};
 if(root.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href')?.toLowerCase()!==`/${handle.toLowerCase()}`)return {...out,reason:'account-mismatch'};
 const nodes=Array.from(root.querySelectorAll('[data-testid="primaryColumn"] [data-testid="UserCell"]'));
 const anchor=afterId===null?null:root.querySelector(`button[data-testid="${afterId}-unfollow"]`)?.closest('[data-testid="UserCell"]');
 const start=afterId===null?0:nodes.indexOf(anchor)+1;
 if(afterId!==null&&start===0)return {...out,reason:'cursor-lost'};
 for(const node of nodes.slice(start)){
  if(out.attempted>=budget){out.reason='budget';break}
  if(Date.now()>=deadline){out.reason='deadline';break}
  out.attempted++;
  const paths=[...new Set(Array.from(node.querySelectorAll('a[href]')).map(a=>a.getAttribute('href')).filter(h=>/^\/[A-Za-z0-9_]{1,15}$/.test(h||'')))];
  const path=paths.length===1?paths[0]:null;
  const match=/^\/([A-Za-z0-9_]{1,15})$/.exec(path||'');
  const buttons=node.querySelectorAll('button[data-testid$="-unfollow"]');
  const idMatch=buttons.length===1?/^(\d{1,25})-unfollow$/.exec(buttons[0].getAttribute('data-testid')||''):null;
  if((!match&&!allowAmbiguous)||!idMatch){out.reason='unrecognized-row';break}
  const nameLink=Array.from(node.querySelectorAll('a[href]')).find(a=>a.getAttribute('href')===path&&a.querySelector('span')&&!a.textContent.trim().startsWith('@'));
  const avatar=node.querySelector('[data-testid^="UserAvatar-Container-"] img');
  const bio=node.querySelector('[data-testid="UserDescription"]');
  const label=node.querySelector('[data-testid="userFollowIndicator"]')?.textContent?.trim();
  const avatarValue=avatar?.getAttribute('src')||null;
  out.rows.push({id:idMatch[1],handle:match?.[1]??null,name:nameLink?.textContent?.trim().slice(0,200)||null,
   avatar:avatarValue&&/^https:\/\//.test(avatarValue)?avatarValue:null,
   bio:bio?bio.textContent.slice(0,2000):null,bioCoverage:bio?'visible-text':'unavailable',
   outgoing:'yes',incoming:['关注了你','Follows you'].includes(label)?'yes':'unknown',observedAt:Date.now()});
 }
 // Absence of more mounted rows is never proof of a complete followers/following list.
 return out;
}
