'use strict';
// TeX に外部コマンドを実行させない代わりに、原稿が使う画像の大きさをアプリが先に調べて .xbb を置く。
const fsp = require('node:fs/promises');
const path = require('node:path');
const { decodeText } = require('./encoding.js');
const { withoutComments } = require('./engine.js');
const { inputs } = require('./texlog.js');

const IMAGE = /\.(png|jpe?g|pdf)$/i;
const cache = new Map(); // 画像のパス → { key, xbb }

async function walk(dir, rel = '', depth = 0) {
  const out = [];
  for (const e of await fsp.readdir(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.name.startsWith('.')) continue; // .history など
    if (e.isDirectory() && depth < 4) out.push(...await walk(dir, r, depth + 1));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

// 原稿と、そこから \input / \include されるファイル。はじめの1件が原稿そのもの。
// at は、そのファイルを読み込んでいる原稿の行（中のファイルがさらに読み込むときも、原稿の行）
async function sources(source, docs) {
  const out = [{ name: null, path: null, text: source, at: null }];
  const seen = new Set();
  const visit = async (text, from) => {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const rel of inputs(withoutComments(lines[i]))) {
        const file = path.resolve(docs, rel);
        if (seen.has(file) || !file.startsWith(docs + path.sep)) continue;
        seen.add(file);
        const buf = await fsp.readFile(file).catch(() => null);
        const sub = buf && decodeText(buf);
        if (!sub) continue;
        const at = from || i + 1;
        out.push({ name: rel, path: file.replace(/\\/g, '/'), text: sub.text, at });
        await visit(sub.text, at);
      }
    }
  };
  await visit(source, null);
  return out;
}

// extract(画像の絶対パス) は .xbb の中身（読めなければ null）を返す関数。
// text は \input 先も含めた原稿。
async function prepareImages({ text, docs, dir, extract }) {
  if (!/\\(?:includegraphics|pgfimage|pgfdeclareimage)/.test(text)) return;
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
// ---- 画面から貼り付け・ドロップされた画像 ----
// 送られてきた種類の申告は信じず、中身の先頭で判断する。
function sniffImage(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  return null;
}

// TeX で特別な意味を持つ文字や空白を除いた名前にする。使える名前がなければ日時にする。
function imageBase(name, now = new Date()) {
  const base = String(name || '').normalize('NFC').replace(/\.[^.]*$/, '')
    .replace(/[^A-Za-z0-9ぁ-んァ-ヶー一-龠々-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (base && !/^(image|con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) return base;
  const p = (n) => String(n).padStart(2, '0');
  return `gazou-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

// documents/images に、既存のファイルを上書きしない名前で保存する。読めない画像は残さず null を返す。
async function storeImage({ buf, name, docs, extract }) {
  const ext = sniffImage(buf);
  if (!ext) return null;
  const dir = path.join(docs, 'images');
  await fsp.mkdir(dir, { recursive: true });
  const base = imageBase(name);
  for (let i = 1; i < 1000; i++) {
    const file = `${base}${i > 1 ? `-${i}` : ''}.${ext}`;
    const full = path.join(dir, file);
    try {
      await fsp.writeFile(full, buf, { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    if (await extract(full) === null) { await fsp.rm(full, { force: true }); return null; }
    return `images/${file}`;
  }
  throw new Error('空いているファイル名がありません');
}
module.exports = { sources, prepareImages, storeImage, sniffImage, imageBase };
