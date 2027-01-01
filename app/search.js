'use strict';
// 教材の名前と本文から探す。全角と半角、大文字と小文字は区別しない。
const fsp = require('node:fs/promises');
const path = require('node:path');
const { decodeText } = require('./encoding.js');

const plain = (s) => s.normalize('NFKC').toLowerCase();
const wordsOf = (q) => plain(q).split(/\s+/).filter(Boolean);
const cache = new Map(); // ファイル → { key, lines }

async function linesOf(file) {
  const st = await fsp.stat(file);
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = cache.get(file);
  if (hit && hit.key === key) return hit.lines;
  const r = decodeText(await fsp.readFile(file));
  const lines = r ? r.text.split(/\r?\n/) : [];
  cache.set(file, { key, lines });
  return lines;
}

// 長い行は、見つかった語のまわりだけにする
function cut(line, word) {
  const s = line.trim();
  if (s.length <= 60) return s;
  const at = Math.max(0, plain(s).indexOf(word) - 15);
  return `${at ? '…' : ''}${s.slice(at, at + 56)}${at + 56 < s.length ? '…' : ''}`;
}

// 空白で区切った語を、名前か本文にすべて含むもの。hits は本文で見つかった行（3つまで）
function findIn(name, lines, words) {
  const title = plain(name);
  const body = lines.map(plain);
  if (!words.length || !words.every((w) => title.includes(w) || body.some((l) => l.includes(w)))) return null;
  const hits = [];
  // 名前にない語を優先して、語ごとに見つかった行を拾う
  for (const w of [...words].sort((a, b) => title.includes(a) - title.includes(b))) {
    for (let i = 0; i < body.length && hits.length < 3; i++) {
      if (body[i].includes(w) && !hits.some((h) => h.line === i + 1)) hits.push({ line: i + 1, text: cut(lines[i], w) });
    }
  }
  return { name, hits: hits.sort((a, b) => a.line - b.line) };
}

async function search(docs, names, q) {
  const words = wordsOf(String(q).slice(0, 200));
  const out = [];
  for (const name of names) {
    const lines = await linesOf(path.join(docs, `${name}.tex`)).catch(() => []);
    const r = findIn(name, lines, words);
    if (r) out.push(r);
  }
  return out;
}
module.exports = { search, findIn, wordsOf, plain };
