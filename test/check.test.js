'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { inspect, partnersOf } = require('../app/check.mjs');
const { makeSheet } = require('../app/sheet.mjs');
const { outline, handPoints } = require('../app/outline.mjs');
const { startServer } = require('./helper.js');

const dir = path.join(__dirname, '..', 'app', 'templates');
const tpl = (id) => fs.readFileSync(path.join(dir, `${id}.tex`), 'utf8');
const doc = (body, pre = '') => `\\documentclass{jsarticle}\n\\usepackage{mondaitex}${pre}\n\\begin{document}\n${body}\n\\end{document}\n`;
const see = (source, { inputs = [], others = [], ...rest } = {}) => inspect({
  name: '考査', goal: 0, ...rest, files: [{ name: null, text: source, at: null }, ...inputs],
  others: others.map(([name, text]) => ({ name, files: [{ name: null, text, at: null }] })),
});
// 行（\begin{document} の次を1行目とする）と文
const notes = (source, opts) => see(source, opts).notes.map((n) => [n.line && n.line - 3, n.message]);
const kaitou = (s) => `\\begin{kaitou}${s}\\end{kaitou}`;
const q = (n, points) => `\\daimon 問${n}\\haiten{${points}}\n${kaitou('答')}\n`;

test('テンプレートには、100点でないものを知らせるほかに、注意が出ない', () => {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.tex'))) {
    const r = see(tpl(f.slice(0, -4)));
    const sum = outline(tpl(f.slice(0, -4))).total;
    assert.deepEqual(r.notes.map((n) => [n.message, n.goal]), sum && sum !== 100 ? [[`配点の合計は ${sum}点です（100点ではありません）`, sum]] : [], f);
    if (f.startsWith('kousa-')) assert.equal(r.total, 100, f);
  }
});

test('配点の合計を、満点と比べる', () => {
  const src = doc(q(1, 60) + q(2, 35));
  assert.deepEqual(notes(src), [[1, '配点の合計は 95点です（100点ではありません）']]);
  assert.deepEqual(notes(src, { goal: 95 }), []);
  assert.deepEqual(notes(src, { goal: 100 }), [[1, '配点の合計は 95点で、満点の 100点に 5点 足りません']]);
  assert.deepEqual(notes(src, { goal: 50 }), [[1, '配点の合計は 95点で、満点の 50点より 45点 多くなっています']]);
  assert.deepEqual(notes(doc(q(1, 60) + q(2, 40))), []);
  assert.deepEqual(notes(doc('\\daimon あ')), [], '配点のない教材では、何も言わない');
  // 手で書いた配点
  assert.deepEqual(notes(doc('\\fbox{1} あ（60点）\n\n\\fbox{2} い（30点）')), [[null, '配点の合計は 90点です（100点ではありません）']]);
  assert.match(notes(doc('\\fbox{1} あ（各5点）\n\n\\fbox{2} い（30点）'))[0][1], /^「各○点」と書いた配点/);
  assert.match(notes(doc(`\\daimon あ\\haiten{\\x}\n${kaitou('答')}`))[0][1], /^数字でない配点/);
});

test('解答の中の配点（部分点）', () => {
  const src = doc(`\\daimon あ\\haiten{100}\n${kaitou('式（3点）')}`);
  assert.equal(handPoints(src).total, 0);
  assert.deepEqual(notes(src), []);
  assert.deepEqual(notes(doc(`\\daimon あ\\haiten{97}\n${kaitou('式\\haiten{3}')}`)), [[2, '解答の中の配点が1か所あり、問題版には出ないのに、合計に入っています']]);
});

