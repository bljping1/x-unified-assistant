import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeErrorCode} from '../extension/suite/ai.js';

test('Chrome 连接本机连接器失败时，按原因归成几类代码（不把原文传给页面）', () => {
  assert.equal(nativeErrorCode('Specified native messaging host not found.'), 'NATIVE_NOT_FOUND');
  assert.equal(nativeErrorCode('Access to the specified native messaging host is forbidden.'), 'NATIVE_FORBIDDEN');
  assert.equal(nativeErrorCode('Native host has exited.'), 'NATIVE_EXITED');
  assert.equal(nativeErrorCode('Error when communicating with the native messaging host.'), 'NATIVE_UNAVAILABLE');
  assert.equal(nativeErrorCode(undefined), 'NATIVE_UNAVAILABLE');
});
