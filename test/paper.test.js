'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { fitTo, paperOf, scaleTex } = require('../app/paper.mjs');
const { cleanSettings } = require('../app/settings.js');
const { startServer } = require('./helper.js');

const mm = (n) => n / 25.4 * 72;

test('用紙の大きさがわかる', () => {
  assert.equal(paperOf(mm(364), mm(257)), 'B4');
  assert.equal(paperOf(mm(210), mm(297)), 'A4');
  assert.equal(paperOf(595.28, 841.89), 'A4');
  assert.equal(paperOf(612, 792), null);
});

test('向きを変えずに、比を保って拡大・縮小する', () => {
  const pct = (w, h, p) => Math.round(fitTo(mm(w), mm(h), p).scale * 100);
  assert.equal(pct(364, 257, 'A3'), 115);
  assert.equal(pct(364, 257, 'A4'), 82);
  assert.equal(pct(182, 257, 'A4'), 115);
  const f = fitTo(mm(364), mm(257), 'A3');
  assert.ok(f.W > f.H);
  assert.equal(fitTo(mm(364), mm(257), 'B4'), null);
  assert.equal(fitTo(mm(364), mm(257), 'same'), null);
  assert.equal(fitTo(mm(364), mm(257), 'constructor'), null);
  const t = scaleTex({ file: 'in.pdf', pages: 3, w: mm(364), h: mm(257), fit: f });
  assert.equal(t.match(/\\shipout/g).length, 3);
  assert.match(t, /papersize=1190\.551bp,841\.890bp/);
  assert.match(t, /page 3 \(in\.pdf\)/);
});

test('印刷の選び方を覚える。知らない種類は捨てる', () => {
  assert.deepEqual(cleanSettings({}).print, ['mondai', 'kaitou']);
  assert.deepEqual(cleanSettings({ print: ['youshi'], paper: 'A3' }).print, ['youshi']);
  assert.deepEqual(cleanSettings({ print: ['x'], paper: '../A3' }), cleanSettings({}));
});

test('知らない種類や用紙の依頼は断る', async (t) => {
  const s = await startServer(t);
  s.put('a.tex', 'x');
  for (const body of [{ kinds: [] }, { kinds: ['../x'] }, { kinds: 'mondai' }, { kinds: ['mondai'], paper: 'Z9' }]) {
    assert.equal((await s.call('POST', 'print', { name: 'a', ...body })).status, 400);
  }
  assert.equal((await s.call('POST', 'print', { name: '../a' })).status, 400);
  assert.equal((await s.call('POST', 'print', { name: 'ない' })).status, 404);
});
