import { PLATFORM_NAMES, normalizePublishData, isSafeMediaUrl } from './creator-guard.js';

const root = document.getElementById('creator-publish');
root.innerHTML = `<header><p class="creator-eyebrow">本次任务确认</p><h1>核对内容，再分发</h1></header>
  <p role="status" aria-live="polite" class="creator-status">正在准备素材…</p>
  <section class="creator-box"><h3>目标平台</h3><p class="task-platforms"></p><h3>标题</h3><p class="task-title"></p><h3>正文</h3><pre class="task-content"></pre><h3>素材</h3><p class="task-media-count"></p><div class="creator-task-media"></div></section>
  <section class="creator-box"><label class="creator-check"><input type="checkbox" name="auto" disabled> 本次自动点击平台最终发布按钮</label><p>默认关闭。关闭时仅执行素材上传和表单填充，随后由你在目标平台完成发布。</p>
  <label class="creator-check creator-review-check"><input type="checkbox" name="reviewed" disabled> 我已核对本次目标平台、完整正文和全部素材</label>
  <button type="button" class="creator-primary" data-action="start" disabled>确认后打开平台并填入内容</button><p>请保持此窗口打开，直到任务结束。平台页面可能变化；脚本执行结果不代表已成功发布，请逐个平台核对。</p></section>
  <section class="creator-box task-result" hidden><h3>任务结果</h3><ul></ul><button type="button" data-action="close">关闭本任务创建的平台标签页</button></section>`;
const $ = selector => root.querySelector(selector);
const status = (text, error = false) => { $('.creator-status').textContent = text; $('.creator-status').classList.toggle('is-error', error); };
const urls = new Set();
let task = null, taskId = null, ready = false, consumed = false;
const send = async message => { const result = await chrome.runtime.sendMessage(message); if (!result || result.error || result.ok === false) throw new Error(result?.error || '后台没有返回结果'); return result; };

async function prepareMedia(media) {
  if (!isSafeMediaUrl(media.url, chrome.runtime.id)) throw new Error(`素材地址无效：${media.name}`);
  const response = await fetch(media.url, { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw new Error(`读取素材失败：${media.name}（HTTP ${response.status}）`);
  const max = (media.type.startsWith('video/') ? 100 : 8) * 1024 * 1024;
  if (Number(response.headers.get('content-length')) > max) throw new Error(`素材过大：${media.name}`);
  const reader = response.body?.getReader(); let blob;
  if (reader) {
    const chunks = []; let size = 0;
    for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length;
      if (size > max) { await reader.cancel(); throw new Error(`素材过大：${media.name}`); } chunks.push(value); }
    blob = new Blob(chunks, { type: media.type });
  } else { blob = await response.blob(); if (blob.size > max) throw new Error(`素材过大：${media.name}`); }
  const url = URL.createObjectURL(blob); urls.add(url);
  const element = document.createElement(media.type.startsWith('video/') ? 'video' : 'img');
  element.src = url; element.title = media.name;
  if (element.tagName === 'VIDEO') { element.controls = true; element.preload = 'metadata'; }
  else element.alt = media.name;
  $('.creator-task-media').append(element);
  return { ...media, url };
}

async function load() {
  const result = await send({ action: 'X_DIST_PUBLISH_REQUEST_SYNC_DATA' });
  if (!result.syncData) throw new Error('没有待确认任务，请从工作台或 X 分发按钮重新发起');
  if (result.used) throw new Error('该任务已执行，请回到工作台发起新任务');
  taskId = result.taskId; task = normalizePublishData(result.syncData, chrome.runtime.id); task.isAutoPublish = false;
  $('.task-platforms').textContent = task.platforms.map(p => PLATFORM_NAMES[p.name]).join('、');
  $('.task-title').textContent = task.data.title || '（无标题）';
  $('.task-content').textContent = task.data.content || '（无正文）';
  $('.task-media-count').textContent = task.data.video ? '1 个视频' : `${task.data.images.length} 张图片`;
  if (task.data.video) task.data.video = await prepareMedia(task.data.video);
  else { const images = []; for (const media of task.data.images) images.push(await prepareMedia(media)); task.data.images = images; }
  ready = true; $('[name="auto"]').disabled = false; $('[name="reviewed"]').disabled = false; status('素材已准备好。核对本页内容后，勾选确认并开始。');
}

$('[name="auto"]').addEventListener('change', event => {
  if (event.target.checked) {
    const targets = task?.platforms.map(p => PLATFORM_NAMES[p.name]).join('、') || '所选平台';
    if (!window.confirm(`启用本次自动发布后，脚本会在 ${targets} 尝试点击最终发布按钮。\n标题：${task?.data.title || '无标题'}\n请先核对本页完整正文和素材。是否启用？`)) event.target.checked = false;
  }
  $('[name="reviewed"]').checked = false;
  $('[data-action="start"]').disabled = true;
  $('[data-action="start"]').textContent = event.target.checked ? '再次确认并自动发布本页内容' : '确认后打开平台并填入内容';
});
$('[name="reviewed"]').addEventListener('change', () => { $('[data-action="start"]').disabled = !ready || consumed || !$('[name="reviewed"]').checked; });
$('[data-action="start"]').addEventListener('click', async event => {
  if (!event.isTrusted || !ready || consumed || !$('[name="reviewed"]').checked) return;
  const automatic = $('[name="auto"]').checked;
  const targets = task.platforms.map(p => PLATFORM_NAMES[p.name]).join('、');
  if (!window.confirm(`本次目标：${targets}\n标题：${task.data.title || '无标题'}\n正文：${task.data.content.length} 字；素材：${task.data.video ? '1 个视频' : task.data.images.length + ' 张图片'}\n${automatic ? '将尝试最终发布本页显示的内容。' : '将上传素材并填入本页显示的内容。'}\n是否立即执行本次任务？`)) return;
  const button = event.currentTarget; button.disabled = true;
  $('[name="auto"]').disabled = true; $('[name="reviewed"]').disabled = true;
  try {
    task.isAutoPublish = automatic; status('正在打开目标平台并执行填充流程…');
    consumed = true;
    const result = await send({ action: 'X_DIST_PUBLISH_NOW', taskId, data: task, confirmation: { reviewed: true, autoApproved: automatic } });
    const list = $('.task-result ul'); list.replaceChildren();
    for (const item of result.tabs || []) {
      const li = document.createElement('li'); const a = document.createElement('a'); a.href = '#'; a.textContent = `${item.platformLabel || '平台'}：打开核对实际结果`;
      a.addEventListener('click', async event => { event.preventDefault(); const tab = item.tab || item; await chrome.tabs.update(tab.id, { active: true }); if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true }); }); li.append(a); list.append(li);
    }
    $('.task-result').hidden = false;
    status(automatic ? '平台脚本已结束。请逐个平台核对是否实际发布成功。' : '平台脚本已结束。请检查素材和正文，再手动发布。');
  } catch (error) { status(`${error.message}。此任务不会自动重试，请核对平台后再决定是否新建任务。`, true); }
});
$('[data-action="close"]').addEventListener('click', async event => {
  if (!window.confirm('关闭本任务创建的平台标签页？其中未发布的表单内容可能丢失。')) return;
  event.currentTarget.disabled = true;
  try { const result = await send({ action: 'X_DIST_CLOSE_GROUP', taskId }); status(`已关闭 ${result.closed} 个任务标签页。`); }
  catch (error) { status(error.message, true); }
});
window.addEventListener('pagehide', () => { for (const url of urls) URL.revokeObjectURL(url); });
load().catch(error => status(error.message, true));
