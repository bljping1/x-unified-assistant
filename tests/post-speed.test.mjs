import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../extension/suite/post-speed-core.js';
const C = globalThis.XSuitePostSpeed, created = '2026-09-28T01:00:00Z', now = Date.parse(created) + 3600000;
test('speed uses lifetime average and correct tier boundaries', () => {
  assert.equal(C.calculate(1200, created, now).text, '飙升 1.2k/h');
  assert.equal(C.calculate(1200, created, now + 3600000).rate, 600);
  for (const [views, tier] of [[0,'normal'],[999,'normal'],[1000,'rising'],[9999,'rising'],[10000,'hot']]) assert.equal(C.calculate(views,created,now).tier,tier);
});
test('missing, malformed, future and tiny windows do not create a false zero or a huge rate', () => {
  for (const views of [null, undefined, '', 'views', '-1', -1, Infinity, NaN, '1foo', '1/2', '12345678900000']) assert.equal(C.calculate(views, created, now),null);
  for (const date of ['', null, 'bad', '2026-09-28T03:00:00Z']) assert.equal(C.calculate(100, date, now),null);
  assert.equal(C.calculate(99999, created, Date.parse(created)+59999).pending,true);
  assert.equal(C.calculate(100, created, Date.parse(created)+60000).rate,6000);
});
test('view counts support exact aria labels, compact English and Chinese units', () => {
  for (const [input, count] of [['1,234 Views. View post analytics',1234],['1.2K',1200],['1.2万',12000],['2亿 次浏览',2e8],['0',0],['1\u202f234 views',1234]]) assert.equal(C.count(input),count,input);
  assert.equal(C.format(1234567),'1.2M'); assert.equal(C.format(0.1),'<1');
});