test('問題版と解答版で、大問の数や番号がずれていたら知らせる', () => {
  const gap = (body) => notes(doc(body)).filter(([, m]) => /問題版と解答版|順に/.test(m));
  const d = (n) => `\\daimon 問${n}\n${kaitou('答')}\n`;
  assert.deepEqual(gap(`${d(1)}\\ifkaitouban\n${d(2)}\\fi\n${d(3)}`), [[4, '問題版と解答版で、大問の数が違います（問題版 2つ、解答版 3つ）']]);
  assert.deepEqual(gap(`${d(1)}\\begin{kaitou}\n\\daimon 別\n\\end{kaitou}\n${d(2)}`), [[4, '問題版と解答版で、大問の数が違います（問題版 2つ、解答版 3つ）']]);
  assert.deepEqual(gap(`${d(1)}\\ifkaitouban\\setcounter{daimon}{4}\\fi\n${d(2)}`), [[4, '問題版と解答版で、大問の番号が違います（問題版 1, 2／解答版 1, 5）']]);
  assert.deepEqual(gap('\\daimon あ\n\\begin{shoumon}\n\\item い\n\\ifkaitouban\\else\\item う\\fi\n\\item え\n\\end{shoumon}'), [[1, '大問1 の小問が、問題版と解答版で違います（問題版 (1) (2) (3)／解答版 (1) (2)）']]);
  // ずれていないもの
  for (const ok of [
    `\\ifkaitouban\n${d(1)}\\else\n${d(1)}\\fi\n${d(2)}`,
    `${d(1)}\\ifkaitouban \\ifnum1=1 赤\\else 青\\fi \\else 黒\\fi $a \\iff b$ \\\\if\n${d(2)}`,
    `${d(1)}% \\ifkaitouban\n${d(2)}`,
    `${d(1)}\\begin{kaitou}\\begin{shoumon}\\item あ\\item い\\end{shoumon}\\end{kaitou}\n${d(2)}`,
  ]) assert.deepEqual(gap(ok), [], ok);
  assert.deepEqual(notes(doc('\\daimon あ\\haiten{90}\\ifkaitouban\\haiten{10}\\fi')).map(([, m]) => m).slice(1), ['問題版と解答版で、配点の合計が違います（問題版 90点、解答版 100点）', '自動で作る解答用紙が、この考査と合いません（大問1 の配点が違います（考査 90点、解答用紙 100点））']);
});

test('大問の番号が飛んでいたら知らせる。1から始め直すのはよい', () => {
  const order = (body) => notes(doc(body)).filter(([, m]) => /順に/.test(m));
  assert.deepEqual(order('\\daimon あ\n\\setcounter{daimon}{2}\n\\daimon い'), [[3, '大問の番号が順になっていません（1, 3）']]);
  assert.deepEqual(order('\\setcounter{daimon}{3}\n\\daimon あ\n\\daimon い\n\\setcounter{daimon}{0}\n\\daimon う'), []);
  assert.deepEqual(order('第1問 あ\n\n第2問 い\n\n第2問 う'), [[5, '手で書いた番号が順になっていません（第1問、第2問、第2問）']]);
  assert.deepEqual(order('問1 あ\n\n問2 い\n\n問1 う\n\n問2 え'), []);
});

test('配点や答えのない問題を知らせる', () => {
  const two = (a, b) => `\\daimon あ\n\\begin{shoumon}\n\\item い${a}\n\\item う${b}\n\\end{shoumon}\n`;
  const on = `\\haiten{50}${kaitou('答')}`;
  assert.deepEqual(notes(doc(two(on, on))), []);
  assert.deepEqual(notes(doc(two(`\\haiten{100}${kaitou('答')}`, kaitou('答')))), [[4, '配点のない問題があります（大問1 (2)）']]);
  assert.deepEqual(notes(doc(`\\daimon あ\\haiten{100}\n\\begin{shoumon}\n\\item い\n\\item う\n\\end{shoumon}\n${kaitou('まとめて答え')}`)), [], '大問にまとめた配点と答え');
  assert.deepEqual(notes(doc(two(on, on) + two(on, '\\haiten{50}')), { goal: 200 }), [[9, '答えのない問題があります（大問2 (2)）']]);
  assert.deepEqual(notes(doc('\\daimon あ\n\\daimon い\n\\daimon う\n\\begin{kaitou}\n1. x\n\\end{kaitou}')), [], '答えを最後にまとめた教材');
  assert.deepEqual(notes(doc(`\\daimon あ\n${kaitou('答\n\\daimon 参考\n')}\n\\daimon い\n${kaitou('答')}`)).filter(([, m]) => /^答えのない/.test(m)), [], '解答の中だけの大問');
  assert.deepEqual(notes(doc(`\\daimon あ\\kotae{1}\n\\daimon い\\ifkaitouban 答\\fi\n\\daimon う\\kaitouwaku{}{1cm}{答}`)), []);
});

