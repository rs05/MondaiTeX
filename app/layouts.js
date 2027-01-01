'use strict';
// 教材ごとの並べ方（左右・上下・PDFだけ）と境目の位置、配点の満点を、config/layouts.json に覚える。
const fsp = require('node:fs/promises');
const path = require('node:path');

const MODES = ['side', 'stack', 'pdf'];
const SPLIT = (n) => typeof n === 'number' && n > 0 && n < 1;

// 正しい項目だけを取り出す。mode がなければ、まだ自分で選んでいない（用紙の向きで決める）。
function cleanLayout(v) {
  const out = {};
  if (v && MODES.includes(v.mode)) out.mode = v.mode;
  for (const k of ['side', 'stack']) if (v && SPLIT(v[k])) out[k] = Math.round(v[k] * 1000) / 1000;
  if (v && Number.isInteger(v.total) && v.total > 0 && v.total <= 999) out.total = v.total; // 配点の満点
  return out;
}

async function readAll(file) {
  try {
    const all = JSON.parse(await fsp.readFile(file, 'utf8'));
    return new Map(Object.entries(all && typeof all === 'object' ? all : {}));
  } catch {
    return new Map(); // ない、または壊れているときは、覚えていないものとして扱う
  }
}
const readLayout = async (file, name) => cleanLayout((await readAll(file)).get(name));

let writing = Promise.resolve();
// edit(all) は、書きかえたあとの [名前, 値] の一覧を返す
function change(file, edit) {
  const run = writing.catch(() => {}).then(async () => {
    const keep = edit(await readAll(file));
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.saving`, JSON.stringify(Object.fromEntries(keep), null, 1));
    await fsp.rename(`${file}.saving`, file);
  });
  writing = run;
  return run;
}
// names（いまある教材）にないものは、ついでに消す。
const writeLayout = (file, name, value, names) => change(file, (all) => {
  all.set(name, cleanLayout(value));
  return [...all].filter(([n]) => n === name || names.includes(n));
});
// 名前を変えた教材に、並べ方を引き継ぐ
const renameLayout = (file, from, to) => change(file, (all) => [...all].filter(([n]) => n !== to || from === to).map(([n, v]) => [n === from ? to : n, v]));
module.exports = { cleanLayout, readLayout, writeLayout, renameLayout };
