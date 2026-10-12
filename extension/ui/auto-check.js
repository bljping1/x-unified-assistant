import {createFeedback} from './feedback.js';
export function mountAutoCheck(root,{accountId,api=globalThis.chrome}={}){
 const feedback=createFeedback(root);
 let active=true,busy=false,loaded=false,state=null,ticket=0;
 root.innerHTML='<label class="toggle-line"><span>自动检查 <small class="muted">· 只检测，不自动取关</small></span><input type="checkbox" data-auto-enabled aria-label="自动检查" disabled></label><div data-auto-fields hidden><label>检查间隔（小时）<input data-auto-hours type="number" min="1" max="168" step="1" value="24"></label><label>每次最多检测人数<input data-auto-limit type="number" min="1" step="1" value="1000"></label></div><p class="help" data-auto-summary>正在读取自动检查设置…</p><p class="help">默认关闭。启用后自动保存；浏览器需保持运行，实际触发可能延迟。关闭只取消后续安排，正在运行的检测可在上方停止。</p><p class="help" data-auto-error role="status"></p><button type="button" class="text-link" data-auto-retry hidden>重新读取设置</button>';
 const q=s=>root.querySelector(s),toggle=q('[data-auto-enabled]'),hours=q('[data-auto-hours]'),limit=q('[data-auto-limit]');
 const send=async(type,settings)=>{const r=await api.runtime.sendMessage({type,...(settings?{settings}:{})});if(r?.status!=='ok'||typeof r.state?.settings?.enabled!=='boolean')throw Error(r?.reason||'UNAVAILABLE');return r.state};
 const explain=e=>({ACCOUNT_MISMATCH:'当前X账号与所查看记录不一致，请确认后再启用。',PERMISSION_REQUIRED:'请先连接X并允许账号识别。',OPEN_X_REQUIRED:'请先打开已登录的X页面。',INVALID_AUTO_CHECK_SETTINGS:'间隔须为1至168小时，人数须为正整数。',TIMER_UNAVAILABLE:'定时器创建失败，自动检查已关闭，请重试。',AUTO_CHECK_CANCELLED:'设置已被后续操作替代。'})[e]||'设置未能保存，请重试。';
 function paint(){if(!active)return;const s=state?.settings,foreign=s?.enabled&&s.accountId!==accountId;toggle.checked=!!s?.enabled;toggle.disabled=!loaded||busy||!accountId;q('[data-auto-fields]').hidden=!s?.enabled||foreign;hours.disabled=limit.disabled=busy||!s?.enabled||foreign;if(s?.enabled&&!foreign){hours.value=s.intervalMinutes/60;limit.value=s.limit}
  q('[data-auto-summary]').textContent=s?.enabled?`已为 @${s.handle} 启用${foreign?'（其他本机账号，可在这里关闭）':''} · 下次计划 ${new Date(state.nextAt).toLocaleString('zh-CN')}。${state.last?({started:'上次已启动检测，完成情况见检测进度。',skipped:'上次条件不满足，已跳过；可手动检测。',missed:'错过的时段未补跑，已重新安排。',checking:'正在核验启动条件。'})[state.last.status]||'':''}`:loaded?(state?.last?.status==='error'?'设置或定时器异常，自动检查已关闭；可重新设置。':'自动检查未开启。'):'正在读取自动检查设置…';
 }
 async function read(){if(busy||!active)return;const t=++ticket;q('[data-auto-retry]').hidden=true;try{const value=await send('blue-friends:auto-check-status');if(active&&t===ticket){state=value;loaded=true;paint()}}catch{if(active&&t===ticket){loaded=false;q('[data-auto-summary]').textContent='自动检查设置暂时无法读取，请重试。';toggle.disabled=true;hours.disabled=limit.disabled=true;q('[data-auto-retry]').hidden=false}}}
 async function save(event){if(busy||!loaded)return;const anchor=event?.target??toggle;const enabled=toggle.checked,h=Number(hours.value),n=Number(limit.value);busy=true;ticket++;q('[data-auto-error]').textContent='';feedback.show('正在核验并保存…',false,{anchor,pending:true});
  const draft={enabled,intervalMinutes:h*60,limit:n};paint();
  try{if(enabled){if(!Number.isInteger(h)||h<1||h>168||!Number.isSafeInteger(n)||n<1)throw Error('INVALID_AUTO_CHECK_SETTINGS');const r=await api.runtime.sendMessage({type:'blue-friends:account-refresh'}),profile=r?.account?.status==='identified'?r.account.profile:null;if(!profile?.accountId)throw Error(r?.account?.reason||'ACCOUNT_MISMATCH');if(profile.accountId!==accountId)throw Error('ACCOUNT_MISMATCH');Object.assign(draft,{accountId,handle:profile.handle})}
   const result=await send('blue-friends:auto-check-configure',draft);if(active){state=result;feedback.show('✓ 已保存',false,{anchor})}
  }catch(e){if(active)feedback.show(explain(e.message),true,{anchor})}finally{busy=false;paint();void read()}
 }
 q('[data-auto-retry]').onclick=()=>void read();toggle.onchange=save;hours.onchange=save;limit.onchange=save;
 const changed=(c,a)=>{if(a==='local'&&c['blue-friends:auto-check:v1'])void read()};api?.storage?.onChanged?.addListener(changed);
 if(api?.runtime?.sendMessage)void read();else q('[data-auto-summary]').textContent='请在Chrome插件中设置自动检查。';
 return {dispose(){feedback.dispose();active=false;ticket++;api?.storage?.onChanged?.removeListener(changed)}};
}
