'use strict';
// 共有フォルダの教材を読む。ここから共有フォルダへ書き込むことは、いっさいしない。
const fsp = require('node:fs/promises');
const path = require('node:path');
const { decodeText } = require('./encoding.js');
const { blank } = require('./outline.mjs');

const LIMIT_MS = Number(process.env.MONDAITEX_SHARED_MS) || 15000;
const MOST = { depth: 5, dirs: 400, docs: 1000, files: 200, bytes: 40 * 1024 * 1024 };

class SharedError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// 貼り付けた文字を、フォルダの場所に直す。\\サーバー\共有 か Z:\… でなければ null
function cleanPath(given) {
  const s = String(given ?? '').trim().replace(/^"(.*)"$/, '$1').trim().replace(/\//g, '\\');
  if (!s || s.length > 400 || /[<>|?*"\u0000-\u001f]/.test(s) || /^\\\\[.?]/.test(s)) return null;
  if (!/^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+)/i.test(s) || s.slice(2).includes(':')) return null;
  const full = path.win32.normalize(s);
  return /^[a-z]:\\$/i.test(full) ? full : full.replace(/\\+$/, '');
}
const inside = (root, file) => { const r = path.relative(root, file); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

function explain(e) {
  if (e instanceof SharedError) return e;
  if (['ENOENT', 'ENOTDIR'].includes(e.code)) return new SharedError(404, '共有フォルダが見つかりません。場所が合っているか、学校のネットワークにつながっているか確かめてください。');
  if (['EPERM', 'EACCES'].includes(e.code)) return new SharedError(403, '共有フォルダを見る権限がありません。エクスプローラーで開けるか確かめてください。');
  return new SharedError(502, `共有フォルダを読めませんでした（${e.code || e.message}）。エクスプローラーで開けるか確かめてください。`);
}
const silent = () => new SharedError(504, '共有フォルダから返事がありません。学校のネットワークにつながっているか確かめて、しばらくしてから試してください。');

// つながらない場所の読み取りは途中で止められない。ほかの作業を巻きこまないよう、いつも1つずつにする。
let last = Promise.resolve();
let stuck = false;
function once(job) {
  if (stuck) return Promise.reject(silent());
  const work = last.then(job);
  last = work.catch(() => {});
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => { stuck = true; last.then(() => { stuck = false; }); reject(silent()); }, LIMIT_MS);
  });
  return Promise.race([work, limit]).catch((e) => { throw explain(e); }).finally(() => clearTimeout(timer));
}

// 教材の一覧。[{ file 共有フォルダからの場所, name, folder, mtime }]。多すぎるときは途中までで、more が true
async function walk(root) {
  const docs = [];
  const queue = [['', 0]];
  const start = Date.now();
  let more = false;
  for (let n = 0; queue.length; n++) {
    if (n >= MOST.dirs || docs.length >= MOST.docs || Date.now() - start > LIMIT_MS * 0.7) { more = true; break; }
    const [rel, depth] = queue.shift();
    let list;
    try { list = await fsp.readdir(path.join(root, rel), { withFileTypes: true }); } catch (e) { if (rel) continue; throw e; }
    const names = new Set(list.map((e) => e.name.toLowerCase()));
    const app = names.has('start.bat') && names.has('app'); // ほかの先生の MondaiTeX そのもの。教材だけを見る
    for (const e of list.sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }))) {
      if (/^[.~$]/.test(e.name) || (app && e.name !== 'documents')) continue;
      const at = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < MOST.depth) queue.push([at, depth + 1]); else more = true; continue; }
      if (!e.isFile() || !/\.tex$/i.test(e.name)) continue;
      const st = await fsp.stat(path.join(root, at)).catch(() => null);
      if (st) docs.push({ file: at, name: e.name.slice(0, -4), folder: rel, mtime: st.mtimeMs });
      if (docs.length >= MOST.docs) { more = true; break; }
    }
  }
  return { docs: docs.sort((a, b) => b.mtime - a.mtime), more };
}

