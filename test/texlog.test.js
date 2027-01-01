'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseLog, findWarnings } = require('../app/texlog.js');
const samples = require('./errors.json');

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
test('対応する \\end がないときは、\\begin の行を出す', () => {
  const e = parseLog('./source.tex:9: LaTeX Error: \\begin{shoumon} on input line 4 ended by \\end{document}.\n');
  assert.equal(e[0].line, 4);
  assert.match(e[0].message, /shoumon.*の閉じ忘れ/);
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

// ---- errors.json: よくあるまちがいの原稿と、それを実際に組んだログ（要る部分だけ）、出したい行と見出し ----
const own = (text) => ({ name: null, path: null, text, at: null });
for (const { name, source, log, expect } of samples) {
  test(`見本 ${name}`, () => {
    const files = [own(source)];
    const errors = parseLog(log, files);
    const warnings = findWarnings(log, files, errors);
    assert.deepEqual([...errors.map((e) => [e.line, e.message]), ...warnings.map((e) => [e.line, e.message, '注意'])], expect);
    for (const e of [...errors, ...warnings]) assert.ok(e.fix, '直し方がある');
  });
}

const HEAD = '\\documentclass{jsarticle}\n\\begin{document}\n';
const MISSING = (where) => `${where}: Missing $ inserted.\n<inserted text> \n                $\nl.1 \n`;
const sub = (text, at) => ({ name: 'zu/a.tex', path: 'C:/x/documents/zu/a.tex', text, at });

test('\\input 先のエラーは、ファイル名とその行、読み込んでいる行を出す', () => {
  const files = [own(`${HEAD}あ\n\\input{zu/a}\n\\end{document}\n`), sub('あ\n\n\\fraq\n', 4)];
  const [e] = parseLog('c:/x/documents/zu/a.tex:3: Undefined control sequence.\nl.3 \\fraq\n', files);
  assert.deepEqual([e.file, e.line, e.at], ['zu/a.tex', 3, 4]);
});
test('\\input 先の最後の閉じ忘れは、読み込んだ側で見つかっても、中の行を出す', () => {
  const files = [own(`${HEAD}\\input{zu/a}\nい\n\nう\n\\end{document}\n`), sub('あ\n次の $x+1 を\n', 3)];
  const errors = parseLog(MISSING('./source.tex:5'), files);
  assert.deepEqual(errors.map((e) => [e.file, e.line, e.at, e.message]), [['zu/a.tex', 2, 3, '$ の閉じ忘れ']]);
});
test('読み込まれる側のファイルだけを開いたときは、1件だけ出す', () => {
  const log = './source.tex:1: LaTeX Error: Missing \\begin{document}.\nl.1 あ\n./source.tex:2: Not two-byte family.\nl.2 い\n';
  const errors = parseLog(log, [own('あ\nい\n')]);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /documentclass/);
  assert.deepEqual(findWarnings(log, [own('あ\nい\n')], errors), []);
});
test('知らないエラーは印を付け、元の文を残す', () => {
  const [e] = parseLog('./source.tex:3: LaTeX Error: Something new.\nl.3 \\foo\n', [own(`${HEAD}\\foo\n`)]);
  assert.equal(e.unknown, true);
  assert.match(e.detail, /^Something new\./);
});
test('画像がないのか、読めないのかを分ける', () => {
  const log = './source.tex:3: LaTeX Error: Cannot determine size of graphic in zu.png.xbb (no BoundingBox).\nl.3 \\includegraphics{zu.png}\n';
  const files = [own(`${HEAD}\\includegraphics{zu.png}\n\\end{document}\n`)];
  assert.match(parseLog(log, files, () => false)[0].message, /見つかりません/);
  assert.match(parseLog(log, files, () => true)[0].message, /大きさを読み取れません/);
});
test('正しい原稿では注意を出さない', () => {
  const body = '$x$ と 5\\% と \\verb|%|。\n% 50% です ￥frac\n\\begin{verbatim}\n￥frac 50% です\n\\end{verbatim}\n\\vspace{1cm}% 余白\n①と全角＿＿と100％\n';
  assert.deepEqual(findWarnings('Overfull \\hbox (3.2pt too wide) in paragraph at lines 3--4\n[]\n', [own(`${HEAD}${body}\\end{document}\n`)]), []);
});

test('何行も続く { } の中の知らない命令は、その語のある行で示す', () => {
  const text = '\\documentclass{jsarticle}\n\\begin{document}\n\\kaitouwaku{(1)}{2cm}{%\n  $\\fraq{1}{2}$\n  つづき\n}\n\\end{document}\n';
  const log = './source.tex:6: Undefined control sequence.\n<recently read> \\fraq \n                       \nl.6 }\n     \n';
  const [e] = parseLog(log, [{ name: null, path: null, text, at: null }], () => true);
  assert.equal(e.line, 4);
  assert.equal(e.message, '知らない命令 \\fraq');
  assert.match(e.fix, /\\frac/);
});
