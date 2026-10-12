import test from 'node:test';
import assert from 'node:assert/strict';
import '../extension/suite/interactions-core.js';
import { installInteractions, INTERACTIONS_KEY, INTERACTIONS_RANKING_MESSAGE } from '../extension/suite/interactions-background.js';
const C = globalThis.XSuiteInteractionsCore;
const NOW = Date.UTC(2026, 8, 28, 12), DAY = 86400000;
const owner = {accountId: '1', handle: 'alice'};
const post = (id, authorId = '2', extra = {}) => ({id, authorId, authorHandle: authorId === '1' ? 'alice' : 'bob', ...extra});
const apply = (state, posts, at = NOW, observed = owner) => C.apply(state, observed, {posts, users: []}, at);
const rank = (state, options = {}) => C.ranking(state, options, NOW);
function populated() {
  const state = C.emptyState();
  apply(state, [post('100', '2', {favorited: true}), post('101', '1', {replyToId: '2', replyToHandle: 'bob'}), post('102', '2', {replyToId: '1', replyToHandle: 'alice'})], NOW - DAY);
  return state;
}
test('ranking aggregates exact pair directions and exposes only local observed counts', () => {
  const data = rank(populated());
  assert.equal(data.total, 1); assert.equal(data.coverage.complete, false);
  assert.equal(data.account.accountId, '1'); assert.equal(data.rows[0].targetId, '2');
  const row = data.rows[0];
  assert.equal(row.outgoing.like, 1); assert.equal(row.outgoing.reply, 1);
  assert.equal(row.incoming.reply, 1); assert.equal(row.incoming.like, null);
  assert.equal(row.outgoingTotal, 2); assert.equal(row.incomingTotal, 1);
  assert.equal(row.total, 3); assert.equal(row.difference, 1);
  assert.equal(row.firstObservedAt, NOW - DAY); assert.equal(row.lastObservedAt, NOW - DAY);
  assert.equal(Object.hasOwn(data, 'events'), false);
});
test('repeat observations and duplicate stored keys do not inflate rankings; cancellation removes active count', () => {
  const state = C.emptyState(), liked = post('100', '2', {favorited: true});
  apply(state, [liked], NOW - 2 * DAY); apply(state, [liked, liked], NOW - DAY);
  const events = state.accounts['1'].events; events.duplicate = structuredClone(events['1:2:like:100']);
  assert.equal(rank(state).rows[0].outgoingTotal, 1);
  apply(state, [post('100', '2', {favorited: false})], NOW);
  assert.equal(rank(state).rows[0].outgoingTotal, 0);
  assert.equal(rank(state).rows[0].incomingTotal, null);
  assert.equal(rank(state).rows[0].difference, null);
});
test('unseen incoming coverage and first-seen false never claim historical zeros', () => {
  const state = C.emptyState(); apply(state, [post('100', '2', {favorited: false, retweeted: false})]);
  assert.deepEqual(rank(state).rows, []);
  apply(state, [post('101', '2', {favorited: true})]);
  const row = rank(state).rows[0];
  assert.equal(row.incomingTotal, null); assert.equal(row.difference, null);
  assert.deepEqual(row.incoming, {like: null, reply: null, repost: null, quote: null});
});
test('7/30/90-day windows use inclusive first local record, never later re-observation', () => {
  const state = C.emptyState();
  apply(state, [post('100', '2', {favorited: true})], NOW - 7 * DAY);
  apply(state, [post('101', '2', {favorited: true})], NOW - 7 * DAY - 1);
  apply(state, [post('102', '2', {favorited: true})], NOW - 30 * DAY);
  apply(state, [post('103', '2', {favorited: true})], NOW - 90 * DAY);
  apply(state, [post('104', '2', {favorited: true})], NOW - 91 * DAY);
  apply(state, [post('104', '2', {favorited: true})], NOW);
  assert.equal(rank(state, {windowDays: 7}).rows[0].total, 1);
  assert.equal(rank(state, {windowDays: 30}).rows[0].total, 3);
  assert.equal(rank(state, {windowDays: 90}).rows[0].total, 4);
  assert.equal(rank(state).rows[0].total, 5);
  assert.equal(rank(state).rows[0].lastObservedAt, NOW);
});
test('unknown/future timing remains visible only in all records, with explicit coverage metadata', () => {
  const state = populated(), events = state.accounts['1'].events;
  delete events['1:2:like:100'].firstObservedAt;
  events['1:2:reply:101'].firstObservedAt = NOW + 1;
  const all = rank(state), limited = rank(state, {windowDays: 7});
  assert.equal(all.rows[0].total, 3); assert.equal(all.coverage.unknownTimeEvents, 2);
  assert.equal(limited.rows[0].total, 1); assert.equal(limited.rows[0].outgoingTotal, null);
});
test('account selection is stable-ID isolated; defaults to latest observed local account', () => {
  const state = populated();
  apply(state, [post('100', '2', {favorited: true})], NOW, {accountId: '3', handle: 'carol'});
  assert.equal(rank(state).account.accountId, '3'); assert.equal(rank(state).rows[0].total, 1);
  assert.equal(rank(state, {accountId: '1'}).rows[0].total, 3);
  assert.equal(rank(state, {accountId: '1'}).accounts.length, 2);
  assert.throws(() => rank(state, {accountId: '9'}), /没有本机/);
  assert.throws(() => rank(state, {accountId: '__proto__'}), /账号参数/);
});
test('same handle across IDs does not merge authors or make an ambiguous profile link authoritative', () => {
  const state = C.emptyState();
  apply(state, [post('100', '2', {favorited: true}), post('101', '3', {favorited: true})]);
  const rows = rank(state).rows;
  assert.equal(rows.length, 2); assert.deepEqual(rows.map(r => r.targetId), ['2', '3']);
  assert.ok(rows.every(r => r.handleConflict && r.total === 1));
});
test('direction sorting and bounded pagination preserve stable rank positions', () => {
  const state = populated();
  apply(state, [post('103', '3', {replyToId: '1'}), post('104', '3', {replyToId: '1'}), post('105', '3', {replyToId: '1'}), post('106', '3', {replyToId: '1'})]);
  assert.deepEqual(rank(state, {sort: 'outgoing'}).rows.map(r => r.targetId), ['2', '3']);
  assert.deepEqual(rank(state, {sort: 'incoming'}).rows.map(r => r.targetId), ['3', '2']);
  assert.deepEqual(rank(state, {sort: 'both'}).rows.map(r => r.targetId), ['3', '2']);
  apply(state, Array.from({length: 65}, (_, i) => post(String(200 + i), String(10 + i), {favorited: true})));
  assert.equal(rank(state).rows.length, 50);
  const second = rank(state, {page: 1}); assert.equal(second.rows[0].rank, 51); assert.equal(second.rows.length, 17);
  assert.equal(rank(state, {page: 999}).page, 1);
});
test('bad params fail read-only and invalid or unrelated stored events are excluded', () => {
  const state = populated(), a = state.accounts['1']; a.capacityReached = true; a.truncated = true;
  a.events.bad = {actor: '7', target: '8', kind: 'like', postId: '109', active: true};
  const before = structuredClone(state), result = rank(state);
  assert.equal(result.coverage.invalidEvents, 1); assert.equal(result.rows[0].total, 3);
  assert.equal(result.coverage.capacityReached, true); assert.equal(result.coverage.truncated, true);
  for (const options of [{windowDays: 8}, {sort: 'injected'}, {page: -1}]) assert.throws(() => rank(state, options));
  assert.deepEqual(state, before);
});
test('empty local state returns a meaningful empty ranking without a fabricated observer', () => {
  const data = rank(C.emptyState()); assert.equal(data.account, null); assert.deepEqual(data.accounts, []); assert.deepEqual(data.rows, []); assert.equal(data.total, 0);
});
test('only the own top-level suite can read ranking accounts; ranking never probes X or writes storage', async () => {
  const state = populated(); let listener, probes = 0, reads = 0, writes = 0;
  const runtimeId = 'a'.repeat(32), base = 'chrome-extension://' + runtimeId + '/';
  const api = {runtime: {id: runtimeId, getURL: p => base + p, onMessage: {addListener: fn => {listener = fn;}, removeListener() {}}}, storage: {local: {get: async () => {reads++; return {[INTERACTIONS_KEY]: state};}, set: async () => {writes++;}}}};
  installInteractions(api, {probe: async () => {probes++; return {status: 'identified', profile: owner};}, now: () => NOW});
  const suite = {id: runtimeId, frameId: 0, url: base + 'suite/index.html?view=interactions#interactions'};
  const send = (message, sender = suite) => new Promise(resolve => listener(message, sender, resolve));
  for (const sender of [{...suite, id: 'b'.repeat(32)}, {...suite, frameId: 2}, {...suite, url: base + 'suite/popup.html'}, {...suite, url: base + 'ui/index.html'}, {id: runtimeId, frameId: 0, url: 'https://x.com/home', tab: {id: 7, url: 'https://x.com/home'}}]) assert.equal((await send({type: INTERACTIONS_RANKING_MESSAGE}, sender)).ok, false);
  assert.equal(reads, 0); assert.equal(probes, 0);
  const result = await send({type: INTERACTIONS_RANKING_MESSAGE, accountId: '1', windowDays: 'all', sort: 'both', page: 0});
  assert.equal(result.ok, true); assert.equal(result.data.rows[0].total, 3);
  assert.equal(Object.hasOwn(result.data, 'events'), false); assert.equal(probes, 0); assert.equal(writes, 0);
  const content = {id: runtimeId, frameId: 0, url: 'https://x.com/home', tab: {id: 7, url: 'https://x.com/home'}};
  const scoped = await send({type: 'X_SUITE_INTERACTIONS_GET', viewer: 'alice', handles: ['bob'], accountId: '3'}, content);
  assert.equal(scoped.view.owner.accountId, '1'); assert.equal(Object.hasOwn(scoped.view, 'accounts'), false);
});
