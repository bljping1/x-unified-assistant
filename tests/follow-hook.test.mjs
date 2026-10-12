import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../extension/vendor/follow-status/page-hook.js', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));
const endpoint = '/i/api/graphql/example/HomeTimeline';
function harness(initial = '/alice') {
  let href = initial, observer, now = 1000; const pendingMutations = [];
  const messages = [], requests = [], listeners = new Map();
  const profile = {getAttribute: () => href, matches: () => true};
  class XHR {
    open() {} send() {} addEventListener(type, fn) { this[type] = fn; }
  }
  const window = {
    XFollowStatusParser: {extractRelationships: payload => payload}, location: {origin: 'https://x.com'},
    fetch: () => new Promise(resolve => requests.push(resolve)), postMessage: value => messages.push(value),
    addEventListener: (type, fn) => listeners.set(type, fn)
  };
  vm.runInContext(source, vm.createContext({window, URL, document: {documentElement: {}, querySelector: () => href === null ? null : profile}, Date: {now: () => now}, XMLHttpRequest: XHR, MutationObserver: class {constructor(fn) { observer = fn; } observe() {} takeRecords() {return pendingMutations.splice(0);} }}));
  const output = () => messages.filter(message => message.type === 'relationships');
  const ready = (origin = 'https://x.com') => listeners.get('message')({source: window, origin, data: {source: 'x-follow-status-extension', type: 'ready'}});
  const user = [{handle: 'bob', following: true, followedBy: false}];
  async function respond(index = requests.length - 1, payload = user) { requests[index]({ok: true, url: '', clone: () => ({json: async () => payload})}); await settle(); }
  function change(value) { const oldValue = href; href = value; observer([{type: 'attributes', target: profile, oldValue}]); }
  return {window, requests, messages, output, ready, respond, change, user, XHR, time: value => {now = value;}, href: value => {href = value;}, observe: records => observer(records), profile,
    enqueueChange(value) { const oldValue = href; href = value; pendingMutations.push({type:'attributes',target:profile,oldValue}); }, deliverObserver() {observer(pendingMutations.splice(0));} };
}
test('same-origin absolute viewer URLs and list responses are passively identified', async () => {
  const h = harness('https://x.com/Alice/'); h.ready();
  h.window.fetch('/i/api/graphql/example/ListLatestTweetsTimeline'); await h.respond();
  assert.equal(h.output().length, 1); assert.equal(h.output()[0].viewer, 'alice');
});
test('responses before content readiness are buffered and delivered once after a valid handshake', async () => {
  const h = harness(); h.window.fetch(endpoint); await h.respond(); assert.equal(h.output().length, 0);
  assert.equal(h.messages[0].type, 'hook-ready'); h.ready('https://other.example'); assert.equal(h.output().length, 0);
  h.ready(); h.ready(); assert.equal(h.output().length, 1);
});
test('buffer is bounded and stale observations are not replayed after a late receiver starts', async () => {
  const h = harness();
  for (let i = 0; i < 10; i++) { h.window.fetch(endpoint); await h.respond(); }
  h.ready(); assert.equal(h.output().length, 8);
  const stale = harness(); stale.window.fetch(endpoint); await stale.respond(); stale.time(31001); stale.ready(); assert.equal(stale.output().length, 0);
});
test('request-time account switch discards both delayed and buffered responses', async () => {
  const h = harness(); h.ready(); h.window.fetch(endpoint); h.change('/carol'); await h.respond(); assert.equal(h.output().length, 0);
  const early = harness(); early.window.fetch(endpoint); await early.respond(); early.change('/carol'); early.ready(); assert.equal(early.output().length, 0);
});
test('A to B to A, including one mutation batch, invalidates old account epoch', async () => {
  const h = harness(); h.ready(); h.window.fetch(endpoint); h.change('/carol'); h.change('/alice'); await h.respond(); assert.equal(h.output().length, 0);
  const fast = harness(); fast.ready(); fast.window.fetch(endpoint);
  fast.observe([{type: 'attributes', target: fast.profile, oldValue: '/alice'}, {type: 'attributes', target: fast.profile, oldValue: '/carol'}]);
  await fast.respond(); assert.equal(fast.output().length, 0);
});
test('an unidentified initial request is never assigned to a viewer that appears later', async () => {
  const h = harness(null); h.ready(); h.window.fetch(endpoint); h.change('/alice'); await h.respond(); assert.equal(h.output().length, 0);
  h.window.fetch(endpoint); await h.respond(); assert.equal(h.output()[0].viewer, 'alice');
});
test('a fresh new-account request survives a later delivery of its already-consumed DOM mutation', async () => {
  const h = harness(); h.ready(); h.window.fetch(endpoint);
  h.enqueueChange('/carol'); h.window.fetch(endpoint); h.deliverObserver();
  await h.respond(0); assert.equal(h.output().length, 0);
  await h.respond(1); assert.equal(h.output().length, 1); assert.equal(h.output()[0].viewer, 'carol');
});
test('foreign response URLs and false-looking non-response names are ignored without adding requests', async () => {
  const h = harness(); h.ready();
  for (const url of ['https://other.example/i/api/graphql/example/HomeTimeline', '/unrelated?x=/HomeTimeline']) { h.window.fetch(url); await h.respond(); }
  assert.equal(h.output().length, 0); assert.equal(h.requests.length, 2);
});
test('XHR uses the same account epoch and ready queue as fetch', () => {
  const h = harness(), xhr = new h.XHR(); xhr.open('GET', endpoint); xhr.send();
  xhr.status = 200; xhr.responseType = 'json'; xhr.response = h.user; xhr.load(); assert.equal(h.output().length, 0);
  h.ready(); assert.equal(h.output().length, 1);
  const old = new h.XHR(); old.open('GET', endpoint); old.send(); h.change('/carol'); old.status = 200; old.responseType = 'json'; old.response = h.user; old.load(); assert.equal(h.output().length, 1);
});
