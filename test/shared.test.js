'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
process.env.MONDAITEX_SHARED_MS = '400';
const shared = require('../app/shared.js');
const { tempDir, startServer } = require('./helper.js');

const write = (root, files) => { for (const [f, t] of Object.entries(files)) { const at = path.join(root, f); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, t); } };
// フォルダの中身をまるごと写し取る。何も書き込んでいないことを確かめるため
function snapshot(root) {
  const out = {};
  for (const e of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    const f = path.join(e.parentPath, e.name);
    const st = fs.statSync(f);
    out[path.relative(root, f)] = e.isFile() ? `${st.mtimeMs} ${fs.readFileSync(f).toString('hex')}` : `dir ${st.mtimeMs}`;
  }
  return out;
}
const PNG = Buffer.from('89504e470d0a1a0a00', 'hex');
const doc = (body, pre = '') => `\\documentclass[uplatex,dvipdfmx]{jsarticle}\n${pre}\\begin{document}\n${body}\n\\end{document}\n`;

test('フォルダの場所の形', () => {
  for (const [given, want] of [
    ['\\\\server\\数学科', '\\\\server\\数学科'], ['"Z:\\共有\\数学"', 'Z:\\共有\\数学'], ['  z:/共有/数学/ ', 'z:\\共有\\数学'], ['\\\\server\\share\\1年\\', '\\\\server\\share\\1年'], ['Z:\\', 'Z:\\'], ['Z:\\a\\..\\b', 'Z:\\b'],
    ['共有', null], ['..\\共有', null], ['Z:', null], ['Z:共有', null], ['\\\\server', null], ['\\\\?\\C:\\x', null], ['\\\\.\\C:\\x', null], ['file://server/x', null], ['https://example.com/x', null], ['Z:\\a*', null], ['C:\\a:b', null], ['', null], [null, null], ['\\共有', null],
  ]) assert.equal(shared.cleanPath(given), want, String(given));
});

test('一覧: 下のフォルダも見る。隠しフォルダ、ほかの先生の MondaiTeX の本体は出さない', async (t) => {
  const root = tempDir(t);
  write(root, { '1年/二次関数.tex': 'a', '1年/images/x.png': PNG, '3年/期末/微分.tex': 'b', 'はじめ.tex': 'c', '.history/x/1.tex': 'd', '~$x.tex': 'e', 'メモ.txt': 'f', '佐藤/start.bat': '', '佐藤/app/templates/t.tex': 'g', '佐藤/documents/佐藤の教材.tex': 'h', '佐藤/texlive/a.tex': 'i' });
  const { docs, more } = await shared.list(root);
  assert.deepEqual(docs.map((d) => d.file).sort(), ['1年/二次関数.tex', '3年/期末/微分.tex', 'はじめ.tex', '佐藤/documents/佐藤の教材.tex'].sort());
  assert.equal(docs.find((d) => d.name === '微分').folder, '3年/期末');
  assert.equal(more, false);
});

test('読み込むものを拾う', () => {
  const { refs, dirs } = shared.refsOf('\\documentclass[a4]{x}\n\\usepackage[a]{b, c}\n\\graphicspath{{図/}{zu/}}\n% \\input{消}\n\\includegraphics[width=3cm]{images/a.png}\\input{葉}\\include{d}\\includegraphics{\\name}');
  assert.deepEqual(refs.map((r) => `${r.kind}:${r.name}`), ['cls:x', 'sty:b', 'sty:c', 'image:images/a.png', 'tex:葉', 'tex:d']);
  assert.deepEqual(dirs, ['図/', 'zu/']);
  const src = '\\usepackage{ab , cd}';
  assert.deepEqual(shared.refsOf(src).refs.map((r) => src.slice(r.from, r.to)), ['ab', 'cd']);
});

test('画像や読み込む原稿も集める。共有フォルダの外のものは読まない', async (t) => {
  const out = tempDir(t);
  const root = path.join(out, '共有');
  write(out, { 'ひみつ.tex': '外', '共有/1年/a.tex': doc('\\includegraphics{zu}\\input{部品/葉}\\includegraphics{../画像/外.png}\\input{../../ひみつ}\\includegraphics{ない}', '\\usepackage{amsmath,wagaya,mondaitex}\n\\graphicspath{{図/}}\n'), '共有/1年/図/zu.png': PNG, '共有/1年/部品/葉.tex': '\\includegraphics{図/h.pdf}', '共有/1年/図/h.pdf': '%PDF-1', '共有/画像/外.png': PNG, '共有/1年/wagaya.sty': '% s', '共有/1年/mondaitex.sty': '% 古い' });
  const got = await shared.take(root, '1年/a.tex', ['mondaitex.sty']);
  assert.deepEqual(got.files.map((f) => f.at).sort(), ['images/外.png', 'wagaya.sty', '図/h.pdf', '図/zu.png', '部品/葉.tex'].sort());
  assert.deepEqual(got.missing, ['../../ひみつ', 'ない']);
  for (const bad of ['../ひみつ.tex', '1年/図/zu.png', 'C:\\Windows\\win.ini', '', null, 3]) await assert.rejects(shared.take(root, bad, []), { status: 404 }, String(bad));
  await assert.rejects(shared.take(root, '1年/ない.tex', []), /もう共有フォルダにありません/);
});

