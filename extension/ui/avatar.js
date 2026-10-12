const pending=new WeakMap();
export function clearAvatar(node){
 const previous=pending.get(node);if(previous){previous.onload=null;previous.onerror=null;previous.removeAttribute('src')}
 pending.delete(node);node.replaceChildren();node.removeAttribute('data-profile-avatar');node.removeAttribute('data-avatar-loaded');
}
export function avatarURL(value){
 if(typeof value!=='string'||value.length>2048)return null;
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&url.hostname==='pbs.twimg.com'&&url.pathname.startsWith('/profile_images/')?url.href:null}catch{return null}
}
/** Keep the original initials on failure; only the known avatar CDN is rendered. */
export function paintAvatar(node,profile){
 const url=avatarURL(profile?.avatar),existing=pending.get(node);
 // Task progress updates must not cancel and restart the same image request.
 if(url&&existing?.getAttribute('src')===url&&existing.parentNode===node)return;
 clearAvatar(node);node.dataset.profileAvatar='';node.textContent=Array.from(profile?.name||profile?.handle||'?')[0];
 if(!url)return;
 const img=node.ownerDocument.createElement('img');img.alt='';img.className='profile-avatar-image';img.referrerPolicy='no-referrer';img.decoding='async';
 img.onload=()=>{if(pending.get(node)===img&&img.naturalWidth>0){img.classList.add('loaded');node.setAttribute('data-avatar-loaded','true')}};
 img.onerror=()=>{if(pending.get(node)===img){pending.delete(node);img.remove()}};
 pending.set(node,img);node.append(img);img.src=url;
}
