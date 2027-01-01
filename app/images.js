'use strict';
// TeX に外部コマンドを実行させない代わりに、原稿が使う画像の大きさをアプリが先に調べて .xbb を置く。
const fsp = require('node:fs/promises');
const path = require('node:path');
const { decodeText } = require('./encoding.js');

const IMAGE = /\.(png|jpe?g|pdf)$/i;
const cache = new Map(); // 画像のパス → { key, xbb }

async function walk(dir, rel = '', depth = 0) {
  const out = [];
  for (const e of await fsp.readdir(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory() && depth < 4) out.push(...await walk(dir, r, depth + 1));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

// 原稿と、そこから \input / \include されるファイルの中身をつなげる。
async function allSource(source, docs, seen = new Set()) {
  let text = source;
  for (const m of source.matchAll(/\\(?:input|include)\s*\{([^}]+)\}/g)) {
    const rel = m[1].trim().replace(/(\.tex)?$/, '.tex');
    const file = path.resolve(docs, rel);
    if (seen.has(file) || !file.startsWith(docs + path.sep)) continue;
    seen.add(file);
    const buf = await fsp.readFile(file).catch(() => null);
    const sub = buf && decodeText(buf);
    if (sub) text += `\n${await allSource(sub.text, docs, seen)}`;
  }
  return text;
}

// extract(画像の絶対パス) は .xbb の中身（読めなければ null）を返す関数。
async function prepareImages({ source, docs, dir, extract }) {
  if (!/\\(?:includegraphics|input|include|pgfimage|pgfdeclareimage)/.test(source)) return;
  const text = await allSource(source, docs);
  for (const rel of await walk(docs)) {
    if (!IMAGE.test(rel) || !text.includes(path.posix.basename(rel).replace(IMAGE, ''))) continue;
    const file = path.join(docs, rel);
    const st = await fsp.stat(file);
    const key = `${st.size}:${st.mtimeMs}`;
    let hit = cache.get(file);
    if (!hit || hit.key !== key) {
      hit = { key, xbb: await extract(file) };
      cache.set(file, hit);
    }
    const out = path.join(dir, `${rel}.xbb`);
    if (hit.xbb === null) { await fsp.rm(out, { force: true }); continue; }
    await fsp.mkdir(path.dirname(out), { recursive: true });
    await fsp.writeFile(out, hit.xbb);
  }
}
module.exports = { prepareImages };