test('版の切り替えを原稿に書いてあると、答えが出てしまうことを知らせる', () => {
  assert.deepEqual(notes(doc('\\kaitoubantrue\n\\daimon あ')), [[1, '問題版にも、答えが印刷されます']]);
  assert.match(notes(doc('あ', '\\newcommand{\\MondaiVariant}{kaitou}'))[0][1], /問題版にも/);
  assert.match(notes(doc('\\kaitoubanfalse'))[0][1], /解答版に/);
  assert.deepEqual(notes(doc('% \\kaitoubantrue')), []);
});

test('解答用紙の解答欄が、考査と合うか', () => {
  const exam = tpl('teikikousa');
  const pair = (sheet, src = exam) => see(src, { goal: 40, others: [['考査 解答用紙', sheet]] }).notes.map((n) => n.message);
  assert.deepEqual(pair(tpl('kaitouyoushi')), [], '組で使う見本');
  assert.deepEqual(pair(makeSheet(exam, 'x').text), [], '作ったままの解答用紙');
  for (const f of fs.readdirSync(dir).filter((x) => x.startsWith('kousa-'))) assert.deepEqual(see(tpl(f.slice(0, -4)), { others: [['x', makeSheet(tpl(f.slice(0, -4)), 'x').text]] }).notes, [], f);

  const frame = (l) => `\\kaitouwaku{${l}}{1cm}{答}`;
  const src = doc(`\\daimon あ\n\\begin{shoumon}\n\\item い\n\\item う\n\\end{shoumon}\n\\daimon え`);
  const diff = (sheet, from = src) => pair(doc(sheet), from).map((m) => m.replace(/^「考査 解答用紙」の解答欄が、この考査と合いません（(.*)）$/, '$1'));
  assert.deepEqual(diff(`\\daimon ${frame('(1)')}${frame('(2)')}\n\\daimon ${frame('')}`), []);
  assert.deepEqual(diff(`\\daimon ${frame('（１）ア')}${frame('(1)イ')}${frame('\\textbf{(2)}')}\n\\daimon ${frame('式')}${frame('答')}`), [], '分けた欄');
  assert.deepEqual(diff(`\\daimon ${frame('(1)')}\n\\daimon ${frame('')}`), ['大問1 の (2) の解答欄がありません']);
  assert.deepEqual(diff(`\\daimon ${frame('(1)')}${frame('(2)')}${frame('(3)')}`), ['大問2 の解答欄がありません。大問1 の (3) は考査にありません']);
  assert.deepEqual(diff(`\\daimon ${frame('')}${frame('')}${frame('')}\n\\daimon ${frame('')}\n\\daimon ${frame('')}`), ['大問3 は考査にありません。大問1 は、問題が2つ、解答欄が3つです']);
  assert.deepEqual(diff('手で書いた解答用紙'), [], '番号を読み取れないものは比べない');
  const deep = doc('\\daimon あ\n\\begin{shoumon}\n\\item い\n\\begin{shoumon}\n\\item う\n\\item え\n\\end{shoumon}\n\\end{shoumon}');
  assert.deepEqual(diff(`\\daimon ${frame('(1) (i)')}${frame('(1)(ii)')}`, deep), []);
  assert.deepEqual(diff(`\\daimon (1)\\par ${frame('(i)')}${frame('(ii)')}`, deep), []);
  assert.deepEqual(diff(`\\daimon ${frame('(1) (i)')}`, deep), ['大問1 の (1)(ii) の解答欄がありません']);
  assert.match(pair(tpl('kaitouyoushi').replace('\\haiten{20}', '\\haiten{15}'))[0], /大問2 の配点が違います（考査 20点、解答用紙 15点）/);
});

