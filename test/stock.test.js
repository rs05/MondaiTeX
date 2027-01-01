'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../app/stock.mjs');
const O = require('../app/outline.mjs');
const { startServer } = require('./helper.js');

const tpl = (id) => fs.readFileSync(path.join(__dirname, '..', 'app', 'templates', `${id}.tex`), 'utf8');
const doc = (pre, body) => `\\documentclass[uplatex,dvipdfmx]{jsarticle}\n${pre}\\begin{document}\n${body}\n\\end{document}\n`;

test('カーソルのある大問を、要る前書きと一緒に取り出す', () => {
  const src = tpl('teikikousa');
  const part = S.pickPart(src, { from: src.indexOf('グラフをかけ'), to: src.indexOf('グラフをかけ') });
  const body = src.slice(part.from, part.to);
  assert.equal(part.number, 2);
  assert.match(body, /^\\daimon 2次関数[^]*\\end\{shoumon\}$/);
  const { preamble, unknown } = S.needsOf(src, body);
  assert.deepEqual(preamble.split('\n'), ['\\usepackage{pgfplots}', '\\pgfplotsset{compat=1.18}', '\\usepackage{mondaitex}']);
  assert.deepEqual(unknown, []);
  assert.equal(S.needsOf(src, '\\daimon あ').preamble, '\\usepackage{mondaitex}');
  const top = src.indexOf('\\daimon 2次方程式');
  assert.equal(S.pickPart(src, { from: top, to: top }).number, 3); // 大問のはじめにカーソルがあるとき
  assert.equal(S.pickPart(src, { from: 0, to: 0 }), null);
  const sel = S.pickPart('あ\nいう\nえ', { from: 3, to: 4 });
  assert.equal('あ\nいう\nえ'.slice(sel.from, sel.to), 'いう');
});

test('自分で作った命令は、使っているものだけを持っていく', () => {
  const pre = '\\usepackage[dvipdfmx]{graphicx}\n\\usepackage{mondaitex,siunitx}\n\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\vv}[1]{\\overrightarrow{\\mathrm{#1}}} % ベクトル\n\\newcommand*{\\set}[1]{\\{#1\\in\\R\\}}\n\\def\\hako#1{\\fbox{#1}}\n\\DeclareMathOperator{\\Arg}{Arg}\n\\setlength{\\parindent}{0pt}\n';
  const src = doc(pre, '\\daimon $\\set{x}$ と \\hako{1}');
  const { preamble, unknown } = S.needsOf(src, '\\daimon $\\set{x}$ と \\hako{1}');
  assert.deepEqual(preamble.split('\n'), ['\\usepackage{mondaitex}', '\\newcommand{\\R}{\\mathbb{R}}', '\\newcommand*{\\set}[1]{\\{#1\\in\\R\\}}', '\\def\\hako#1{\\fbox{#1}}']);
  assert.deepEqual(unknown, ['siunitx']);
});

test('ファイルに書いて読み戻せる', () => {
  const s = { title: '頂点\n% 改行', unit: '数学I 2次関数', tags: 'グラフ、基本 グラフ', from: '中間', date: '2027-01-02', preamble: '\\usepackage{tikz}', body: '\n\\daimon あ\n\n% メモ\nい\n' };
  const t = S.formatStock(s);
  const p = S.parseStock(t);
  assert.deepEqual(p, { title: '頂点 改行', unit: '数学I 2次関数', tags: ['グラフ', '基本'], from: '中間', date: '2027-01-02', preamble: '\\usepackage{tikz}', body: '\\daimon あ\n\n% メモ\nい' });
  assert.equal(S.formatStock(p), t);
  assert.equal(S.parseStock(t.replace(/\n/g, '\r\n')).body, p.body);
  assert.equal(S.parseStock('\\daimon 手で置いたもの').body, '\\daimon 手で置いたもの');
});

