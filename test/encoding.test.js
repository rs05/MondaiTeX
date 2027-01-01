'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { decodeText } = require('../app/encoding.js');
const hex = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');

test('UTF-8（BOMつきも）', () => {
  assert.deepEqual(decodeText(Buffer.from('二次関数')), { text: '二次関数', encoding: 'utf-8' });
  assert.equal(decodeText(Buffer.from('\ufeff表')).text, '表');
});
test('Shift_JIS。2バイト目が \\ になる字と①も', () => {
  // 表示の①
  assert.deepEqual(decodeText(hex('95 5c 8e a6 82 cc 87 40')), { text: '表示の①', encoding: 'shift_jis' });
});
test('EUC-JP を Shift_JIS の半角カナと取り違えない', () => {
  // 次の問い
  assert.deepEqual(decodeText(hex('bc a1 a4 ce cc e4 a4 a4')), { text: '次の問い', encoding: 'euc-jp' });
});
test('JIS', () => {
  // 表
  assert.deepEqual(decodeText(hex('1b 24 42 49 3d 1b 28 42')), { text: '表', encoding: 'iso-2022-jp' });
});
test('判別できないものは null', () => {
  assert.equal(decodeText(hex('ff fe 88 68')), null); // UTF-16
  assert.equal(decodeText(Buffer.from([0x41, 0, 0x42])), null);
  assert.equal(decodeText(hex('80 ff fd')), null);
});
