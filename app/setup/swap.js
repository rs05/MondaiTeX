'use strict';
// アプリ本体の入れ替えと、元に戻す処理。フォルダの名前の変更だけで行うので、途中で電源が切れても元に戻せる。
//   work/update/new      … 新しい版を展開したところ
//   work/update/old      … 入れ替えた前の版の控え
//   work/update/swapping … 入れ替えの途中の印。残っていれば、次に前の版へ戻す
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const path = require('node:path');

// 入れ替えるのはここに書いたものだけ。documents・config・texlive・runtime・logs には触らない。
const ITEMS = ['app', 'docs', 'licenses', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.txt', 'install.bat', 'start.bat', 'update.bat'];
const NEEDED = ['app/VERSION', 'app/server.js', 'app/public/index.html', 'app/public/app.js', 'app/templates/templates.json',
  'app/setup/env.js', 'app/setup/install.js', 'app/setup/update.js', 'install.bat', 'start.bat', 'update.bat'];

const places = (root) => {
  const dir = path.join(root, 'work', 'update');
  return { dir, fresh: path.join(dir, 'new'), old: path.join(dir, 'old'), mark: path.join(dir, 'swapping') };
};
const versionOf = (dir) => {
  try { return fs.readFileSync(path.join(dir, 'app', 'VERSION'), 'utf8').trim(); } catch { return null; }
};
// a が b より新しければ正、同じなら 0
function compareVersions(a, b) {
  const n = (v) => v.split('.').map(Number);
  const [x, y] = [n(a), n(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

// ウイルス対策ソフトなどが一瞬つかんでいることがあるので、少し待ってやり直す。
async function move(from, to) {
  for (let i = 0; ; i++) {
    try { return await fsp.rename(from, to); } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code) || i >= 10) throw e;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

// 展開したフォルダの中から、MondaiTeX の入っているところを探す（zip は1段深いことがある）。なければ、フォルダそのものがないときも null。
function findApp(dir) {
  if (!fs.existsSync(dir)) return null;
  const inside = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name));
  return [dir, ...inside].find((d) => NEEDED.every((f) => fs.existsSync(path.join(d, f))) && /^\d+\.\d+\.\d+$/.test(versionOf(d))) || null;
}

// from（新しい版のフォルダ）の中身と入れ替える。済んだら finish()、だめなら rollback() を呼ぶ。
async function swap(root, from) {
  const { dir, old, mark } = places(root);
  await fsp.rm(old, { recursive: true, force: true });
  await fsp.mkdir(old, { recursive: true });
  const had = ITEMS.filter((i) => fs.existsSync(path.join(root, i)));
  await fsp.writeFile(path.join(dir, 'swapping.tmp'), JSON.stringify({ had }), { flush: true });
  await fsp.rename(path.join(dir, 'swapping.tmp'), mark);
  for (const i of ITEMS) {
    if (had.includes(i)) await move(path.join(root, i), path.join(old, i));
    if (fs.existsSync(path.join(from, i))) await move(path.join(from, i), path.join(root, i));
  }
}

// 何度呼んでも、途中で止まったあとに呼んでもよい。
async function rollback(root) {
  const { dir, old, mark } = places(root);
  const { had } = JSON.parse(await fsp.readFile(mark, 'utf8'));
  const trash = path.join(dir, 'trash');
  await fsp.rm(trash, { recursive: true, force: true });
  await fsp.mkdir(trash, { recursive: true });
  for (const i of ITEMS) {
    const now = path.join(root, i);
    const kept = path.join(old, i);
    if (had.includes(i) && !fs.existsSync(kept)) continue; // まだ入れ替えていないか、もう戻した
    if (fs.existsSync(now)) await move(now, path.join(trash, i));
    if (had.includes(i)) await move(kept, now);
  }
  await fsp.rm(mark, { force: true });
  await fsp.rm(trash, { recursive: true, force: true }).catch(() => {});
}
const finish = (root) => fsp.rm(places(root).mark, { force: true });
const interrupted = (root) => fs.existsSync(places(root).mark);

module.exports = { ITEMS, NEEDED, places, versionOf, compareVersions, findApp, swap, rollback, finish, interrupted, move };
