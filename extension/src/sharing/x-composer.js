/** Self-contained function injected into the extension's isolated world, never the page's JS world. */
export async function attachXCard(request) {
 const stop=code=>{throw new Error(code)};
 const pause=()=>new Promise(resolve=>setTimeout(resolve,100));
 const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 let mutated=false;
 try {
  if(location.origin!=='https://x.com'||location.pathname!=='/compose/post')stop('WRONG_PAGE');
  if(!request||!/^\w{1,15}$/.test(request.handle)||typeof request.caption!=='string'||request.caption.length>2000||typeof request.base64!=='string'||request.base64.length>11200000)stop('INVALID_REQUEST');
  const bytes=Uint8Array.from(atob(request.base64),c=>c.charCodeAt(0));
  if(bytes.length<8||bytes.length>8*1024*1024||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||await digest(bytes)!==request.digest)stop('INVALID_PNG');
  const file=new File([bytes],'blue-friends-daily.png',{type:'image/png'});
  const decoded=await createImageBitmap(file);const dimensions=[decoded.width,decoded.height];decoded.close();
  if(dimensions[0]!==1080||dimensions[1]!==1350)stop('INVALID_IMAGE_SIZE');
  const binding=(requireEditor=false)=>{
   if(location.origin!=='https://x.com'||location.pathname!=='/compose/post')stop('WRONG_PAGE');
   const profiles=document.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"]');
   if(!profiles.length)stop('ACCOUNT_NAVIGATION_UNAVAILABLE');
   if(profiles.length!==1||profiles[0].getAttribute('href')?.toLowerCase()!=='/'+request.handle.toLowerCase())stop('ACCOUNT_MISMATCH');
   const editors=document.querySelectorAll('[role="dialog"] [contenteditable="true"][role="textbox"]');
   if(editors.length!==1)stop('COMPOSER_NOT_UNIQUE');
   const editor=editors[0],dialog=editor.closest('[role="dialog"]');
   const inputs=dialog.querySelectorAll('input[type="file"][data-testid="fileInput"]');
   if(inputs.length!==1||!inputs[0].accept.split(',').includes('image/png')||inputs[0].disabled)stop('UPLOAD_UNAVAILABLE');
   const target=requireEditor?editor:dialog,r=target.getBoundingClientRect();
   const left=Math.max(0,r.left),right=Math.min(innerWidth,r.right),top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom);
   const hit=right>left&&bottom>top?document.elementFromPoint((left+right)/2,(top+bottom)/2):null;
   if(document.hidden||!hit||!(hit===target||target.contains(hit))||hit.closest('[role="dialog"]')!==dialog||editor.closest('[aria-hidden="true"]'))stop('COMPOSER_NOT_FOREGROUND');
   return {editor,dialog,input:inputs[0]};
  };
  // React may still be constructing the dialog after navigation. Read-only waiting is bounded.
  const readyUntil=Date.now()+12000;
  while(!document.querySelector('[role="dialog"] [contenteditable="true"][role="textbox"]')&&Date.now()<readyUntil)await pause();
  const original=binding(true);
  const check=()=>{const now=binding();if(now.editor!==original.editor||now.dialog!==original.dialog||now.input!==original.input)stop('COMPOSER_CHANGED');return now};
  const {editor,dialog,input}=check();
  if(editor.innerText.trim()||dialog.querySelector('[data-testid="attachments"]')||input.files.length)stop('EXISTING_DRAFT');
  if(globalThis.__blueFriendsAttachmentAttempt)stop('ALREADY_ATTEMPTED');
  // No await between the final empty check and dispatch. Never select a background composer.
  const transfer=new DataTransfer();transfer.items.add(file);
  globalThis.__blueFriendsAttachmentAttempt=request.operationId;
  mutated=true;input.files=transfer.files;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
  const deadline=Date.now()+18000;let verifiedImage=null,verifiedSource=null;
  while(Date.now()<deadline){
   const current=check();
   const images=current.dialog.querySelectorAll('[data-testid="attachments"] img');
   if(images.length>1)stop('ATTACHMENTS_CHANGED');
   if(images.length===1&&images[0].complete&&images[0].naturalWidth===1080&&images[0].naturalHeight===1350&&!current.dialog.querySelector('[data-testid="attachments"] [role="progressbar"], [data-testid="attachments"][aria-busy="true"]')){
    const candidate=images[0],source=candidate.currentSrc||candidate.src;
    // Only hash a local blob preview. A server thumbnail URL is not proof of identical image bytes.
    if(!source.startsWith('blob:https://x.com/'))stop('PREVIEW_IDENTITY_UNVERIFIED');
    const response=await fetch(source);const observed=await response.arrayBuffer();
    if(await digest(observed)!==request.digest)stop('PREVIEW_IDENTITY_UNVERIFIED');
    check();if(candidate.isConnected&&(candidate.currentSrc||candidate.src)===source){verifiedImage=candidate;verifiedSource=source;break}
    stop('ATTACHMENTS_CHANGED');
   }
   await pause();
  }
  if(!verifiedImage)stop('ATTACHMENT_TIMEOUT');
  const current=check();let caption='not_requested';
  if(request.caption){
   if(current.editor.innerText.trim())caption='existing_text_preserved';
   else {
    current.editor.scrollIntoView({block:'center',inline:'nearest'});current.editor.focus();check();binding(true);
    if(current.editor.innerText.trim())caption='existing_text_preserved';
    else {
     // Let the editor own its text model. execCommand mutates Draft.js DOM before
     // React reconciles it and can leave both a raw text node and the model text.
     const clipboard=new DataTransfer();clipboard.setData('text/plain',request.caption);
     current.editor.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,composed:true,clipboardData:clipboard}));
     caption='not_applied';const until=Date.now()+2000;let matchingSince=null;
     while(Date.now()<until){
      const checked=check(),at=Date.now();
      if(checked.editor.innerText===request.caption){matchingSince??=at;if(at-matchingSince>=500){caption='applied';break}}
      else matchingSince=null;
      await pause();
     }
    }
   }
  }
  const final=check();
  if(!verifiedImage.isConnected||(verifiedImage.currentSrc||verifiedImage.src)!==verifiedSource||final.dialog.querySelectorAll('[data-testid="attachments"] img').length!==1)stop('ATTACHMENTS_CHANGED');
  return {status:'attached',caption,handle:request.handle,published:false,needsUserPublish:true};
 }catch(error){return {status:mutated?'needs_review':'failed',reason:error.message,published:false}}
}
