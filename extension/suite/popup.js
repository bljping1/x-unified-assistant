document.querySelector('#version').textContent='v'+chrome.runtime.getManifest().version;
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>{chrome.tabs.create({url:chrome.runtime.getURL('suite/index.html#'+button.dataset.view)});window.close()}));
