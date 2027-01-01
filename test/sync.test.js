'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseSync } = require('../app/synctex.js');
const pt = (n) => Math.round(n * 65536 * 72.27 / 72);
const LOG = [
  'SyncTeX Version:1', 'Input:1:C:/w/./job.tex', 'Input:3:C:/w/./source.tex', 'Output:dvi', 'Magnification:1000', 'Unit:1',
  `X Offset:${pt(72)}`, `Y Offset:${pt(72)}`, 'Content:', '!1', '{1', '[3,9:0,0:0,0,0',
  `(3,5:${pt(0)},${pt(20)}:${pt(100)},${pt(10)},${pt(2)}`, `x3,4:${pt(0)},${pt(20)}`, `g3,5:${pt(60)},${pt(20)}`, ')',
  `(3,8:${pt(0)},${pt(50)}:${pt(100)},${pt(10)},${pt(0)}`, `x3,8:${pt(0)},${pt(50)}`, ')',
  `(1,1:${pt(0)},${pt(90)}:${pt(100)},${pt(10)},${pt(0)}`, ')', ']', '}1',
  '{2', `(3,12:0,${pt(20)}:${pt(50)},${pt(10)},0`, `x3,12:0,${pt(20)}`, ')', '}2', 'Postamble:',
].join('\n');

test('原稿の行ボックスだけを、用紙の左上からのptで取り出す', () => {
  const p = parseSync(LOG);
  assert.equal(p.length, 2);
  assert.deepEqual(p[0][0], [72, 82, 100, 12, 5, [4, 72, 5, 132]]);
  assert.equal(p[0].length, 2);
});
test('PDFの位置 → 行', async () => {
  const { lineAt } = await import('../src/sync.mjs');
  const p = parseSync(LOG);
  assert.equal(lineAt(p, 0, 75, 90), 4);
  assert.equal(lineAt(p, 0, 140, 90), 5);
  assert.equal(lineAt(p, 0, 80, 200), 8); // 余白なら近い行
  assert.equal(lineAt(p, 1, 80, 90), 12);
  assert.equal(lineAt([], 0, 1, 1), null);
});
test('行 → PDFの位置。対応のない行は次の行で探す', async () => {
  const { placeOf } = await import('../src/sync.mjs');
  const p = parseSync(LOG);
  assert.equal(placeOf(p, 8).y, 112);
  assert.equal(placeOf(p, 7).y, 112);
  assert.equal(placeOf(p, 12).page, 1);
  assert.equal(placeOf(p, 99).page, 1);
  assert.equal(placeOf([], 1), null);
});
test('押した場所の文字で行を直す', async () => {
  const { textAt, refineLine } = await import('../src/sync.mjs');
  const lines = ['\\begin{document}', '段落の一行目です。', '二行目に続きます。', '', '次の段落。', '\\end{document}'];
  const hit = textAt([['一行目です。二行目に', 100, 50, 100, 10]], 125, 55);
  assert.deepEqual(hit, { str: '一行目です。二行目に', at: 2 });
  assert.equal(refineLine(lines, 4, hit), 2);
  assert.equal(refineLine(lines, 4, textAt([['一行目です。二行目に', 100, 50, 100, 10]], 185, 55)), 3);
  assert.equal(refineLine(lines, 4, null), 3); // 空行なら中身のある行へ
  assert.equal(refineLine(lines, 99, null), 5);
  assert.equal(textAt([['あ', 0, 0, 10, 10]], 50, 50), null);
});
