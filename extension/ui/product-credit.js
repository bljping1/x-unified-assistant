export function createProductCredit(currentVersion){
 const credit=document.createElement('div');credit.className='product-credit';credit.setAttribute('aria-label','版本与作者');
 const version=document.createElement('span');
 const author=document.createElement('a');author.href='https://x.com/iiiwuxxx';author.target='_blank';author.rel='noopener noreferrer';author.textContent='@iiiwuxxx';author.setAttribute('aria-label','作者 @iiiwuxxx 的 X 主页');
 const group=document.createElement('a');group.href='https://t.me/wuweb3';group.target='_blank';group.rel='noopener noreferrer';group.className='community-credit';group.setAttribute('aria-label','Telegram 交流群');
 group.innerHTML='<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M21.8 3.3 18.5 20c-.25 1.18-.9 1.46-1.82.91l-5.02-3.7-2.42 2.33c-.27.27-.5.5-1.02.5l.36-5.1 9.3-8.4c.4-.36-.09-.56-.62-.2L5.77 13.58.83 12.04c-1.07-.34-1.1-1.08.22-1.6L20.37 3c.89-.32 1.67.2 1.43.3Z"/></svg><span>交流群</span>';
 version.dataset.productVersion='';const divider=document.createElement('span');divider.className='credit-group-divider';divider.textContent=' · ';credit.append(version,document.createTextNode(' · by '),author,divider,group);
 const manifest=globalThis.chrome?.runtime?.getManifest?.();
 if(currentVersion||manifest)version.textContent='v'+(currentVersion||manifest.version);
 else fetch('../manifest.json').then(r=>r.json()).then(m=>version.textContent='v'+m.version).catch(()=>version.textContent='蓝朋友');
 return credit;
}
const host=document.querySelector('.sidebar-bottom')||document.querySelector('.extension-popup .popup');
if(host)host.append(createProductCredit());
