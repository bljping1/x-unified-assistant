// Runs only on our independent admin page. No grants or credentials enter the extension.
(()=>{
 if(window.top!==window||location.origin!=='https://x.bktao.com'||!location.pathname.startsWith('/admin/'))return;
 let busy=false;
 document.addEventListener('blue-friends:preview-decided',async()=>{const result=document.querySelector('[data-install-preview-result]');try{const state=await chrome.runtime.sendMessage({type:'blue-friends:preview-sync'});if(state?.error)throw Error();if(result)result.textContent=state.preview?'管理员预览已同步到当前插件，可以返回蓝友空间查看。':'当前插件已同步授权状态；若批准的是其他浏览器，请回到对应浏览器查看。'}catch{if(result)result.textContent='后台授权已保存，插件同步暂未完成。请在插件“版本与更新”中点击“检查更新”。'}});
 document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-install-preview]');
  if(!button)return;
  event.preventDefault();event.stopImmediatePropagation();if(busy)return;
  const result=document.querySelector('[data-install-preview-result]');if(!result)return;
  busy=true;button.disabled=true;result.textContent='正在连接当前浏览器的蓝朋友…';
  try{
   const session=await fetch('/api/admin/session',{credentials:'same-origin',cache:'no-store'});
   if(!session.ok)throw Error('LOGIN_REQUIRED');
   const response=await chrome.runtime.sendMessage({type:'blue-friends:preview-request'});
   if(!response?.code)throw Error('REQUEST_FAILED');
   result.textContent='当前插件申请码：'+response.code+'。请在下方核对同一申请码后批准。';
   document.querySelector('[data-grants]')?.click();
  }catch(e){result.textContent=e.message==='LOGIN_REQUIRED'?'请先登录管理员后台，再申请预览。':'未能连接插件，请确认已安装最新版并刷新此页后重试。'}
  finally{busy=false;button.disabled=false}
 },true);
})();
