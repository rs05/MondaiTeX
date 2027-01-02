'use strict';
// プレビューを速くするしくみ。前置き（\documentclass から \begin{document} の手前まで）を読み終えた状態を、
// TeX のフォーマット（.fmt）として取っておき、2回目からはそれを読み込んで本文だけを組む。
// 結果が今までと少しでも変わりそうなときは使わない。作れないときも、今まで通り全部を組むだけでよい。
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { withoutComments } = require('./engine.js');

const KEEP = 10; // 取っておく数。1つ 2〜6MB
// 組む時刻や乱数、ファイルの有無で結果が変わるもの。取っておくと、古い結果のままになる
const RANDOM = /rand|rnd|lcg/i;
const MOVING = /\\(?:time|IfFileExists|InputIfFileExists|epTeXinputencoding)(?![A-Za-z@])/;
// documents にあるもののうち、名前だけで読み込まれることのあるもの（.sty など）。原稿が読み込む .tex は readDeps で調べる
const named = (f) => /\.code\.tex$/i.test(f) || !/\.(?:tex|pdf|png|jpe?g|eps|bak)$/i.test(f);

// 原稿を前置きと本文に分ける。本文は、行番号が変わらないように、前置きの行を % だけの行にしたもの
function splitSource(source) {
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const at = withoutComments(lines[i]).search(/\\begin\s*\{document\}/);
    if (at < 0) continue;
    if (!i && !at) return null;
    return {
      head: [...lines.slice(0, i), lines[i].slice(0, at)].join('\n'),
      body: [...Array(i).fill('%'), lines[i].slice(at), ...lines.slice(i + 1)].join('\n'),
    };
  }
  return null;
}

// ファイルが変わったかどうかを見分ける印
const mark = async (file) => { const s = await fsp.stat(file).catch(() => null); return s && s.isFile() ? `${s.size}:${s.mtimeMs}` : null; };

// 前置き・TeX・documents の .sty などが同じなら、同じ名前になる。日付も入れるのは、\today などを取っておかないため
async function formatKey({ start, head, text, engine, docs, texlive, now = new Date() }) {
  if (RANDOM.test(text) || MOVING.test(withoutComments(head))) return null;
  const own = [];
  for (const e of await fsp.readdir(docs, { withFileTypes: true })) {
    if (e.isFile() && named(e.name)) own.push([e.name, await mark(path.join(docs, e.name))]);
  }
  const tex = await Promise.all([['tlpkg', 'texlive.tlpdb'], ['texmf-var', 'web2c', 'euptex', `${engine}.fmt`]].map((p) => mark(path.join(texlive, ...p))));
  if (!tex[1]) return null;
  return crypto.createHash('sha256').update(JSON.stringify([engine, start, head, now.toDateString(), own.sort(), tex])).digest('hex').slice(0, 24);
}

// 取ってあれば、その場所（.fmt なし）。前置きが読み込んだファイルが変わっていたら使わない
async function findFormat(dir, key) {
  const base = path.join(dir, key);
  try {
    for (const [file, was] of JSON.parse(await fsp.readFile(`${base}.json`, 'utf8'))) if (await mark(file) !== was) return null;
    await fsp.utimes(`${base}.fmt`, new Date(), new Date()); // 最近使った印
    return base;
  } catch { return null; }
}
async function dropFormat(dir, key) {
  for (const x of ['.json', '.fmt']) await fsp.rm(path.join(dir, key + x), { force: true }).catch(() => {});
}

// run(引数, フォルダ) は TeX を動かす関数。作れたら true
async function makeFormat({ dir, key, start, head, engine, docs, texlive, run }) {
  const work = path.join(dir, 'new');
  await fsp.rm(work, { recursive: true, force: true });
  await fsp.mkdir(work, { recursive: true });
  const at = (f) => path.join(work, f);
  await fsp.writeFile(at('source.tex'), `${head}\n`);
  await fsp.writeFile(at('job.tex'), `${start}\\input{source.tex}\\MondaiDump\n`);
  const args = ['-ini', '-no-shell-escape', '-synctex=1', '-recorder', '-interaction=nonstopmode', '-file-line-error', '-kanji=utf8', '-jobname=job', `&${engine}`, 'job.tex'];
  const { code, timedOut } = await run(args, work);
  if (code !== 0 || timedOut) return false;
  const log = await fsp.readFile(at('job.log'), 'utf8').catch(() => '!');
  if (/^(?:!|(?:\.\/|[A-Za-z]:)?[^:\n]+\.\w+:\d+: |Overfull|Missing character|LaTeX Warning: (?:Reference|Citation))/m.test(log)) return false;
  const deps = await readDeps(await fsp.readFile(at('job.fls'), 'utf8').catch(() => ''), { work, docs, texlive });
  if (!deps || !await mark(at('job.fmt'))) return false;
  await dropFormat(dir, key);
  await fsp.rename(at('job.fmt'), path.join(dir, `${key}.fmt`));
  await fsp.writeFile(path.join(dir, `${key}.json`), JSON.stringify(deps));
  await fsp.rm(work, { recursive: true, force: true });
  await prune(dir);
  return true;
}

// 読み込んだファイルの記録から、TeX Live 以外のもの [場所, 大きさと日時] を取り出す。取っておけない前置きなら null
async function readDeps(fls, { work, docs, texlive }) {
  const under = (d, f) => f.toLowerCase().startsWith(d.toLowerCase() + path.sep);
  const deps = new Map();
  for (const m of fls.matchAll(/^(INPUT|OUTPUT) (.*?)\r?$/gm)) {
    const file = path.resolve(work, m[2]);
    const mine = under(work, file) && path.basename(file);
    if (m[1] === 'OUTPUT') { if (!/^job\.(?:log|fmt)$/.test(mine)) return null; continue; } // ファイルを書く前置き
    if (/^(?:job|source)\.tex$/.test(mine) || deps.has(file) || under(texlive, file)) continue;
    const now = mine ? null : await mark(file); // 画像の大きさなど、ここにだけあるものには頼らない
    if (!now) return null;
    if (under(docs, file) && MOVING.test(withoutComments(await fsp.readFile(file, 'utf8')))) return null;
    deps.set(file, now);
  }
  return deps.size ? [...deps] : null;
}

// 古いものから消す
async function prune(dir) {
  const all = [];
  for (const f of await fsp.readdir(dir)) if (f.endsWith('.fmt')) all.push([f.slice(0, -4), (await fsp.stat(path.join(dir, f))).mtimeMs]);
  for (const [key] of all.sort((a, b) => b[1] - a[1]).slice(KEEP)) await dropFormat(dir, key);
}

module.exports = { mark, splitSource, formatKey, findFormat, makeFormat, dropFormat, readDeps, KEEP };
