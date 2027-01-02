'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tempDir } = require('./helper.js');
const { splitSource, formatKey, findFormat, makeFormat, readDeps, KEEP } = require('../app/format.js');
const { parseLog } = require('../app/texlog.js');

test('前置きと本文に分けても、本文の行番号は変わらない', () => {
  const src = '\\documentclass{jsarticle}\n% \\begin{document} はまだ\n\\title{あ}\\begin{document}い\n$x$\n\\end{document}\n';
  const { head, body } = splitSource(src);
  assert.equal(head, '\\documentclass{jsarticle}\n% \\begin{document} はまだ\n\\title{あ}');
  assert.deepEqual(body.split('\n'), ['%', '%', '\\begin{document}い', '$x$', '\\end{document}', '']);
  assert.equal(splitSource('\\input{zentai}\n'), null);
  assert.equal(splitSource('\\begin{document}\n'), null);
});

// TeX の代わりに、決まったファイルを書き出すだけのもの
function place(t) {
  const root = tempDir(t);
  const docs = path.join(root, 'documents');
  const texlive = path.join(root, 'texlive');
  const dir = path.join(root, 'work', 'format');
  const app = path.join(root, 'app', 'mondaitex.sty');
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  put(path.join(texlive, 'tlpkg', 'texlive.tlpdb'), 'x');
  for (const e of ['uplatex', 'platex']) put(path.join(texlive, 'texmf-var', 'web2c', 'euptex', `${e}.fmt`), 'x');
  put(app, '1');
  put(path.join(docs, 'teigi.tex'), '\\newcommand{\\x}{1}');
  const of = { start: 's', head: '\\documentclass{jsarticle}', text: 'あ', engine: 'uplatex', docs, texlive };
  const tex = ({ log = 'ok\n', fls = '', code = 0, fmt = 'F' } = {}) => async (args, cwd) => {
    assert.ok(args.includes('-no-shell-escape') && !args.some((a) => /^-shell-escape/.test(a)));
    put(path.join(cwd, 'job.log'), log);
    put(path.join(cwd, 'job.fls'), `PWD ${cwd}\nINPUT job.tex\nINPUT ./source.tex\nINPUT ${app.replace(/\\/g, '/')}\nINPUT ${docs.replace(/\\/g, '/')}/teigi.tex\nINPUT ${texlive}/a.sty\nOUTPUT job.log\nOUTPUT job.fmt\n${fls}`);
    if (fmt) put(path.join(cwd, 'job.fmt'), fmt);
    return { code, timedOut: false };
  };
  return { root, docs, texlive, dir, app, put, of, tex };
}