test('差し込むとき、足りないものだけを前書きに足す', () => {
  const stock = { preamble: '\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}\n\\usepackage{mondaitex}\n\\newcommand{\\R}{\\mathbb{R}}', body: '\\daimon 部品\\haiten{5}' };
  const src = tpl('shukudai');
  const plan = S.planStock(src, src.indexOf('\\sin\\theta'), stock);
  const out = O.apply(src, plan.changes);
  assert.match(out, /\{mondaitex\}\n\\pagestyle\{empty\}\n\n\\usepackage\{pgfplots\}\n\\pgfplotsset\{compat=1\.18\}\n\\newcommand\{\\R\}\{\\mathbb\{R\}\}\n\\begin\{document\}/);
  assert.equal(out.match(/\{mondaitex\}/g).length, 1);
  assert.deepEqual(O.outline(out).daimon.map((d) => d.total), [0, 5, 0]);
  assert.equal(out.split('\n')[plan.line - 1], stock.body);
  assert.deepEqual([plan.conflicts, plan.mondaitex], [[], false]);
  // もう一度入れても、前書きは増えない
  const again = S.planStock(out, out.length, stock);
  assert.equal(again.changes.length, 1);
  const twice = O.apply(out, again.changes);
  assert.deepEqual(O.outline(twice).daimon.map((d) => d.total), [0, 5, 0, 5]);
  assert.equal(twice.split('\n')[again.line - 1], stock.body);
  assert.match(twice, /\\daimon 部品\\haiten\{5\}\n\n\\end\{document\}\n$/);
});

test('mondaitex を使っていない教材と、定義のぶつかり', () => {
  const src = doc('\\newcommand{\\R}{実数}\n', 'あ');
  const plan = S.planStock(src, src.length, { preamble: '\\newcommand{\\R}{\\mathbb{R}}', body: '\\daimon $\\R$' });
  assert.deepEqual([plan.mondaitex, plan.conflicts], [true, ['\\R']]);
  const out = O.apply(src, plan.changes);
  assert.equal(out, doc('\\newcommand{\\R}{実数}\n\\usepackage{mondaitex}\n', 'あ\n\n\\daimon $\\R$'));
  assert.equal(S.planStock(src, 0, { preamble: '\\usepackage{mondaitex}', body: '\\daimon あ' }).mondaitex, true);
  const plain = S.planStock(src, 0, { preamble: '', body: '問い' });
  assert.equal(plain.changes.length, 1);
  assert.match(S.stockPage({ preamble: '', body: '問い' }), /\\usepackage\{mondaitex\}[^]*問い\n\\end\{document\}/);
});

test('ストックを保存・変更・削除し、ゴミ箱から戻せる', async (t) => {
  const s = await startServer(t);
  assert.deepEqual((await s.call('GET', 'stock')).body, []);
  const made = (await s.call('POST', 'stock', { title: '頂点', unit: '数学I 2次関数', tags: ['基本', '基本'], body: '\\daimon あ', preamble: '' })).body;
  assert.match(made.id, /^\d{8}-\d{6}-\w{6}$/);
  assert.match(s.read(`stock/${made.id}.tex`), /% 題名: 頂点\n% 単元: 数学I 2次関数\n% タグ: 基本\n/);
  const changed = (await s.call('PUT', `stock/${made.id}`, { ...made, title: '頂点の座標' })).body;
  assert.deepEqual([changed.id, changed.title, changed.body], [made.id, '頂点の座標', '\\daimon あ']);
  assert.equal((await s.call('PUT', 'stock/nai', { ...made })).status, 404);
  assert.equal((await s.call('POST', 'stock', { title: 'x', body: ' ' })).status, 400);
  assert.deepEqual((await s.call('GET', 'documents')).body, []); // 教材の一覧には出さない
  assert.equal((await s.call('DELETE', `stock/${made.id}`)).status, 200);
  assert.deepEqual((await s.call('GET', 'stock')).body, []);
  const [item] = (await s.call('GET', 'trash')).body;
  assert.deepEqual([item.kind, item.name], ['stock', '頂点の座標']);
  assert.equal((await s.call('POST', `trash/${item.id}`)).status, 200);
  assert.equal((await s.call('GET', 'stock')).body[0].title, '頂点の座標');
  assert.equal((await s.call('DELETE', 'stock/..%2F..%2Fa')).status, 404);
});
