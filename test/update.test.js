'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const S = require('../app/setup/swap.js');

const REPO = path.join(__dirname, '..');
const put = (dir, files) => { for (const [f, text] of Object.entries(files)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); } };
function snapshot(dir, rel = '') {
  return Object.fromEntries(fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).filter((e) => rel || e.name !== 'work')
    .flatMap((e) => (e.isDirectory() ? Object.entries(snapshot(dir, path.join(rel, e.name))) : [[path.join(rel, e.name), fs.readFileSync(path.join(dir, rel, e.name), 'utf8')]])));
}
// 0.1.0 が入っているフォルダと、展開した 0.2.0。新しい版では docs が増え、licenses と app/old.js がなくなる。
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mondaitex-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const common = Object.fromEntries(S.NEEDED.map((f) => [f, `${f} 1`]));
  put(root, { ...common, 'app/VERSION': '0.1.0\n', 'app/old.js': 'x', 'licenses/a.txt': 'a', 'documents/教材.tex': '先生の教材', 'documents/.history/教材/1.tex': '前', 'config/proxy.txt': 'http://p:1', 'texlive/x': 'tex', 'mondaitex.zip': 'z' });
  const from = path.join(S.places(root).fresh, 'MondaiTeX-0.2.0');
  put(from, { ...Object.fromEntries(S.NEEDED.map((f) => [f, `${f} 2`])), 'app/VERSION': '0.2.0\n', 'docs/usage.md': 'u', 'documents/教材.tex': '上書きしてはいけない', 'config/proxy.txt': 'だめ', 'src/app.js': 'src' });
  return { root, from, before: snapshot(root) };
}

test('版の番号を比べる', () => {
  assert.ok(S.compareVersions('0.10.0', '0.9.9') > 0);
  assert.ok(S.compareVersions('1.0.0', '0.9.9') > 0);
  assert.ok(S.compareVersions('0.1.0', '0.1.1') < 0);
  assert.equal(S.compareVersions('0.1.0', '0.1.0'), 0);
});
test('教材・設定・TeX は入れ替えの対象に入れない', () => {
  for (const d of ['documents', 'config', 'texlive', 'runtime', 'logs', 'work']) assert.ok(!S.ITEMS.includes(d));
  for (const f of S.NEEDED) assert.ok(S.ITEMS.includes(f.split('/')[0]), f);
});
test('入れ替えると本体だけが新しくなり、前の版は控えに残る', async (t) => {
  const { root, from } = setup(t);
  assert.equal(S.findApp(S.places(root).fresh), from);
  await S.swap(root, from);
  assert.ok(S.interrupted(root));
  await S.finish(root);
  const now = snapshot(root);
  assert.equal(S.versionOf(root), '0.2.0');
  assert.equal(now[path.join('documents', '教材.tex')], '先生の教材');
  assert.equal(now[path.join('config', 'proxy.txt')], 'http://p:1');
  assert.equal(now[path.join('docs', 'usage.md')], 'u');
  for (const gone of [path.join('app', 'old.js'), path.join('licenses', 'a.txt'), path.join('src', 'app.js')]) assert.ok(!(gone in now), gone);
  assert.equal(S.versionOf(S.places(root).old), '0.1.0');
  assert.ok(!S.interrupted(root));
});
test('元に戻すと、すべて前と同じになる', async (t) => {
  const { root, from, before } = setup(t);
  await S.swap(root, from);
  await S.rollback(root);
  assert.deepEqual(snapshot(root), before);
  assert.ok(!S.interrupted(root));
});
test('入れ替えや、戻す処理がどこで止まっても、次に前の版へ戻せる', async (t) => {
  const fsp = require('node:fs/promises');
  const rename = fsp.rename;
  t.after(() => { fsp.rename = rename; });
  const stopAt = (n) => { let i = 0; fsp.rename = (...a) => (i++ >= n ? Promise.reject(new Error('停電')) : rename(...a)); };
  let stopped = 0;
  for (let n = 1; n < 40; n++) {
    const { root, from, before } = setup(t);
    stopAt(n);
    const ok = await S.swap(root, from).then(() => true, () => false);
    if (ok) { // 入れ替えは終わったが、戻す途中で止まる
      for (let k = 0; k < 20; k++) { stopAt(k); if (await S.rollback(root).then(() => true, () => false)) break; }
    } else stopped++;
    fsp.rename = rename;
    if (S.interrupted(root)) await S.rollback(root);
    assert.deepEqual(snapshot(root), before, `${n}回目で停止`);
    if (ok) break;
  }
  assert.ok(stopped >= 10, String(stopped));
});
test('足りないファイルがある zip は使わない', (t) => {
  const { root, from } = setup(t);
  fs.rmSync(path.join(from, 'app', 'server.js'));
  assert.equal(S.findApp(S.places(root).fresh), null);
  assert.equal(S.findApp(S.places(root).old), null); // まだ一度も更新していないときは、控えのフォルダがない
});
test('このリポジトリが、更新の zip として必要なものをそろえている', () => {
  assert.equal(S.findApp(REPO), REPO);
  assert.equal(S.versionOf(REPO), require('../package.json').version);
  const files = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(files.filter((f) => /[^\x21-\x7e]/.test(f)), []); // 展開で化けないよう、名前は半角だけ
  for (const f of files.filter((n) => n.endsWith('.bat'))) {
    const s = fs.readFileSync(path.join(REPO, f), 'latin1');
    assert.ok(!/[^\x00-\x7f]/.test(s) && !/(^|[^\r])\n/.test(s), `${f} は ASCII と CRLF`);
  }
});
test('update.bat は、自分が入れ替わっても続きを読まないよう、ひとかたまりで終わる', () => {
  const s = fs.readFileSync(path.join(REPO, 'update.bat'), 'latin1').replace(/\r/g, '');
  assert.ok(s.endsWith('exit /b 0\n)\n)\n'));
  assert.ok(s.indexOf('\n(\n') < s.indexOf('"%UPDATER%"'));
});
