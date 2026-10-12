import test from 'node:test';
import assert from 'node:assert/strict';
import {xLength, studioInput, cleanPost, withLink, STUDIO_STYLES} from '../extension/suite/studio.js';
import {directRun, AI_TASKS} from '../extension/suite/ai.js';

test('X length counts CJK as 2 and links as 23', () => {
  assert.equal(xLength('abc'), 3); assert.equal(xLength('你好'), 4); assert.equal(xLength('看 https://example.com/a'), 2 + 1 + 23);
});
test('studio input carries style rule, length, topic source and notes', () => {
  const input = studioInput({style: 'joke', length: 'short', topic: {source: '微博热搜', rank: 3, title: '某热点', extra: ''}, notes: '我的观点'});
  assert.match(input, /【写法】段子手/); assert.match(input, /不超过 140/); assert.match(input, /微博热搜 第 3 名/); assert.match(input, /【补充要点】\n我的观点/);
  assert.match(studioInput({style: 'nope', length: 'long', topic: null, notes: ''}), /【写法】我的风格[\s\S]*长帖/);
  assert.ok(STUDIO_STYLES.every(s => s.rule && s.label)); assert.ok(!STUDIO_STYLES.some(s => /资金|web3/i.test(s.label)));
});
test('cleanPost strips labels and wrapping quotes', () => {
  assert.equal(cleanPost('正文：“这是帖子”'), '这是帖子'); assert.equal(cleanPost('a\n\n\n\nb'), 'a\n\nb');
});
test('x_post is an AI task and its prompt carries the user style', async () => {
  assert.ok(AI_TASKS.includes('x_post'));
  const bodies = [];
  const r = await directRun({provider: 'deepseek', model: 'deepseek-chat', apiKey: 'sk-test-0123456789'}, 'x_post', '【写法】段子手', async (u, init) => { bodies.push(JSON.parse(init.body)); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '帖子'}}]})}; });
  assert.equal(r.result, '帖子'); assert.match(bodies[0].messages[0].content, /只输出帖子正文/); assert.match(bodies[0].messages[0].content, /例1：/); assert.equal(bodies[0].max_tokens, 1600);
});

test('withLink appends the source once and can remove it', () => {
  const url = 'https://x.com/a/status/1';
  assert.equal(withLink('帖子', url), '帖子\n\n' + url);
  assert.equal(withLink(withLink('帖子', url), url), '帖子\n\n' + url);
  assert.equal(withLink('帖子\n\n' + url, url, false), '帖子');
  assert.equal(withLink('帖子', 'javascript:alert(1)'), '帖子');
  assert.equal(withLink('帖子', ''), '帖子');
});
