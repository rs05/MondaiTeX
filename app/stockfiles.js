'use strict';
// 問題のストックの置き場所。documents/stock/番号.tex（中身の形は stock.mjs）
const fsp = require('node:fs/promises');
const path = require('node:path');
const { decodeText } = require('./encoding.js');
const { formatStock, parseStock } = require('./stock.mjs');

const ID = /^[\w-]{1,80}$/;
const cache = new Map(); // ファイル → { key, item }
const dirOf = (docs) => path.join(docs, 'stock');
const fileOf = (docs, id) => (ID.test(id) ? path.join(dirOf(docs), `${id}.tex`) : null);

async function read(file) {
  const st = await fsp.stat(file);
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = cache.get(file);
  if (hit && hit.key === key) return hit.item;
  const r = decodeText(await fsp.readFile(file));
  if (!r) return null;
  const item = { ...parseStock(r.text), id: path.basename(file, '.tex'), mtime: st.mtimeMs };
  cache.set(file, { key, item });
  return item;
}
async function listStock(docs) {
  const files = await fsp.readdir(dirOf(docs)).catch((e) => { if (e.code !== 'ENOENT') throw e; return []; });
  const out = [];
  for (const f of files) if (f.endsWith('.tex') && fileOf(docs, f.slice(0, -4))) out.push(await read(path.join(dirOf(docs), f)).catch(() => null));
  return out.filter(Boolean).sort((a, b) => b.mtime - a.mtime);
}

// 正しい項目だけを取り出す。本文がなければ null
function clean(v) {
  const text = (k, max) => (typeof v[k] === 'string' ? v[k].slice(0, max) : '');
  const tags = Array.isArray(v.tags) ? v.tags.filter((t) => typeof t === 'string').join(' ') : '';
  return v && text('body', 200000).trim() ? { title: text('title', 120), unit: text('unit', 120), tags: [tags], from: text('from', 120), date: text('date', 20), preamble: text('preamble', 50000), body: text('body', 200000) } : null;
}
// id がなければ新しく作る
async function saveStock(docs, v, id, newId) {
  const s = clean(v || {});
  if (!s) return null;
  await fsp.mkdir(dirOf(docs), { recursive: true });
  const file = fileOf(docs, id || newId());
  if (!file) return null;
  if (id) await fsp.access(file);
  await fsp.writeFile(`${file}.saving`, formatStock(s));
  await fsp.rename(`${file}.saving`, file);
  return read(file);
}
module.exports = { listStock, saveStock, fileOf };