test('前置き・版・TeX・.sty・日付が変わると、別のものになる', async (t) => {
  const p = place(t);
  const now = new Date(2027, 0, 2, 10);
  const key = await formatKey({ ...p.of, now });
  assert.match(key, /^[0-9a-f]{24}$/);
  assert.equal(await formatKey({ ...p.of, text: 'い', now: new Date(2027, 0, 2, 23) }), key, '本文と時刻だけなら同じ');
  for (const more of [{ start: 't' }, { head: 'x' }, { engine: 'platex' }, { now: new Date(2027, 0, 3) }]) assert.notEqual(await formatKey({ ...p.of, now, ...more }), key);
  p.put(path.join(p.docs, '宿題.tex'), 'x');
  p.put(path.join(p.docs, 'zu.png'), 'x');
  assert.equal(await formatKey({ ...p.of, now }), key, '教材や画像が増えても同じ');
  p.put(path.join(p.docs, 'my.sty'), 'x');
  const withSty = await formatKey({ ...p.of, now });
  assert.notEqual(withSty, key);
  p.put(path.join(p.docs, 'my.sty'), 'xy');
  assert.notEqual(await formatKey({ ...p.of, now }), withSty);
  p.put(path.join(p.texlive, 'tlpkg', 'texlive.tlpdb'), 'xyz');
  fs.rmSync(path.join(p.docs, 'my.sty'));
  assert.notEqual(await formatKey({ ...p.of, now }), key);
});
test('乱数・時刻・ファイルの有無で変わるものには使わない', async (t) => {
  const p = place(t);
  assert.equal(await formatKey({ ...p.of, text: '\\pgfmathrandominteger{\\a}{1}{9}' }), null);
  for (const c of ['\\count1=\\time', '\\IfFileExists{a}{}{}', '\\epTeXinputencoding sjis']) assert.equal(await formatKey({ ...p.of, head: c }), null, c);
  assert.ok(await formatKey({ ...p.of, head: '% \\time\n\\timesx' }));
});
test('作って使う。読み込んだファイルが変わったら使わない', async (t) => {
  const p = place(t);
  const make = (key, o) => makeFormat({ ...p.of, dir: p.dir, key, run: p.tex(o) });
  assert.equal(await findFormat(p.dir, 'k'), null);
  assert.equal(await make('k'), true);
  assert.equal(await findFormat(p.dir, 'k'), path.join(p.dir, 'k'));
  assert.ok(!fs.existsSync(path.join(p.dir, 'new')), '作業用のフォルダは残さない');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(p.dir, 'k.json'), 'utf8')).map((d) => path.basename(d[0])), ['mondaitex.sty', 'teigi.tex']);
  p.put(path.join(p.docs, 'teigi.tex'), '\\newcommand{\\x}{12}');
  assert.equal(await findFormat(p.dir, 'k'), null);
  assert.equal(await make('k'), true);
  assert.ok(await findFormat(p.dir, 'k'));
  p.put(p.app, '22');
  assert.equal(await findFormat(p.dir, 'k'), null);
  fs.rmSync(path.join(p.docs, 'teigi.tex'));
  assert.equal(await make('k'), false, '読み込んだものがもうない');
});
test('エラー・ファイルを書く前置き・画像の大きさに頼る前置きは、取っておかない', async (t) => {
  const p = place(t);
  const make = (o) => makeFormat({ ...p.of, dir: p.dir, key: 'k', run: p.tex(o) });
  assert.equal(await make({ log: './source.tex:2: Undefined control sequence.\n' }), false);
  assert.equal(await make({ log: '! Emergency stop.\n' }), false);
  assert.equal(await make({ code: 1 }), false);
  assert.equal(await make({ fmt: null }), false);
  assert.equal(await make({ fls: 'OUTPUT job.idx\n' }), false);
  assert.equal(await make({ fls: 'INPUT ./zu.png.xbb\n' }), false);
  p.put(path.join(p.docs, 'teigi.tex'), '\\IfFileExists{x}{}{}');
  assert.equal(await make(), false);
  assert.equal(await findFormat(p.dir, 'k'), null);
  assert.equal(await readDeps('', { work: p.dir, docs: p.docs, texlive: p.texlive }), null);
});
test('増えすぎたら、使っていないものから消す', async (t) => {
  const p = place(t);
  for (let i = 0; i < KEEP; i++) {
    await makeFormat({ ...p.of, dir: p.dir, key: `k${i}`, run: p.tex() });
    fs.utimesSync(path.join(p.dir, `k${i}.fmt`), new Date(2027, 0, 1, 0, i), new Date(2027, 0, 1, 0, i));
  }
  await findFormat(p.dir, 'k0');
  await makeFormat({ ...p.of, dir: p.dir, key: 'new1', run: p.tex() });
  const left = fs.readdirSync(p.dir).filter((f) => f.endsWith('.fmt'));
  assert.equal(left.length, KEEP);
  assert.ok(left.includes('k0.fmt') && !left.includes('k1.fmt') && !fs.existsSync(path.join(p.dir, 'k1.json')));
});
test('アプリが作った入口の行は、元の文に出さない', () => {
  const source = '\\documentclass{jsarticle}\n\\begin{document}\n\\textbf{あ\n\\end{document}\n';
  const files = [{ name: null, path: null, text: source, at: null }];
  const log = (l) => `Runaway argument?\n{あ\n./job.tex:1: File ended while scanning use of \\textbf .\n<inserted text> \n                \\par \n${l}\n`;
  const [a, b] = ['l.1 ...\\input{mondaitex-pre.tex}\\input{source.tex}', 'l.1 \\MondaiHonbun'].map((l) => parseLog(log(l), files));
  assert.deepEqual(a, b);
  assert.equal(a[0].line, 3);
  assert.ok(!a[0].detail.includes('l.1'));
  const [end] = parseLog("! Emergency stop.\n<*> job\n       \n*** (job aborted, no legal \\end found)\n\n \nHere is how much of TeX's memory you used:\n 236 strings out of 465838\n", files);
  assert.equal(end.detail, 'Emergency stop.\n<*> job\n*** (job aborted, no legal \\end found)');
});
