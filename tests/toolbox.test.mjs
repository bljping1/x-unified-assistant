import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {parseHandle, cleanWatch, cleanSearch, cleanSearches, searchQuery, searchUrl, watchSearchUrls, timeAgo, MAX_WATCH} from '../extension/suite/viral-core.js';
import {SCHEDULE_KEY, ALARM_PREFIX, LATE_MS, cleanSchedule, intentUrl, watermarkAnchor, cleanWatermark, viewTrend, newId} from '../extension/suite/toolbox-core.js';
import {installSchedule} from '../extension/suite/schedule-background.js';
globalThis.crypto ??= webcrypto;
const NOW = new Date(2026, 10, 11, 12, 0).getTime();

test('账号监控：@名字、主页链接、帖子链接都认得；去重、最多 50 个；X 自己的页面不算账号', () => {
  assert.equal(parseHandle('@ElonMusk'), 'elonmusk');
  assert.equal(parseHandle('https://x.com/DesertCamelX/status/123'), 'desertcamelx');
  assert.equal(parseHandle('twitter.com/abc_1?lang=zh'), 'abc_1');
  for (const bad of ['', '@', 'x'.repeat(16), 'https://x.com/home', 'https://x.com/search?q=1', 'https://evil.com/abc', '@a b']) assert.equal(parseHandle(bad), null, bad);
  assert.deepEqual(cleanWatch(['@A', 'a', 'B', 'bad name']), ['a', 'b']);
  assert.equal(cleanWatch(Array.from({length: 60}, (_, i) => 'u' + i)).length, MAX_WATCH);
});

test('关键词搜索：拼成 X 高级搜索语句和链接', () => {
  const s = {name: 'AI', words: 'AI 工具', any: 'ChatGPT, Claude、Gemini', exclude: '抽奖 -广告', lang: 'zh', days: 3, minLikes: 100, minReposts: '20', minReplies: 0, originals: true, sort: 'live'};
  assert.equal(searchQuery(s, NOW), 'AI 工具 (ChatGPT OR Claude OR Gemini) -抽奖 -广告 lang:zh min_faves:100 min_retweets:20 -filter:replies since:2026-11-08');
  const url = new URL(searchUrl(s, NOW));
  assert.equal(url.origin + url.pathname, 'https://x.com/search'); assert.equal(url.searchParams.get('f'), 'live'); assert.equal(url.searchParams.get('q'), searchQuery(s, NOW));
  assert.equal(new URL(searchUrl({words: 'web3'})).searchParams.get('f'), 'top');
  assert.equal(searchQuery({any: '单个'}), '单个');
  assert.equal(searchQuery({words: '  '}), ''); assert.equal(searchUrl({}), '');
  const c = cleanSearch({words: 'x', lang: 'fr', days: 2, minLikes: -5, sort: 'evil', originals: 'yes'});
  assert.deepEqual([c.lang, c.days, c.minLikes, c.sort, c.originals], ['', 0, 0, 'top', false]);
  assert.equal(cleanSearches([{words: 'a'}, null, {any: 'b'}, {}, ...Array.from({length: 20}, () => ({words: 'z'}))]).length, 12);
});

test('监控账号的最新原创：每 15 个账号一组 from: 搜索', () => {
  const urls = watchSearchUrls(Array.from({length: 20}, (_, i) => 'u' + i));
  assert.equal(urls.length, 2);
  const q = new URL(urls[1]).searchParams.get('q');
  assert.equal(q, '(from:u15 OR from:u16 OR from:u17 OR from:u18 OR from:u19) -filter:replies');
  assert.equal(new URL(urls[0]).searchParams.get('f'), 'live');
  assert.deepEqual(watchSearchUrls([]), []);
  assert.equal(timeAgo(NOW - 30000, NOW), '刚刚'); assert.equal(timeAgo(NOW - 3 * 3600000, NOW), '3 小时前'); assert.equal(timeAgo(NOW - 50 * 3600000, NOW), '2 天前');
});

test('定时发帖清单：只留认得的条目，待发的按时间排，已处理的最多 20 条', () => {
  const list = [
    {id: 'bbbbbbbb', text: '晚一点', at: NOW + 7200000}, {id: 'aaaaaaaa', text: '早一点', at: NOW + 3600000},
    {id: 'bad id', text: 'x', at: NOW}, {id: 'cccccccc', text: '  ', at: NOW}, {id: 'dddddddd', text: 'x', at: 'soon'},
    ...Array.from({length: 25}, (_, i) => ({id: 'done' + String(i).padStart(4, '0'), text: '旧的', at: NOW - i * 1000, state: 'opened', done: NOW - i * 1000})),
  ];
  const clean = cleanSchedule(list);
  assert.deepEqual(clean.slice(0, 2).map(x => x.text), ['早一点', '晚一点']);
  assert.equal(clean.length, 22); assert.equal(clean[2].id, 'done0000');
  assert.equal(intentUrl('你好 #AI & 测试'), 'https://x.com/intent/post?text=%E4%BD%A0%E5%A5%BD+%23AI+%26+%E6%B5%8B%E8%AF%95');
  assert.match(newId(), /^[a-z0-9]{12}$/);
});