test('同じ名前で中身の違うファイルは、別の名前にして原稿も合わせる', async (t) => {
  const root = tempDir(t);
  const docs = tempDir(t);
  write(root, { 'a.tex': doc('\\includegraphics[width=3cm]{images/zu.png}\n\\input{葉}\n\\includegraphics{images/同じ}', '\\usepackage{wagaya}\n'), 'images/zu.png': Buffer.concat([PNG, Buffer.from('b')]), 'images/同じ.png': PNG, '葉.tex': '葉の中 \\includegraphics{images/zu}', 'wagaya.sty': '% 新' });
  write(docs, { 'images/zu.png': PNG, 'images/同じ.png': PNG, '葉.tex': '葉の中 \\includegraphics{images/zu}', 'wagaya.sty': '% 旧' });
  const before = snapshot(docs);
  const r = await shared.place(await shared.take(root, 'a.tex', []), docs);
  assert.deepEqual(r.made.sort(), ['images/zu-2.png', 'wagaya-2.sty', '葉-2.tex'].sort());
  assert.equal(r.text, doc('\\includegraphics[width=3cm]{images/zu-2.png}\n\\input{葉-2}\n\\includegraphics{images/同じ}', '\\usepackage{wagaya-2}\n'));
  assert.equal(fs.readFileSync(path.join(docs, '葉-2.tex'), 'utf8'), '葉の中 \\includegraphics{images/zu-2.png}');
  for (const [f, v] of Object.entries(before)) if (!v.startsWith('dir')) assert.equal(snapshot(docs)[f], v, f);
});

test('返事のない共有フォルダで、いつまでも待たない', async (t) => {
  const real = fsp.readdir;
  let free;
  fsp.readdir = () => new Promise((r) => { free = () => r([]); });
  t.after(() => { fsp.readdir = real; });
  await assert.rejects(shared.list('Z:\\x'), { status: 504 });
  const t0 = Date.now();
  await assert.rejects(shared.list('Z:\\x'), { status: 504 }); // 前のがまだ止まっているあいだは、すぐ断る
  assert.ok(Date.now() - t0 < 100);
  free();
  fsp.readdir = real;
  await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual((await shared.list(tempDir(t))).docs, []);
});

test('API: 決めて、一覧を見て、複製する。共有フォルダには何も書き込まない', async (t) => {
  const s = await startServer(t);
  const root = tempDir(t);
  const SJIS = Buffer.from([0x82, 0xa0]); // あ
  write(root, { '1年/因数分解.tex': doc('x\\includegraphics{images/zu.png}\\includegraphics{ない}'), '1年/images/zu.png': PNG, '古い.tex': Buffer.concat([Buffer.from('\\documentclass{jsarticle}\n\\begin{document}\n'), SJIS, Buffer.from('\n\\end{document}\n')]) });
  const before = snapshot(root);
  assert.deepEqual((await s.call('GET', 'shared')).body, { path: '', docs: [], more: false });
  assert.equal((await s.call('POST', 'shared/copy', { file: '古い.tex', name: 'x' })).status, 409);
  for (const [bad, status] of [['共有', 400], [path.join(s.root, 'documents'), 400], [path.join(root, 'ない'), 404], [path.join(root, '古い.tex'), 400]]) assert.equal((await s.call('PUT', 'shared', { path: bad })).status, status, bad);
  const r = await s.call('PUT', 'shared', { path: `"${root}"` });
  assert.deepEqual([r.status, r.body.path, r.body.docs.length], [200, root, 2]);
  assert.equal((await s.call('GET', 'settings')).body.shared, root);
  assert.equal((await s.call('PUT', 'settings', { shared: '..\\x' })).body.shared, ''); // 正しくない値は覚えない
  await s.call('PUT', 'shared', { path: root });
  s.put('因数分解.tex', '自分の');
  assert.equal((await s.call('POST', 'shared/copy', { file: '1年/因数分解.tex', name: '因数分解' })).status, 409);
  assert.equal(s.has('images/zu.png'), false);
  const c = await s.call('POST', 'shared/copy', { file: '1年/因数分解.tex', name: '因数分解 (2)' });
  assert.deepEqual(c.body, { name: '因数分解 (2)', made: ['images/zu.png'], renamed: [], missing: ['ない'] });
  assert.equal(s.read('因数分解 (2).tex'), fs.readFileSync(path.join(root, '1年/因数分解.tex'), 'utf8'));
  assert.equal(s.read('因数分解.tex'), '自分の');
  assert.equal((await s.call('POST', 'shared/copy', { file: '古い.tex', name: '古い' })).status, 200);
  assert.match(s.read('古い.tex'), /あ/);
  assert.equal((await s.call('POST', 'shared/copy', { file: '../x.tex', name: 'y' })).status, 404);
  assert.equal((await s.call('POST', 'shared/copy', { file: '古い.tex', name: '../y' })).status, 400);
  assert.deepEqual(snapshot(root), before);
  assert.deepEqual((await s.call('PUT', 'shared', { path: '' })).body.path, '');
});