// 原稿が読み込むもの。[{ kind, name, from, to }]（from〜to は名前だけの範囲）
function refsOf(text) {
  const code = blank(text);
  const out = [];
  for (const m of code.matchAll(/\\(includegraphics\*?|input|include|usepackage|RequirePackage|documentclass|LoadClass)(?![a-zA-Z@])\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g)) {
    const kind = /^incl.*graphics/.test(m[1]) ? 'image' : /^in/.test(m[1]) ? 'tex' : /^(?:documentclass|LoadClass)$/.test(m[1]) ? 'cls' : 'sty';
    let from = m.index + m[0].length - 1 - m[2].length;
    for (const part of kind === 'sty' ? m[2].split(',') : [m[2]]) {
      const name = part.trim();
      const lead = part.length - part.trimStart().length;
      if (name && !/[\\#]/.test(name)) out.push({ kind, name, from: from + lead, to: from + lead + name.length });
      from += part.length + 1;
    }
  }
  const dirs = [...code.matchAll(/\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}/g)].flatMap((m) => [...m[1].matchAll(/\{([^{}]*)\}/g)].map((d) => d[1].trim()));
  return { refs: out, dirs };
}
const ENDINGS = { image: ['', '.pdf', '.png', '.jpg', '.jpeg', '.PDF', '.PNG', '.JPG'], tex: ['.tex', ''], sty: ['.sty'], cls: ['.cls'] };
const ALLOWED = { image: /\.(?:pdf|png|jpe?g)$/i, tex: /\.tex$/i, sty: /\.sty$/i, cls: /\.cls$/i };

// 教材と、いっしょに要るファイルを読む。
// → { text, files: [{ at 教材からの場所, buf, text }], uses: [{ in: 使っているファイル（nullは教材）, from, to, at, kind }], missing }
async function gather(root, file, own = []) {
  const main = typeof file === 'string' && /\.tex$/i.test(file) ? path.resolve(root, file) : null;
  if (!main || !inside(root, main)) throw new SharedError(404, 'その教材は見つかりません。');
  const base = path.dirname(main);
  const read = async (full) => {
    const st = await fsp.stat(full);
    if (!st.isFile()) return null;
    if (st.size > MOST.bytes) throw new SharedError(413, `「${path.basename(full)}」が大きすぎます。`);
    return fsp.readFile(full);
  };
  const buf = await read(main).catch((e) => { throw e.code === 'ENOENT' ? new SharedError(404, 'その教材は、もう共有フォルダにありません。') : e; });
  const first = buf && decodeText(buf);
  if (!first) throw new SharedError(422, 'この教材は、文字コードを判別できないので読めません。');
  const out = { text: first.text, files: [], uses: [], missing: [] };
  const seen = new Map(); // 場所 → at
  let size = buf.length;
  const visit = async (text, from, dirs) => {
    const { refs, dirs: here } = refsOf(text);
    const places = [...dirs, ...here];
    for (const r of refs) {
      if ((r.kind === 'sty' || r.kind === 'cls') && own.includes(`${r.name}.${r.kind}`)) continue; // アプリが持っているもの
      let found = null;
      for (const d of r.kind === 'image' ? ['', ...places] : ['']) {
        for (const end of ENDINGS[r.kind]) {
          const full = path.resolve(base, d, r.name + end);
          if (found || !ALLOWED[r.kind].test(full) || !inside(root, full) || full === main) continue;
          if (seen.has(full)) { found = full; continue; }
          const data = await read(full).catch((e) => { if (e instanceof SharedError) throw e; return null; });
          if (!data) continue;
          size += data.length;
          if (seen.size >= MOST.files || size > 3 * MOST.bytes) throw new SharedError(413, 'この教材が使うファイルが多すぎるか、大きすぎます。エクスプローラーで写してください。');
          const rel = path.relative(base, full).replace(/\\/g, '/');
          const at = rel.startsWith('..') || path.isAbsolute(rel) ? `${r.kind === 'image' ? 'images/' : ''}${path.basename(full)}` : rel;
          seen.set(full, at);
          const sub = r.kind === 'image' ? null : decodeText(data);
          out.files.push({ at, buf: data, text: sub ? sub.text : null, full });
          if (sub) await visit(sub.text, at, places);
          found = full;
        }
      }
      if (found) out.uses.push({ in: from, from: r.from, to: r.to, name: r.name, at: seen.get(found), kind: r.kind });
      else if (r.kind === 'image' || r.kind === 'tex') out.missing.push(r.name); // .sty や .cls は TeX Live のもの
    }
  };
  await visit(first.text, null, []);
  out.missing = [...new Set(out.missing)];
  return out;
}

// 集めたものを docs に置く。中身の違う同じ名前のファイルがあれば別の名前にして、原稿の中も合わせる。
// → { text 教材の原稿, made: [置いた場所], renamed: [[元, 新]] }
async function place({ text, files, uses }, docs) {
  const names = new Map(); // at → 置く場所
  const taken = new Set();
  const todo = [];
  const rewrite = (src, owner) => {
    let out = src;
    for (const u of uses.filter((v) => v.in === owner).sort((a, b) => b.from - a.from)) {
      const to = names.get(u.at);
      if (!to || (to === u.at && !u.name.includes('..'))) continue;
      const bare = u.kind !== 'image' && !(u.kind === 'tex' && /\.tex$/i.test(u.name)) ? to.replace(/\.\w+$/, '') : to;
      out = out.slice(0, u.from) + bare + out.slice(u.to);
    }
    return out;
  };
  // 読み込まれる側から順に決める。中の名前を変えたら、読み込む側の中身も変わる
  const order = [];
  const visited = new Set();
  const visit = (f) => {
    if (visited.has(f)) return;
    visited.add(f);
    for (const u of uses) if (u.in === f.at) visit(files.find((g) => g.at === u.at));
    order.push(f);
  };
  files.forEach(visit);
  for (const f of order) {
    const { dir, name, ext } = path.posix.parse(f.at);
    const changed = f.text === null ? null : rewrite(f.text, f.at);
    const data = changed === null ? f.buf : Buffer.from(changed);
    for (let i = 1; ; i++) {
      const at = path.posix.join(dir, `${name}${i > 1 ? `-${i}` : ''}${ext}`);
      if (taken.has(at.toLowerCase())) continue;
      const there = await fsp.readFile(path.join(docs, at)).catch((e) => { if (['ENOENT', 'ENOTDIR'].includes(e.code)) return null; throw e; });
      if (there && !there.equals(data) && !(changed === f.text && there.equals(f.buf))) continue; // 中身の違う同じ名前
      taken.add(at.toLowerCase());
      names.set(f.at, at);
      if (!there) todo.push([at, data]);
      break;
    }
  }
  const made = [];
  try {
    for (const [at, data] of todo) {
      const full = path.join(docs, at);
      await fsp.mkdir(path.dirname(full), { recursive: true });
      await fsp.writeFile(full, data, { flag: 'wx' });
      made.push(at);
    }
  } catch (e) {
    for (const at of made) await fsp.rm(path.join(docs, at), { force: true });
    throw e;
  }
  return { text: rewrite(text, null), made, renamed: [...names].filter(([a, b]) => a !== b) };
}

module.exports = {
  SharedError, cleanPath, inside, refsOf, place,
  check: (root) => once(async () => { const st = await fsp.stat(root); if (!st.isDirectory()) throw new SharedError(400, 'それはファイルの場所です。フォルダの場所を入れてください。'); }),
  list: (root) => once(() => walk(root)),
  take: (root, file, own) => once(() => gather(root, file, own)),
};
