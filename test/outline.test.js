'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../app/outline.mjs');

const tpl = (id) => fs.readFileSync(path.join(__dirname, '..', 'app', 'templates', `${id}.tex`), 'utf8');
const doc = (body, pre = '') => `\\documentclass{jsarticle}\n\\usepackage{mondaitex}\n${pre}\\begin{document}\n${body}\n\\end{document}\n`;
const shape = (src) => O.outline(src).daimon.map((d) => [d.number, d.total, ...d.items.map((i) => `${i.label}${i.own || '-'}`)]);

test('大問・小問・配点を読み取る', () => {
  assert.deepEqual(shape(tpl('teikikousa')), [[1, 10, '(1)5', '(2)5'], [2, 20, '(1)10', '(2)10'], [3, 10]]);
  assert.equal(O.outline(tpl('teikikousa')).total, 40);
  assert.deepEqual(shape(tpl('shukudai')), [[1, 0], [2, 0]]);
  const src = doc('% \\daimon なし \\haiten{9}\n\\daimon[確率] あ \\haiten{3}\n\\begin{shoumon}\n\\item い\n\\begin{enumerate}\\item 数えない\\end{enumerate}\n\\begin{shoumon}\\item う\\haiten{1}\\item え\\haiten{2}\\end{shoumon}\n\\item お 50\\%\\haiten{4}\n\\end{shoumon}\n\\begin{shoumon}[resume]\\item か\\end{shoumon}\n\\begin{shoumon}[label=\\Alph*.,start=3]\\item[※] き\\item く\\end{shoumon}');
  assert.deepEqual(shape(src), [[1, 10, '(1)-', '(i)1', '(ii)2', '(2)4', '(3)-', '※-', 'C.-']]);
  const [d] = O.outline(src).daimon;
  assert.equal(d.items[0].total, 3);
  assert.equal(d.option, '確率');
  assert.equal(O.outline('\\daimon あ\\haiten{2}').total, 2); // \input される側
});

test('番号の始まりを変えられる', () => {
  let src = doc('\\daimon あ\n\n\\daimon い');
  const first = (n) => { src = O.apply(src, O.setFirst(src, O.outline(src), n)); return O.outline(src).daimon.map((d) => d.number); };
  const before = src;
  assert.deepEqual(first(4), [4, 5]);
  assert.match(src, /\n\\setcounter\{daimon\}\{3\}\n\\daimon あ/);
  assert.deepEqual(first(2), [2, 3]);
  assert.equal(src.match(/setcounter/g).length, 1);
  assert.deepEqual(first(1), [1, 2]);
  assert.equal(src, before);
  assert.deepEqual(O.setFirst(src, O.outline(src), 1), []);
});

test('配点を書きかえる・足す・消す', () => {
  const src = doc('\\daimon あを求めよ。% メモ\n\\kaitouran{3cm}\n\n\\daimon 次の式\n\\begin{shoumon}\n  \\item $\\begin{cases}x=1\\\\y=2\\end{cases}$ % めも\n  \\begin{kaitou}a\\end{kaitou}\n  \\item い \\haiten{5}\n  \\item \\[ x^2 \\]\n\n  つづき\n\\end{shoumon}');
  const set = (i, v) => { const o = O.outline(src); return O.apply(src, O.setPoints(src, O.leaves(o)[i], v)); };
  assert.match(set(0, 8), /\\daimon あを求めよ。\\haiten\{8\}% メモ\n\\kaitouran/);
  assert.match(set(1, 7), /\\end\{cases\}\$ \\haiten\{7\} % めも\n/);
  assert.match(set(2, 12), /\\item い \\haiten\{12\}\n/);
  assert.match(set(2, 0), /\\item い\n/);
  assert.match(set(3, 4), /\\item \\\[ x\^2 \\\] \\haiten\{4\}\n\n  つづき/);
  const twice = doc('\\daimon あ\\haiten{1}い\\haiten{2}');
  assert.equal(O.setPoints(twice, O.outline(twice).daimon[0], 3), null);
  for (const i of [0, 1, 2, 3]) assert.equal(O.leaves(O.outline(set(i, 9)))[i].own, 9);
});

