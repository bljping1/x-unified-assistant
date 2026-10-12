// Local feedback stays anchored to its control without shifting the layout.
// Resolve anchors again after a view rerenders; never infer success before saving.
export function createFeedback(root=document.body){
 let node=null,timer=null,anchor=null;
 const doc=root.ownerDocument,win=doc.defaultView;
 function clear(){clearTimeout(timer);node?.remove();node=null;anchor=null}
 function position(){
  if(!node||!anchor)return;
  const target=typeof anchor==='function'?anchor():anchor;
  if(!target?.isConnected||!target.getClientRects().length){clear();return}
  const r=target.getBoundingClientRect();
  node.style.visibility=r.bottom<0||r.top>win.innerHeight?'hidden':'visible';
  const beside=r.width<100;
  const x=beside?(r.right+node.offsetWidth+16<=win.innerWidth?r.right+8:r.left-node.offsetWidth-8):r.left;
  const y=beside?r.top+(r.height-node.offsetHeight)/2:r.bottom+6+node.offsetHeight>win.innerHeight?r.top-node.offsetHeight-6:r.bottom+6;
  node.style.left=Math.max(8,Math.min(x,win.innerWidth-node.offsetWidth-8))+'px';
  node.style.top=Math.max(8,Math.min(y,win.innerHeight-node.offsetHeight-8))+'px';
 }
 function show(text,error=false,options={}){
  clear();if(!text)return;
  anchor=options.anchor??null;
  node=doc.createElement('div');node.className='action-feedback '+(anchor?'feedback-local':'feedback-global')+(error?' error':'');
  node.setAttribute('role',error?'alert':'status');node.setAttribute('aria-atomic','true');
  const content=doc.createElement('span');content.textContent=text;node.append(content);
  if(!anchor){const close=doc.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','关闭提示');close.onclick=clear;node.append(close)}
  // Modal feedback belongs to the top layer, not behind the backdrop.
  (doc.querySelector('dialog[open]')??doc.body).append(node);position();
  if(!error&&!options.pending)timer=setTimeout(clear,anchor?2200:5000);
 }
 win.addEventListener('scroll',position,true);win.addEventListener('resize',position);
 return {show,clear,dispose(){clear();win.removeEventListener('scroll',position,true);win.removeEventListener('resize',position)}};
}