function fakeChrome(store = {}) {
  const alarmMap = new Map(), tabs = [], notes = [], listeners = {alarm: [], storage: [], click: []};
  return {store, alarmMap, opened: tabs, notes, listeners,
    runtime: {getURL: p => 'chrome-extension://ext/' + p},
    storage: {local: {get: async k => ({[k]: store[k]}), set: async v => Object.assign(store, v)}, onChanged: {addListener: f => listeners.storage.push(f), removeListener() {}}},
    alarms: {getAll: async () => [...alarmMap.values()], clear: async n => alarmMap.delete(n), create: async (name, {when}) => { alarmMap.set(name, {name, scheduledTime: when}); }, onAlarm: {addListener: f => listeners.alarm.push(f), removeListener() {}}},
    tabs: {create: async v => { tabs.push(v.url); }},
    notifications: {create: (id, o) => notes.push([id, o.title, o.message]), clear() {}, onClicked: {addListener: f => listeners.click.push(f), removeListener() {}}}};
}

test('定时发帖后台：按清单定闹钟；到点打开 X 发帖页（填好文字）并通知；从不替你发帖', async () => {
  let t = NOW;
  const api = fakeChrome({[SCHEDULE_KEY]: [{id: 'aaaaaaaa', text: '早上好，X！', at: NOW + 3600000}, {id: 'bbbbbbbb', text: '已取消', at: NOW + 3600000, state: 'cancelled'}]});
  api.alarmMap.set(ALARM_PREFIX + 'gone0000', {name: ALARM_PREFIX + 'gone0000', scheduledTime: NOW + 1});
  api.alarmMap.set('other-alarm', {name: 'other-alarm', scheduledTime: NOW + 1});
  const s = installSchedule(api, {now: () => t});
  await s.sync();
  assert.deepEqual([...api.alarmMap.keys()].sort(), ['other-alarm', ALARM_PREFIX + 'aaaaaaaa']);
  assert.equal(api.alarmMap.get(ALARM_PREFIX + 'aaaaaaaa').scheduledTime, NOW + 3600000);
  t = NOW + 3600000 + 5000;
  await s.fire(ALARM_PREFIX + 'aaaaaaaa');
  assert.deepEqual(api.opened, [intentUrl('早上好，X！')]);
  assert.equal(api.store[SCHEDULE_KEY].find(x => x.id === 'aaaaaaaa').state, 'opened');
  assert.match(api.notes.at(-1)[1], /到点发帖了/); assert.match(api.notes.at(-1)[2], /自己再点「发帖」|再点「发帖」/);
  await s.fire(ALARM_PREFIX + 'aaaaaaaa'); // 同一条不会打开两次
  assert.equal(api.opened.length, 1);
});

test('定时发帖后台：电脑睡着 / Chrome 关着错过了时间，只提醒、不自动打开发帖页', async () => {
  let t = NOW;
  const api = fakeChrome({[SCHEDULE_KEY]: [{id: 'aaaaaaaa', text: '迟到的闹钟', at: NOW - LATE_MS - 60000}, {id: 'cccccccc', text: '还没到', at: NOW + 60000}]});
  const s = installSchedule(api, {now: () => t});
  await s.sync();
  const list = api.store[SCHEDULE_KEY];
  assert.equal(list.find(x => x.id === 'aaaaaaaa').state, 'missed'); assert.equal(list.find(x => x.id === 'cccccccc').state, 'pending');
  assert.match(api.notes.at(-1)[1], /错过/); assert.deepEqual(api.opened, []);
  t = NOW + 60000 + LATE_MS + 1;
  await s.fire(ALARM_PREFIX + 'cccccccc');
  assert.equal(api.store[SCHEDULE_KEY].find(x => x.id === 'cccccccc').state, 'missed'); assert.deepEqual(api.opened, []);
});

test('水印位置和设置；限流自查只在数据够时下结论', () => {
  assert.deepEqual(watermarkAnchor('br', 1000, 500, 20), {x: 980, y: 480, align: 'right', baseline: 'bottom'});
  assert.deepEqual(watermarkAnchor('tl', 1000, 500, 20), {x: 20, y: 20, align: 'left', baseline: 'top'});
  assert.deepEqual(watermarkAnchor('c', 1000, 500, 20), {x: 500, y: 250, align: 'center', baseline: 'middle'});
  assert.deepEqual(cleanWatermark({text: '@me', spot: 'evil', size: 99, opacity: 'x', color: 'red'}), {text: '@me', spot: 'br', size: 12, opacity: 70, color: 'light'});
  const g = (posts, views, pPosts, pViews) => ({totals: {posts, replies: 0, views}, previous: {posts: pPosts, replies: 0, views: pViews}});
  assert.equal(viewTrend(null).level, 'none');
  assert.equal(viewTrend(g(2, 100, 5, 5000)).level, 'none');
  assert.deepEqual([viewTrend(g(5, 1000, 5, 5000)).level, viewTrend(g(5, 1000, 5, 5000)).change], ['bad', -80]);
  assert.equal(viewTrend(g(5, 3000, 5, 5000)).level, 'warn');
  assert.equal(viewTrend(g(5, 4900, 5, 5000)).level, 'ok');
});