test('\\input で読み込んだ大問も見る。自動の解答用紙に入らないことを知らせる', () => {
  const src = doc(`${q(1, 50)}\\input{parts/go}\n${q(3, 20)}`);
  const inputs = [{ name: 'parts/go.tex', text: '% 別のファイル\n\\daimon 五\\haiten{20}\n', at: 6 }];
  const r = see(src, { inputs });
  assert.equal(r.total, 90);
  assert.deepEqual(r.notes.map((n) => [n.file, n.line, n.at, n.message, !!n.sheet]), [
    [null, 4, 4, '配点の合計は 90点です（100点ではありません）', false],
    ['parts/go.tex', 2, 6, '答えのない問題があります（大問2）', false],
    [null, null, null, '自動で作る解答用紙が、この考査と合いません（大問3 の解答欄がありません）', true],
  ]);
});

test('解答の中の箇条書きは、小問として数えない', () => {
  const src = doc('\\daimon あ\n\\begin{shoumon}\n\\item い\n\\end{shoumon}\n\\begin{kaitou}\n\\begin{shoumon}\n\\item 答\n\\end{shoumon}\n\\end{kaitou}\n\\daimon う');
  assert.deepEqual(outline(src).daimon.map((d) => d.items.length), [1, 0]);
  assert.equal(makeSheet(src, 'x').text.match(/\\kaitouwaku/g).length, 2);
});

test('組になる解答用紙を、名前で見つける', () => {
  const all = ['中間', '中間 解答用紙', '中間 解答用紙 (2)', '中間（解答用紙）', '中間_解答用紙', '期末 解答用紙', '中間2', '解答用紙'];
  assert.deepEqual(partnersOf('中間', all), { sheet: false, names: ['中間 解答用紙', '中間 解答用紙 (2)', '中間（解答用紙）', '中間_解答用紙'] });
  assert.deepEqual(partnersOf('中間 解答用紙', all), { sheet: true, names: ['中間'] });
  assert.deepEqual(partnersOf('解答用紙', all), { sheet: false, names: [] });
});

test('画面からの点検。保存した満点と、ほかの教材も見て、教材は書きかえない', async (t) => {
  const s = await startServer(t);
  const exam = tpl('teikikousa');
  s.put('中間.tex', exam);
  s.put('中間 解答用紙.tex', tpl('kaitouyoushi').replace(/\\newpage[^]*(?=\\end\{document\})/, ''));
  s.put('中間 解答用紙 (2).tex', Buffer.from([0xff, 0xfe, 0x42, 0x30])); // 読めない教材
  const check = async (name, source) => (await s.call('POST', 'check', { name, source })).body;
  const r = await check('中間', exam);
  assert.deepEqual(r.notes.map((n) => n.message), ['配点の合計は 40点です（100点ではありません）', '「中間 解答用紙」の解答欄が、この考査と合いません（大問3 の解答欄がありません）']);
  assert.deepEqual([r.daimon, r.total, r.compared], [3, 40, ['中間 解答用紙']]);
  await s.call('PUT', `documents/${s.doc('中間')}/layout`, { total: 40 });
  assert.equal((await check('中間', exam)).notes.length, 1);
  assert.match((await check('中間 解答用紙', s.read('中間 解答用紙.tex'))).notes.at(-1).message, /^考査「中間」と、解答欄が合いません/);
  // まだ保存していない内容で点検し、保存はしない
  assert.match((await check('中間', exam.replace('\\haiten{5}', '\\haiten{6}'))).notes[0].message, /41点で、満点の 40点より 1点/);
  assert.equal(s.read('中間.tex'), exam);
  assert.equal((await s.call('POST', 'check', { name: '../x', source: '' })).status, 400);
  assert.equal((await s.call('POST', 'check', { name: '中間' })).status, 400);
});