test('大問を入れかえても、改ページや段組みはその場に残る', () => {
  const src = doc('\\begin{multicols}{2}\n% 1つめ\n\\daimon あ\\haiten{1} % 注\n\\begin{kaitou}a\\end{kaitou}\n\n\\newpage\n\\daimon い\\haiten{2}\n\n\\daimon う\n\\end{multicols}');
  const swap = (s, i) => O.apply(s, O.swapDaimon(s, O.outline(s), i));
  const a = swap(src, 0);
  assert.match(a, /\{2\}\n\\daimon い\\haiten\{2\}\n\n\\newpage\n% 1つめ\n\\daimon あ\\haiten\{1\} % 注\n\\begin\{kaitou\}a\\end\{kaitou\}\n\n\\daimon う\n\\end\{multicols\}/);
  assert.equal(swap(a, 0), src);
  assert.equal(swap(swap(src, 1), 1), src);
  assert.match(swap(src, 1), /\\daimon う\n\n\\daimon い\\haiten\{2\}\n\\end\{multicols\}/);
  assert.equal(O.swapDaimon(src, O.outline(src), 2), null);
  const bad = doc('\\daimon {\\bf あ\n\n\\daimon い}');
  assert.equal(O.swapDaimon(bad, O.outline(bad), 0), null);
  for (const id of ['teikikousa', 'tangentest', 'shukudai', 'bansho']) {
    const s = tpl(id);
    const t = swap(s, 0);
    assert.notEqual(t, s);
    assert.equal(swap(t, 0), s, id);
    assert.equal(O.outline(t).total, O.outline(s).total);
  }
});

test('手で書いた番号を振り直す', () => {
  const nums = (body) => O.handNumbers(doc(body));
  const redo = (body, first) => { const s = doc(body); return O.apply(s, O.renumber(O.handNumbers(s), first)).split('\n').slice(3, -2).join('\n'); };
  assert.equal(redo('第3問 あ\n問1 い\n問2 う\n\n第１問 え\n第3問 お'), '第1問 あ\n問1 い\n問2 う\n\n第２問 え\n第3問 お');
  assert.equal(redo('\\noindent\\fbox{\\textbf{2}} あ\n% \\fbox{9}\n\\fbox{2} い'), '\\noindent\\fbox{\\textbf{1}} あ\n% \\fbox{9}\n\\fbox{2} い');
  assert.equal(redo('\\section*{大問三}\nあ\n\\section*{大問四}'), '\\section*{大問一}\nあ\n\\section*{大問二}');
  assert.equal(redo('［９］ あ\n［９］ い\n\n［９］', 9), '［９］ あ\n［１０］ い\n\n［１１］');
  assert.equal(redo('{\\bf 問題Ⅱ} あ\n{\\bf 問題Ⅱ}'), '{\\bf 問題Ⅰ} あ\n{\\bf 問題Ⅱ}');
  assert.equal(nums('\\fbox{10cm} あ\n本文の 第1問 と 第2問\n[3mm]').length, 0);
  assert.deepEqual(O.renumber(nums('第1問\n第2問')), []);
});

test('手で書いた番号を \\daimon に置きかえる', () => {
  const conv = (body) => { const s = doc(body); const c = O.toDaimon(s, O.handNumbers(s)); return c && O.apply(s, c).split('\n').slice(3, -2).join('\n'); };
  assert.equal(conv('\\noindent\\fbox{1}\\quad あ\n\n\\fbox{\\bf 2} い'), '\\daimon あ\n\n\\daimon い');
  assert.equal(conv('\\textbf{第1問} あ\n\\textbf{第2問} い'), '\\daimon あ\n\\daimon い');
  assert.equal(conv('{\\large 第1問} あ\n{\\large 第2問} い'), null);
});

test('手で書いた配点を数える', () => {
  assert.deepEqual(O.handPoints(doc('あ（5点）い(10点)う〔２０点〕え（各3点）% （9点）')), { total: 35, count: 3, each: 1 });
});

test('一覧に出す文', () => {
  const s = tpl('shoutest');
  assert.equal(O.snippetOf(s, O.outline(s).daimon[0].items[0]), '$x^2+5x+6=$ ＿＿');
});
