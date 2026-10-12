// Delegated tooltip: immediate hover/focus, viewport bounded, no per-row observers.
export function mountTooltips(root=document){
 const doc=root.ownerDocument??root;let anchor=null,bubble=null,closeTimer=null,oldDescription=null;
 function hide(){clearTimeout(closeTimer);if(anchor){if(oldDescription===null)anchor.removeAttribute('aria-describedby');else anchor.setAttribute('aria-describedby',oldDescription)}bubble?.remove();anchor=bubble=null;oldDescription=null}
 function show(node){
  const text=node.getAttribute('title')??node.dataset.tooltip;if(!text?.trim()){hide();return}
  if(text.trim()===node.textContent.trim()){node.removeAttribute('title');delete node.dataset.tooltip;hide();return}
  clearTimeout(closeTimer);node.dataset.tooltip=text;node.removeAttribute('title');
  if(anchor===node&&bubble){bubble.textContent=text;return}hide();anchor=node;oldDescription=node.getAttribute('aria-describedby');
  bubble=doc.createElement('div');bubble.className='bf-tooltip';bubble.id='bf-tooltip-'+Math.random().toString(36).slice(2);bubble.role='tooltip';bubble.textContent=text;doc.body.append(bubble);node.setAttribute('aria-describedby',[oldDescription,bubble.id].filter(Boolean).join(' '));
  const r=node.getBoundingClientRect(),b=bubble.getBoundingClientRect(),w=doc.documentElement.clientWidth,h=doc.documentElement.clientHeight;
  const menu=node.closest('.sidebar [data-view]');
  if(menu){
   // Align with the current menu; never cover the following navigation item.
   const m=menu.getBoundingClientRect();
   bubble.style.maxWidth=Math.max(80,w-m.right-20)+'px';
   const size=bubble.getBoundingClientRect();
   bubble.style.left=Math.max(10,Math.min(m.right+10,w-size.width-10))+'px';
   bubble.style.top=Math.max(10,Math.min(m.top+(m.height-size.height)/2,h-size.height-10))+'px';
  }else{
   bubble.style.left=Math.max(10,Math.min(r.left+r.width/2-b.width/2,w-b.width-10))+'px';bubble.style.top=Math.max(10,r.bottom+b.height+10<=h?r.bottom+8:r.top-b.height-8)+'px';
  }
  bubble.onpointerenter=()=>clearTimeout(closeTimer);bubble.onpointerleave=hide;
 }
 const scroll=()=>{if(anchor&&anchor===doc.activeElement){const node=anchor;hide();show(node)}else hide()};
 const enter=e=>{
  let n=e.target.closest?.('[title],[data-tooltip]');
  while(n&&root.contains(n)&&!(n.getAttribute('title')??n.dataset.tooltip)?.trim())n=n.parentElement?.closest('[title],[data-tooltip]');
  if(!n||!root.contains(n))return;
  // Removing the child's native title exposes an ancestor title to the browser.
  // Convert ancestors too so one hover cannot produce two separate tooltips.
  for(let p=n.parentElement;p&&root.contains(p);p=p.parentElement){if(p.hasAttribute('title')){p.dataset.tooltip=p.getAttribute('title');p.removeAttribute('title')}}
  show(n);
 };
 const leave=e=>{if(anchor?.contains(e.relatedTarget)||bubble?.contains(e.relatedTarget))return;clearTimeout(closeTimer);closeTimer=setTimeout(hide,100)};
 const helpClick=e=>{if(e.target.closest?.('.help-trigger')){e.preventDefault();e.stopPropagation()}};
 const key=e=>{if(e.key==='Escape')hide()};
 root.addEventListener('click',helpClick,true);root.addEventListener('pointerover',enter);root.addEventListener('focusin',enter);root.addEventListener('pointerout',leave);root.addEventListener('focusout',leave);root.addEventListener('keydown',key);doc.defaultView.addEventListener('scroll',scroll,true);doc.defaultView.addEventListener('resize',hide);
 return ()=>{hide();root.removeEventListener('click',helpClick,true);root.removeEventListener('pointerover',enter);root.removeEventListener('focusin',enter);root.removeEventListener('pointerout',leave);root.removeEventListener('focusout',leave);root.removeEventListener('keydown',key);doc.defaultView.removeEventListener('scroll',scroll,true);doc.defaultView.removeEventListener('resize',hide)};
}
