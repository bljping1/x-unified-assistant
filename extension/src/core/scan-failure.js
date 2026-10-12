import {scanResumeBlockReason} from './scan-resume.js';
// Presentation of persisted fixed categories only, never raw browser errors.
export function scanFailureMessage(task,fallback=''){
 if(task?.status==='paused'&&task.reason==='RATE_LIMITED'){
  return `读取${task.listKind==='followers'?'粉丝':'关注'}列表时，本次请求受到 X 频率限制，检测已暂停，记录已保留。`+(scanResumeBlockReason(task)?'原读取会话已不可恢复，请稍后重新检测。':'请稍后点击继续；仅在原页面和分页位置仍可核对时恢复，不会自动重试。');
 }
 const failureState=['paused','interrupted'].includes(task?.status)&&['PAGE_ERROR','TAB_CLOSED','TAB_TAKEN_OVER'].includes(task.reason);
 if(failureState&&task.lastFailure?.code==='RATE_LIMITED')return `读取${task.listKind==='followers'?'粉丝':'关注'}列表时，X 暂时限制了列表请求，检测已停止。已保存的名单保留，本次无法从原位置继续；请稍后重新检测，避免连续重试。`;
 const blocked=scanResumeBlockReason(task);
 if(blocked==='RESPONSE_CHECKPOINT_MISMATCH')return '本次检测的恢复记录不完整，无法从原位置继续。已保存的名单保留，请重新检测。';
 if(blocked==='SESSION_EXPIRED')return '本次检测的页面读取会话已过期，无法从原位置继续。已保存的名单保留，请重新检测。';
 if(task?.status==='paused'&&task.reason==='USER_INTERACTION'){
  const interaction={LIST_SCROLL:'检测页的名单被手动滚动，已暂停；记录已保留，可继续检测。',RELATION_CONTROL:'检测页的关系按钮被手动操作，已暂停；请确认页面状态后继续。'}[task.interaction?.kind];
  if(interaction)return interaction;
 }
 if(!['paused','interrupted'].includes(task?.status)||!['PAGE_ERROR','TAB_CLOSED','TAB_TAKEN_OVER'].includes(task.reason))return fallback;
 const messages={ACCOUNT_NAVIGATION_UNAVAILABLE:'当前 X 页面未显示账号入口，暂时无法核验登录身份。请等待页面加载完成；若仍未恢复，请回到 X 首页后重试。已有记录保留。',
  PAGINATION_CONFLICT:'X 列表提前加载了尚未接收的分页，检测已暂停以免遗漏；已保存的名单保留，请重新检测。',
  ACCOUNT_MISMATCH:'检测因 X 账号核验未通过而暂停，请确认登录账号。',
  ACCOUNT_IDENTITY_NOT_READY:'X 账号信息尚未就绪，检测已暂停。',
  ACCOUNT_IDENTITY_CONFLICT:'X 页面中的账号信息存在冲突，检测已暂停。',
  ACCOUNT_IDENTITY_SOURCE_LIMIT:'X 账号信息超出读取范围，检测已暂停。',
  ACCOUNT_IDENTITY_UNAVAILABLE:'暂时无法核验 X 账号，检测已暂停。',
  PAGE_LOAD_TIMEOUT:'等待 X 检测页就绪超时，检测已暂停。',
  SCAN_TAB_UNAVAILABLE:'暂时无法读取检测页状态，检测已暂停。',
  BROWSER_SESSION_CHANGED:'浏览器会话已改变，原检测页绑定已失效。'
 };
 const primary=messages[task.lastFailure?.code];
 if(!primary)return fallback;
 return primary+(task.reason==='TAB_CLOSED'?' 检测页随后已关闭。':task.reason==='TAB_TAKEN_OVER'?' 原检测页绑定也已失效。':'');
}
