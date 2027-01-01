'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanLayout, readLayout, writeLayout } = require('../app/layouts.js');

test('横長の用紙は上下、縦長は左右', async () => {
  const { autoMode } = await import('../src/layout.mjs');
  assert.equal(autoMode(1032, 729), 'stack');
  assert.equal(autoMode(595, 842), 'side');
  assert.equal(autoMode(600, 600), 'side');
});
test('境目は、どちらも狭くなりすぎない範囲で動く', async () => {
  const { splitAt } = await import('../src/layout.mjs');
  assert.equal(splitAt(300, 1000, 200), 0.3);
  assert.equal(splitAt(-50, 1000, 200), 0.2);
  assert.equal(splitAt(990, 1000, 200), 0.8);
  assert.equal(splitAt(100, 300, 200), 0.5);
});
test('正しい並べ方だけを受け取る', () => {
  assert.deepEqual(cleanLayout({ mode: 'stack', side: 0.33333, stack: 2, x: 1 }), { mode: 'stack', side: 0.333 });
  for (const v of [null, undefined, 'side', { mode: '../x' }, { side: '0.5' }, { stack: NaN }]) assert.deepEqual(cleanLayout(v), {});
});
test('教材ごとに覚え、なくなった教材の分は消す。壊れたファイルでも止まらない', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mondaitex-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'config', 'layouts.json');
  assert.deepEqual(await readLayout(file, '考査'), {});
  await Promise.all([writeLayout(file, '考査', { mode: 'stack', stack: 0.3 }, ['考査', '宿題']), writeLayout(file, '宿題', { mode: 'pdf' }, ['考査', '宿題'])]);
  assert.deepEqual(await readLayout(file, '考査'), { mode: 'stack', stack: 0.3 });
  assert.deepEqual(await readLayout(file, '宿題'), { mode: 'pdf' });
  await writeLayout(file, '__proto__', { mode: 'side' }, ['考査']);
  assert.deepEqual(await readLayout(file, '宿題'), {});
  assert.deepEqual(await readLayout(file, 'toString'), {});
  fs.writeFileSync(file, '{こわれた');
  assert.deepEqual(await readLayout(file, '考査'), {});
  await writeLayout(file, '考査', { mode: 'side' }, ['考査']);
  assert.deepEqual(await readLayout(file, '考査'), { mode: 'side' });
});

test('配点の満点も教材ごとに覚える。正しくない値は捨てる', () => {
  assert.deepEqual(cleanLayout({ mode: 'side', total: 100 }), { mode: 'side', total: 100 });
  for (const total of [0, -1, 1.5, 1000, '100']) assert.deepEqual(cleanLayout({ total }), {});
});
