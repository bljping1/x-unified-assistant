document.querySelector('#version').textContent='v'+chrome.runtime.getManifest().version;
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>{chrome.tabs.create({url:chrome.runtime.getURL('suite/index.html#'+button.dataset.view)});window.close()}));

const reload = document.querySelector('#reload-extension');
reload.addEventListener('click', () => {
  reload.disabled = true;
  reload.textContent = '正在重新加载…';
  try {
    chrome.runtime.reload();
  } catch {
    reload.disabled = false;
    reload.textContent = '重新加载扩展';
    const status = document.querySelector('#reload-status');
    status.textContent = '扩展未能重新加载，请到 chrome://extensions 重试。';
    status.hidden = false;
  }
});
