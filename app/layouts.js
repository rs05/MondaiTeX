'use strict';
// 教材ごとの並べ方（左右・上下・PDFだけ）と境目の位置を、config/layouts.json に覚える。
const fsp = require('node:fs/promises');
const path = require('node:path');

const MODES = ['side', 'stack', 'pdf'];
const SPLIT = (n) => typeof n === 'number' && n > 0 && n < 1;

// 正しい項目だけを取り出す。mode がなければ、まだ自分で選んでいない（用紙の向きで決める）。
function cleanLayout(v) {
  const out = {};
  if (v && MODES.includes(v.mode)) out.mode = v.mode;
  for (const k of ['side', 'stack']) if (v && SPLIT(v[k])) out[k] = Math.round(v[k] * 1000) / 1000;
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

// names（いまある教材）にないものは、ついでに消す。
let writing = Promise.resolve();
function writeLayout(file, name, value, names) {
  const run = writing.catch(() => {}).then(async () => {
    const all = await readAll(file);
    all.set(name, cleanLayout(value));
    const keep = [...all].filter(([n]) => n === name || names.includes(n));
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.saving`, JSON.stringify(Object.fromEntries(keep), null, 1));
    await fsp.rename(`${file}.saving`, file);
  });
  writing = run;
  return run;
}
module.exports = { cleanLayout, readLayout, writeLayout };
