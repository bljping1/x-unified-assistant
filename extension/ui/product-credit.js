export function createProductCredit(currentVersion){
 const credit=document.createElement('div');credit.className='product-credit';credit.setAttribute('aria-label','版本');
 const version=document.createElement('span');version.dataset.productVersion='';credit.append(version,document.createTextNode(' · X 统一助手'));
 const manifest=globalThis.chrome?.runtime?.getManifest?.();
 if(currentVersion||manifest)version.textContent='v'+(currentVersion||manifest.version);
 else fetch('../manifest.json').then(r=>r.json()).then(m=>version.textContent='v'+m.version).catch(()=>version.textContent='X 统一助手');
 return credit;
}
const host=document.querySelector('.sidebar-bottom')||document.querySelector('.extension-popup .popup');
if(host)host.append(createProductCredit());
