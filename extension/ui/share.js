import {cachedDisplayProfile} from './account-display.js';
import {createFeedback} from './feedback.js';
import {copyMarkup} from './copy-preferences.js';
import {extensionShareAvailable,shareToX} from '../src/sharing/extension-client.js';
import {dailyCardFromAccount,renderCard,encodeCard} from '../src/sharing/cards.js';
import {defaultSharePreferences,loadSharePreferences,saveSharePreferenceField,seedShareIdentity} from '../src/sharing/preferences.js';

export function mountShare(root,{account,message,storage,renderImage=renderCard,shareImage=shareToX,canShare=extensionShareAvailable(),api=globalThis.chrome}){
 const feedback=createFeedback(root);
 let empty=!account,pendingAccount=null;
 let imageBlob=null,sharing=false,attempt=null,card='daily',draftAccountId=account?.accountId??null;
 const templates={daily:{name:'今日蓝况',desc:'晒晒今天的双向奔赴',icon:'sun'},gem:{name:'蓝宝石名片',desc:'暂未开放 · 可预览卡片版式',icon:'gem'},rank:{name:'蓝友新星',desc:'暂未开放 · 可预览卡片版式',icon:'trophy'}};
 let previewTimer=null,preview=null;
 let alive=true,generation=0,url=null,preferences=defaultSharePreferences(),saved=true,didSave=false;
 let localStore=storage;const dirtyFields=new Set();
 try{if(!empty){localStore??=globalThis.localStorage;preferences=loadSharePreferences(localStore,draftAccountId)}}catch{saved=false}
 root.innerHTML=`<section class="panel share-panel"><div class="page-head"><div><div class="eyebrow">A LITTLE BLUE, WORTH SHARING</div><h1><span data-copy="把你的蓝，做成一张好看的卡。">把你的蓝，做成一张好看的卡。</span></h1><p class="sub"><span data-copy="每张卡只讲一件值得分享的事。先看图，再决定怎么说。">每张卡只讲一件值得分享的事。先看图，再决定怎么说。</span></p></div></div><div class="share-layout"><div class="share-controls"><h3><span data-copy="01 / 选一张属于今天的卡">01 / 选一张属于今天的卡</span></h3>${Object.entries(templates).map(([key,t])=>`<button class="template ${key===card?'active':''}" data-card="${key}" aria-pressed="${key===card}"><span class="tile"><i data-lucide="${t.icon}"></i></span><span><b>${copyMarkup(t.name)}</b><small>${copyMarkup(t.desc)}</small></span></button>`).join('')}<section class="share-signature" aria-label="自定义图片内容"><h3>自定义图片内容</h3><p class="help">修改即时预览，保存或分享时才生成图片；标题留空使用模板文案。统计数字仍来自检测记录。</p><label>标题第一行<input id="share-headline1" maxlength="18" placeholder="留空使用模板文案"></label><label>标题第二行<input id="share-headline2" maxlength="18" placeholder="留空使用模板文案"></label><label>图片签名<input id="share-signature" maxlength="18" placeholder="写一句自己的话（最多18字）"></label></section><section class="share-signature" aria-label="自定义署名"><h3>自定义署名</h3><p class="help">昵称与用户名仅用于署名，不代表身份认证。</p><label>昵称<input id="share-name" maxlength="200" autocomplete="off"></label><label>用户名<span class="handle-field">@<input id="share-handle" maxlength="15" autocomplete="off" spellcheck="false"></span></label></section><div class="caption-area"><label class="field"><span data-copy="02 / 配文，写成自己的语气">02 / 配文，写成自己的语气</span><textarea id="share-caption" maxlength="2000" rows="5"></textarea></label><small>配文可自由修改；是否符合 X 发布长度，以编辑器实际提示为准。</small><p id="share-save" role="status" aria-live="polite"></p><div class="toolbar"><button class="btn secondary" id="share-generate">保存图片</button><button class="btn" id="share-x" disabled>分享到 X</button><button class="btn secondary" id="share-retry" hidden>重试保存</button></div><p class="muted share-boundary">附图时会核对 X 登录用户名；已有草稿会保留。图片和配文进入编辑框后，由你检查并发布。</p></div></div><div class="share-preview preview-stage"><div id="share-image" class="pending-preview"></div><p id="share-image-status" role="status"></p></div></div></section>`;
 const $=selector=>root.querySelector(selector),fields={name:$('#share-name'),handle:$('#share-handle'),caption:$('#share-caption'),headline1:$('#share-headline1'),headline2:$('#share-headline2'),signature:$('#share-signature')};
 for(const [field,input] of Object.entries(fields))input.value=preferences[field]??'';
 const updateShare=()=>{$('#share-x').disabled=!canShare||!preview||!preview.exportable||sharing||card!=='daily'||!/^\w{1,15}$/.test(preferences.handle);};
 const showSave=()=>{if(!draftAccountId){$('#share-save').textContent='可以先编辑；识别 X 账号后自动保存。当前内容暂留本页，请勿关闭。';$('#share-retry').hidden=true;return}$('#share-save').textContent=saved?'修改后自动保存在此浏览器，仅用于当前本机账号。':'未能读取或保存本机草稿。当前内容仍可编辑，请重试保存。';$('#share-save').classList.toggle('error',!saved);$('#share-retry').hidden=saved};
 const touched=new Set();
 const persist=()=>{if(!draftAccountId){showSave();return;}try{if(!dirtyFields.size){preferences=loadSharePreferences(localStore,draftAccountId);for(const [field,input] of Object.entries(fields))input.value=preferences[field]??'';queuePreview();saved=true;didSave=false;showSave();return}for(const field of dirtyFields){saveSharePreferenceField(localStore,draftAccountId,field,preferences[field]);dirtyFields.delete(field)}saved=true;didSave=true}catch{saved=false}showSave()};
 for(const [field,input] of Object.entries(fields))input.oninput=()=>{touched.add(field);preferences={...preferences,[field]:input.value};dirtyFields.add(field);persist();feedback.show(!draftAccountId?'尚未保存：识别 X 账号后自动保存，请勿关闭页面。':saved?'✓ 已保存':'保存失败，内容仍保留在输入框；请重试保存。',!draftAccountId||!saved,{anchor:input});if(!sharing)attempt=null;updateShare();if(field!=='caption'||pendingAccount)queuePreview();};
 const selectCard=key=>{
  if(sharing)return;
  clearTimeout(previewTimer);
  card=key;generation++;imageBlob=null;attempt=null;
  if(url){URL.revokeObjectURL(url);url=null}
  root.querySelectorAll('[data-card]').forEach(b=>{b.classList.toggle('active',b.dataset.card===card);b.setAttribute('aria-pressed',String(b.dataset.card===card))});
  $('#share-image').className='pending-preview';
  $('#share-image').replaceChildren();
  $('#share-generate').disabled=empty||card!=='daily';
  $('#share-image-status').textContent=card==='daily'?(empty?'还没有本机账号记录，暂不能生成图片。':'请生成今日蓝况卡。'):'此卡片暂未开放，目前仅供预览版式；请选今日蓝况制作并分享。';updateShare();queuePreview();
 };
 root.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>selectCard(b.dataset.card));
 globalThis.lucide?.createIcons();
 $('#share-retry').onclick=persist;
 async function drawPreview(){
  clearTimeout(previewTimer);if(sharing||!alive)return;
  const ticket=++generation;
  try{
   const validIdentity=preferences.name.trim()&&/^[a-zA-Z0-9_]{1,15}$/.test(preferences.handle);
   const exportable=!!(account&&account.lastObservationAt!==null&&card==='daily'&&validIdentity);
   const now=Date.now(),model=exportable?dailyCardFromAccount(account,preferences):{...preferences,name:preferences.name.trim()||'你的昵称',handle:validIdentity?preferences.handle:'your_name',type:card,source:'fixture',value:null,returned:null,gems:null,generatedAt:now,observedAt:now,periodStart:now,periodEnd:now,...(card==='rank'?{size:'small',period:'today',rankStatus:'unknown'}:{})};
   const result=await renderImage(model,{encode:false,preview:!exportable});
   if(!alive||ticket!==generation)return;
   preview={...result,exportable};result.canvas.className='share-image';result.canvas.setAttribute('role','img');result.canvas.setAttribute('aria-label',[model.headline1,model.headline2,model.name,model.signature,exportable?'今日蓝况预览':'待核实版式预览'].filter(Boolean).join(' · '));
   $('#share-image').className='';$('#share-image').replaceChildren(result.canvas);
   $('#share-image-status').textContent=exportable?'预览与保存、分享的图片一致；点击按钮时才生成 PNG。':card!=='daily'?'此卡片暂未开放，仅供预览版式。':!validIdentity?'填写昵称和有效用户名后即可制作；暂无检测记录时仅供预览。':'完成首次检测后即可保存或分享，当前仅供预览。';
  }catch{if(alive&&ticket===generation)$('#share-image-status').textContent='预览暂未完成，请检查输入后重试。'}
  finally{if(alive&&ticket===generation){$('#share-generate').disabled=!preview?.exportable;updateShare()}}
 }
 function queuePreview(){
  clearTimeout(previewTimer);if(sharing||!alive)return;
  if(pendingAccount){account=pendingAccount;empty=false;pendingAccount=null;}
  generation++;preview=null;imageBlob=null;attempt=null;updateShare();
  if(url){URL.revokeObjectURL(url);url=null}
  $('#share-image').replaceChildren();$('#share-generate').disabled=true;
  $('#share-image-status').textContent='正在更新预览…';previewTimer=setTimeout(()=>void drawPreview(),80);
 }
 async function currentBlob(){
  if(imageBlob)return imageBlob;
  const current=preview,ticket=generation;if(!current?.exportable)throw Error('PREVIEW_NOT_READY');
  const blob=await encodeCard(current.canvas);
  if(!alive||ticket!==generation)throw Error('PREVIEW_CHANGED');
  imageBlob=blob;return blob;
 }
 $('#share-generate').onclick=async()=>{
  if(!preview?.exportable||sharing)return;
  $('#share-generate').disabled=true;
  try{const blob=await currentBlob();if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='blue-friends-daily.png';link.click();$('#share-image-status').textContent='图片已保存，尚未发布到 X。';}
  catch{if(alive)message('保存未完成，请等预览更新后重试。',true)}
  finally{if(alive)$('#share-generate').disabled=!preview?.exportable}
 };
 $('#share-x').onclick=async()=>{
  if(!preview?.exportable||sharing)return;
  attempt??={getBlob:currentBlob,accountId:account.accountId,handle:preferences.handle,caption:preferences.caption,operationId:crypto.randomUUID()};
  sharing=true;updateShare();$('#share-generate').disabled=true;
  for(const input of Object.values(fields))input.disabled=true;root.querySelectorAll('[data-card]').forEach(b=>b.disabled=true);
  $('#share-image-status').textContent='正在核对 X 账号并附图，请稍候…';feedback.show('正在核对 X 账号并附图…',false,{anchor:$('#share-x'),pending:true});
  try{
   const result=await shareImage(attempt);
   if(!alive)return;
   const reasons={ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',BROWSER_SESSION_CHANGED:'浏览器会话已变化，请重新点击附图并核对当前账号。',PREVIOUS_TAB_CLOSED:'上次编辑器已关闭。如需再次分享，请重新点击附图。',ALREADY_ATTEMPTED:'这次分享已经处理过，请到 X 查看草稿。',EXISTING_SHARE_TAB:'上次分享的编辑框仍然打开，已为你切换过去。请先处理该草稿。',ACCOUNT_MISMATCH:'X 登录用户名与图片署名不一致，请核对后重新生成。',EXISTING_DRAFT:'X 编辑框已有内容，已保留原草稿。',IMAGE_GENERATION_FAILED:'图片未能生成，请重试分享。',PERMISSION_REQUIRED:'尚未允许访问 X，可再次点击分享到 X 授权。',EXTENSION_REQUIRED:'请在已安装的蓝朋友插件中使用附图。',PREVIOUS_ATTEMPT_UNRESOLVED:'上次结果尚未确认，已打开原编辑器。请检查并处理草稿，关闭该标签后再试。'};
   $('#share-image-status').textContent=result.status==='attached'?'图片已附到 X 草稿，尚未发布。'+(result.caption==='not_applied'?'配文未能完整填入，请在 X 检查。':'请到 X 检查并决定是否发布。'):reasons[result.reason]||(result.status==='needs_review'?'附图结果待核实，请检查并处理 X 草稿，关闭该标签后再试。不会自动重传。':'未完成附图，请检查 X 登录状态和编辑器。');
   feedback.show($('#share-image-status').textContent,result.status!=='attached',{anchor:$('#share-x')});
   if(['failed','attached','previous_attempt'].includes(result.status))attempt=null;
  }catch{if(alive){$('#share-image-status').textContent='附图结果待核实，请检查 X 草稿后再操作。';feedback.show($('#share-image-status').textContent,true,{anchor:$('#share-x')})}}
  finally{sharing=false;if(alive){for(const input of Object.values(fields))input.disabled=false;root.querySelectorAll('[data-card]').forEach(b=>b.disabled=false);$('#share-generate').disabled=!preview?.exportable;updateShare();if(pendingAccount&&!attempt)updateAccount(pendingAccount);}}
 };
 if(empty){$('#share-generate').disabled=true;$('#share-image-status').textContent='完成检测后可制作今日蓝况卡；另外两种卡片暂未开放，仅供预览版式。';}
 showSave();updateShare();
 function fillIdentity(profile){
  if(!alive||sharing||imageBlob)return;
   if(!profile?.accountId||draftAccountId&&draftAccountId!==profile.accountId)return;
   draftAccountId=profile.accountId;localStore??=globalThis.localStorage;
   const before=preferences,stored=seedShareIdentity(localStore,draftAccountId,profile);
   preferences={...stored};for(const field of touched)preferences[field]=before[field];
   for(const [field,input] of Object.entries(fields))input.value=preferences[field]??'';
   if(dirtyFields.size)persist();else{saved=true;didSave=true;showSave();}
   if(before.name!==preferences.name||before.handle!==preferences.handle){generation++;$('#share-generate').disabled=empty||card!=='daily';}
   updateShare();queuePreview();
 }
 const ready=(async()=>{
  if(!saved)return;
  // Cached identity is only a card signature; X authorization is checked at upload.
  if(draftAccountId&&api?.storage?.local?.get){
   try{const key='blue-friends:profile:'+draftAccountId,cache=await api.storage.local.get([key,'blue-friends:last-profile']);const profile=cachedDisplayProfile(cache,draftAccountId);if(profile?.accountId===draftAccountId){fillIdentity(profile);if(alive&&!sharing)await drawPreview()}}catch{}
  }
  if(!api?.runtime?.sendMessage)return;
  try{
   const response=await api.runtime.sendMessage({type:'blue-friends:account-refresh'});
   if(!alive||sharing||imageBlob||response?.status!=='ok'||response.account?.status!=='identified')return;
   fillIdentity(response.account.profile);
  }catch{if(alive&&!touched.size){$('#share-save').textContent='自动填写暂不可用，可手动填写署名。当前未保存的编辑请勿关闭。'}}
 })().finally(async()=>{if(alive&&!sharing)await drawPreview()});
 function updateAccount(value){
  if(!alive||!value||value.accountId!==(account?.accountId??draftAccountId))return;
  if(sharing||attempt){pendingAccount=value;return;}
  if(account&&value.instanceId===account.instanceId&&value.revision<=account.revision)return;
  account=value;empty=false;pendingAccount=null;queuePreview();
 }
 return {ready,updateAccount,getAccountId:()=>draftAccountId,dispose(){feedback.dispose();clearTimeout(previewTimer);alive=false;generation++;if(url){URL.revokeObjectURL(url);url=null}}};
}
