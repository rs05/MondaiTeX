'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { EditorState } = require('@codemirror/state');
const { snippet, CompletionContext } = require('@codemirror/autocomplete');

const P = '\\documentclass{jsarticle}\n\\usepackage{mondaitex}\n';
const B = '\\begin{document}\n';
const E = '\n\\end{document}\n';
// | がカーソル、[ ] が選択範囲。返り値は本文と、選ばれている文字
async function put(name, marked, { pre = P, whole = false, opts } = {}) {
  const { SNIPPETS } = await import('../src/snippets.mjs');
  const { planSnippet } = await import('../src/insert.mjs');
  const item = SNIPPETS.find((s) => s.button === name || s.label === name);
  const text = whole ? marked : pre + B + marked + E;
  const from = text.search(/[|⟦]/);
  const to = text.includes('⟧') ? text.indexOf('⟧') - 1 : from;
  const src = text.replace(/[|⟦⟧]/g, '');
  const plan = planSnippet(src, { from, to }, item, opts);
  let state = EditorState.create({ doc: src });
  let shift = 0;
  if (plan.pkg) { state = state.update({ changes: plan.pkg }).state; shift = plan.pkg.insert.length; }
  const view = { get state() { return state; }, dispatch(tr) { state = tr.state; } };
  snippet(plan.template)(view, null, plan.from + shift, plan.to + shift);
  const all = state.doc.toString();
  const { main } = state.selection;
  return { all, body: all.slice(all.indexOf(B) + B.length, all.lastIndexOf(E)), sel: all.slice(main.from, main.to), head: main.head, plan };
}

test('数式の外では $ で囲み、中ではそのまま入れる', async () => {
  let r = await put('分数', '値は | です');
  assert.equal(r.body, '値は $\\dfrac{分子}{分母}$ です');
  assert.equal(r.sel, '分子');
  assert.equal((await put('分数', '$x+|$')).body, '$x+\\dfrac{分子}{分母}$');
  assert.equal((await put('ルート', '\\begin{align*}\n|\n\\end{align*}')).body, '\\begin{align*}\n\\sqrt{x}\n\\end{align*}');
});
test('選択した文字を中に入れ、次の欄を選ぶ', async () => {
  const r = await put('分数', '$⟦x+1⟧$');
  assert.equal(r.body, '$\\dfrac{x+1}{分母}$');
  assert.equal(r.sel, '分母');
  assert.equal((await put('ルート', '⟦$a$⟧')).body, '$\\sqrt{a}$'); // $ ごと選んでも二重にしない
  assert.equal((await put('空欄', '答えは⟦$x=\\{3\\}$⟧')).body, '答えは\\kotae{$x=\\{3\\}$}');
  assert.equal((await put('空欄', '⟦${a}^2$⟧')).body, '\\kotae{${a}^2$}');
  assert.equal((await put('分数', '⟦値は$x$で⟧')).body, '値は$x$で$\\dfrac{分子}{分母}$'); // 文が混ざるなら壊さない
});
test('累乗は、文字のすぐうしろなら指数だけを入れる', async () => {
  assert.equal((await put('累乗', '$x|$')).body, '$x^{2}$');
  assert.equal((await put('累乗', '|')).body, '$x^{2}$');
  assert.equal((await put('累乗', '$⟦ab⟧$')).body, '$ab^{2}$');
});
test('行を分ける部品は、文を割らずに入れる。解答は選んだ行を囲む', async () => {
  assert.equal((await put('大問', 'あ|い\nう')).body, 'あい\n\\daimon 問題文\nう');
  assert.equal((await put('大問', 'あ\n|\nう')).body, 'あ\n\\daimon 問題文\nう');
  assert.equal((await put('解答', '  ⟦あ\n  い⟧\nう')).body, '  \\begin{kaitou}\n    あ\n    い\n  \\end{kaitou}\nう');
  assert.equal((await put('\\newpage', 'あ\n|')).body, 'あ\n\\newpage');
});
test('本文の外なら本文の最後に入れる', async () => {
  const r = await put('分数', `${P}|${B}あ${E}`, { whole: true });
  assert.equal(r.body, 'あ\n$\\dfrac{分子}{分母}$');
  assert.equal(r.plan.moved, true);
});
test('足りないパッケージだけを足す', async () => {
  const old = '\\documentclass{jsarticle}\n\\usepackage{amsmath}\n';
  assert.match((await put('場合分け', '|', { pre: old })).all, /\\usepackage\{amsmath\}\n\\usepackage\{amssymb\}\n\\begin\{document\}/);
  assert.equal((await put('場合分け', '|')).plan.pkg, null);
  assert.match((await put('\\begin{tikzpicture}', '|')).all, /\\usepackage\{mondaitex\}\n\\usepackage\{tikz\}\n\\begin/);
  assert.equal((await put('分数', '|', { whole: true })).plan.pkg, null); // \input される側
});
test('数式の中かどうかを見分ける', async () => {
  const { inMath } = await import('../src/insert.mjs');
  const at = (s) => inMath(s.replace('|', ''), s.indexOf('|'));
  for (const s of ['$|$', '$x|', '$a$ と $|$', '\\[ | \\]', '\\( x| \\)', '$$ |$$', '\\begin{align*}a|\\end{align*}', '$\\text{あ}|$', '$\\begin{cases}|\\end{cases}$', '$a$$b|$', '\\$ $|$', '$\\sqrt{|}$', '$\\text{a$x|$}$']) assert.equal(at(s), true, s);
  for (const s of ['|', '$x$|', '\\$|', '% $\n|', '$x\n\n|', '$\\text{|}$', '\\[x\\]|', '\\begin{align}a\\end{align}|', '\\verb|$| |'.replace('|$|', '!$!'), '$$x$$|', '\\begin{kaitou}|']) assert.equal(at(s), false, s);
});
test('候補: 打ちかけに合うものを出し、打ち終えた命令・コメント・改行では出さない', async () => {
  const { complete } = await import('../src/snippets.mjs');
  const labels = (line, pre = P) => {
    const doc = pre + B + line;
    const r = complete(new CompletionContext(EditorState.create({ doc }), doc.length, false), () => {});
    return r && r.options.map((o) => o.label);
  };
  assert.ok(labels('\\').includes('\\dfrac'));
  assert.ok(labels('\\begin{al').includes('\\begin{align*}'));
  assert.ok(labels('\\in').includes('\\int'));
  for (const s of ['あ', '\\kimeiran', '% \\fr', 'a \\\\', '\\theta']) assert.equal(labels(s), null, s);
  assert.ok(!labels('\\', '\\documentclass{jsarticle}\n').includes('\\daimon'));
});
test('一覧の形が正しい', async () => {
  const { SNIPPETS } = await import('../src/snippets.mjs');
  assert.equal(new Set(SNIPPETS.map((s) => s.label)).size, SNIPPETS.length);
  for (const s of SNIPPETS) for (const m of s.body.matchAll(/«([^»]*)»/g)) assert.doesNotMatch(m[1], /[{}]/, s.label);
});
