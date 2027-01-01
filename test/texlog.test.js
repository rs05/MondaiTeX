'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseLog } = require('../app/texlog.js');

test('先生のファイルの行番号と命令名を拾う', () => {
  const e = parseLog('./source.tex:12: Undefined control sequence.\nl.12 あ\\fraq\n          {1}{2}\n');
  assert.equal(e.length, 1);
  assert.equal(e[0].line, 12);
  assert.match(e[0].message, /\\fraq/);
});
test('環境名のまちがい', () => {
  const e = parseLog('./source.tex:5: LaTeX Error: Environment kaito undefined.\n');
  assert.match(e[0].message, /環境 kaito /);
});
test('対応する \\end がない', () => {
  const e = parseLog('./source.tex:9: LaTeX Error: \\begin{shoumon} on input line 4 ended by \\end{document}.\n');
  assert.match(e[0].message, /shoumon.*4行目/);
});
test('ほかのファイルで出たエラーには行番号を付けない', () => {
  const e = parseLog('c:/x/mondaitex.sty:3: Undefined control sequence.\n');
  assert.equal(e.length, 1);
  assert.equal(e[0].line, null);
});
test('エラーなし', () => assert.deepEqual(parseLog('This is e-upTeX\nOutput written on job.dvi (1 page).\n'), []));
test('画像が見つからないときは1件にまとめる', () => {
  const e = parseLog('./source.tex:5: Cannot run pipe command. Try --shell-escape\n./source.tex:5: LaTeX Error: Cannot determine size of graphic in zu.png.xbb (no BoundingBox).\n');
  assert.equal(e.length, 1);
  assert.match(e[0].message, /画像 zu\.png の/);
});
