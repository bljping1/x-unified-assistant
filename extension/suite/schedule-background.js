// 定时发帖（提醒式）：到点自动打开 X 的发帖页并填好文字，弹一条系统通知；发不发由你自己点。
// X 不允许插件替你发帖，这里也绝不自动点「发帖」。电脑睡着或 Chrome 关着错过了时间，就只提醒、不自动打开。
import {SCHEDULE_KEY, ALARM_PREFIX, LATE_MS, cleanSchedule, intentUrl} from './toolbox-core.js';

export function installSchedule(api = globalThis.chrome, {now = Date.now} = {}) {
  if (!api?.alarms || !api.storage) return {sync: async () => {}, fire: async () => {}, dispose() {}};
  let queue = Promise.resolve();
  const serial = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };
  const notify = (id, title, message) => { try { api.notifications?.create(id, {type: 'basic', iconUrl: api.runtime.getURL('assets/icons/icon-128.png'), title, message: message.slice(0, 180), priority: 1}); } catch { /* 没有通知权限就算了 */ } };
  async function read() { return cleanSchedule((await api.storage.local.get(SCHEDULE_KEY))[SCHEDULE_KEY]); }
  // 让闹钟和清单一致：待发的每条一个闹钟；已经过点太久的标成「错过」。
  const sync = () => serial(async () => {
    const list = await read(), t = now();
    let missed = 0;
    for (const item of list) if (item.state === 'pending' && item.at < t - LATE_MS) { item.state = 'missed'; item.done = t; missed++; }
    if (missed) await api.storage.local.set({[SCHEDULE_KEY]: list});
    const want = new Map(list.filter(x => x.state === 'pending').map(x => [ALARM_PREFIX + x.id, x.at]));
    for (const alarm of await api.alarms.getAll()) {
      if (!alarm.name.startsWith(ALARM_PREFIX)) continue;
      const at = want.get(alarm.name); // 改了时间的重新定；删掉 / 已处理的取消
      if (at === undefined || at > t && Math.abs(alarm.scheduledTime - at) > 1000) await api.alarms.clear(alarm.name);
    }
    const have = new Set((await api.alarms.getAll()).map(a => a.name));
    for (const [name, at] of want) if (!have.has(name)) await api.alarms.create(name, {when: Math.max(at, t + 1000)});
    if (missed) notify('xsuite-missed', 'X 统一助手：定时帖子错过了时间', `有 ${missed} 条定时帖子在电脑睡着或 Chrome 关着时到点了，打开「工具箱 → 定时发帖」重新安排或直接发。`);
  });
  const fire = name => serial(async () => {
    if (!name.startsWith(ALARM_PREFIX)) return;
    const list = await read(), item = list.find(x => ALARM_PREFIX + x.id === name && x.state === 'pending'), t = now();
    if (!item) return;
    item.done = t;
    if (t - item.at > LATE_MS) {
      item.state = 'missed';
      notify('xsuite-missed', 'X 统一助手：定时帖子错过了时间', '电脑睡着或 Chrome 关着时到点了，没有自动打开发帖页。打开「工具箱 → 定时发帖」再处理。');
    } else {
      item.state = 'opened';
      await api.tabs.create({url: intentUrl(item.text), active: true});
      notify('xsuite-post-' + item.id, '到点发帖了', `已打开 X 发帖页并填好文字，检查一下再点「发帖」：${item.text.replace(/\s+/g, ' ')}`);
    }
    await api.storage.local.set({[SCHEDULE_KEY]: list});
  });
  const onAlarm = alarm => { void fire(alarm.name); };
  const onChanged = (changes, area) => { if (area === 'local' && changes[SCHEDULE_KEY]) void sync(); };
  const onClicked = id => { if (id.startsWith('xsuite-')) { void api.tabs.create({url: api.runtime.getURL('suite/index.html#toolbox')}); try { api.notifications.clear(id); } catch { /* ignore */ } } };
  api.alarms.onAlarm.addListener(onAlarm);
  api.storage.onChanged?.addListener(onChanged);
  api.notifications?.onClicked?.addListener(onClicked);
  void sync();
  return {sync, fire, dispose() { api.alarms.onAlarm.removeListener(onAlarm); api.storage.onChanged?.removeListener(onChanged); api.notifications?.onClicked?.removeListener(onClicked); }};
}
