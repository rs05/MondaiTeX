'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../app/outline.mjs');
const { frameOf, makeSheet, setFrame } = require('../app/sheet.mjs');
const { startServer } = require('./helper.js');

const tpl = (id) => fs.readFileSync(path.join(__dirname, '..', 'app', 'templates', `${id}.tex`), 'utf8');
const doc = (body) => `\\documentclass{jsarticle}\n\\usepackage{mondaitex}\n\\begin{document}\n${body}\n\\end{document}\n`;

test('考査から、問題数と配点の合った解答用紙を作る', () => {
  const src = tpl('teikikousa');
  const { text, lines, warnings } = makeSheet(src, 'x');
  assert.match(text, /\\midashi\{1学期 中間考査 数学I 解答用紙\}/);
  assert.equal(text.split('\\begin{document}')[0], src.split('\\begin{document}')[0]);
  assert.equal(O.outline(text).total, O.outline(src).total);
  assert.deepEqual(O.outline(text).daimon.map((d) => d.total), [10, 20, 10]);
  assert.deepEqual([...text.matchAll(/\\kaitouwaku(.*)\{%/g)].map((m) => m[1]), ['[.49\\linewidth]{(1)}{15mm}', '[.49\\linewidth]{(2)}{15mm}', '{(1)}{3cm}', '{(2)}{6cm}', '{}{3cm}']);
  assert.match(text, /\}\\hfill\n\\kaitouwaku/);
  assert.deepEqual(warnings, []);
  // 作った原稿の行が、もとの原稿の行に対応する
  const [made, from] = [text.split('\n'), src.split('\n')];
  for (const line of ['    $x^2-2x-15$', '        \\addplot[domain=-0.4:4.4, samples=60, thick] {x^2-4*x+3};', '\\pagestyle{empty}']) {
    assert.equal(from[lines[made.indexOf(line)] - 1], line);
  }
  assert.equal(made.length, lines.length);
});

test('解答欄の大きさを決める・書きかえる', () => {
  const src = doc('\\setcounter{daimon}{2}\n\\daimon[穴うめ] $a=$\\kotae{1} $b=$\\kotae[4zw]{\\textbf{2}}\n\\daimon い\n\\begin{shoumon}\n\\item う\n\\begin{shoumon}\n\\item え\\haiten{3}\\kaitouyoushi[.323]{2cm}\n\\item お\n\\begin{kaitou}\n\n長い\n\n答え\\end{kaitou}\n\\end{shoumon}\n\\end{shoumon}');
  const leaf = (s, i) => O.leaves(O.outline(s))[i];
  const size = (s, i) => { const { w, h } = frameOf(s, leaf(s, i)); return [w, h]; };
  assert.deepEqual([0, 1, 2].map((i) => size(src, i)), [[0.49, '12mm'], [0.323, '2cm'], [1, '40mm']]);
  const { text, warnings } = makeSheet(src, 'x');
  assert.match(text, /\\setcounter\{daimon\}\{2\}\n\\daimon\[穴うめ\]\\par/);
  assert.match(text, /\{%\n1\n\\quad\n\\textbf\{2\}\n\}/);
  assert.match(text, /\{\(1\) \(i\)\}\{2cm\}\{%\n\}/);
  assert.match(text, /\{\(1\) \(ii\)\}\{40mm\}\{%\n長い\n\n答え\n\}/);
  assert.deepEqual(warnings.map((w) => w.message), ['大問4 (1) (i) の答えが原稿にありません']);
  const a = O.apply(src, setFrame(src, leaf(src, 1), { w: 1, h: '30mm' }));
  assert.match(a, /え\\haiten\{3\}\\kaitouyoushi\{30mm\}\n/);
  assert.match(O.apply(a, setFrame(a, leaf(a, 1), { w: 1, h: '' })), /え\\haiten\{3\}\n/);
  const b = O.apply(src, setFrame(src, leaf(src, 2), { w: 0.49, h: '20mm' }));
  assert.match(b, /\\item お\\kaitouyoushi\[\.49\]\{20mm\}\n\\begin\{kaitou\}/);
  assert.deepEqual(size(b, 2), [0.49, '20mm']);
});

test('解答用紙を作れない原稿には、直し方を出す', () => {
  assert.match(makeSheet('あ', 'x').errors[0].message, /作れません/);
  assert.match(makeSheet('\\documentclass{jsarticle}\n\\begin{document}\n\\end{document}', 'x').errors[0].fix, /mondaitex/);
  assert.match(makeSheet(doc('\\fbox{1} あ'), 'x').errors[0].fix, /大問と配点/);
  assert.match(makeSheet(doc('\\daimon あ'), '中間_1年 50%').text, /\\midashi\{中間\\_1年 50\\% 解答用紙\}\n\\kimeiran\n/);
});

test('解答用紙を、別の教材として書き出す', async (t) => {
  const s = await startServer(t);
  s.put('考査.tex', tpl('teikikousa'));
  s.put('古い.tex', doc('\\fbox{1} あ'));
  assert.equal((await s.call('POST', 'documents', { name: '考査 解答用紙', from: '考査', sheet: true })).status, 200);
  assert.match(s.read('考査 解答用紙.tex'), /数学I 解答用紙/);
  assert.equal(s.read('考査.tex'), tpl('teikikousa'));
  const bad = await s.call('POST', 'documents', { name: 'x', from: '古い', sheet: true });
  assert.equal(bad.status, 422);
  assert.ok(!s.has('x.tex'));
});
