'use strict';
// MondaiTeX のローカルサーバー。Node.js の標準機能だけで動く（npm install 不要）。
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { ROOT, TEXLIVE, TEXBIN, texEnv, texInputs } = require('./setup/env.js');
const { pickEngine, jobStart } = require('./engine.js');
const { mark, splitSource, formatKey, findFormat, makeFormat, dropFormat } = require('./format.js');
const { pageMarks } = require('./pages.js');
const { parseLog, findWarnings } = require('./texlog.js');
const { decodeText, LABELS } = require('./encoding.js');
const { readSync } = require('./synctex.js');
const { keepVersion, listVersions, readVersion } = require('./history.js');
const { readLayout, writeLayout, renameLayout } = require('./layouts.js');
const { newId, toTrash, listTrash, readInfo, fromTrash, eraseTrash, moveHistory } = require('./trash.js');
const { search } = require('./search.js');
const { listStock, saveStock, fileOf } = require('./stockfiles.js');
const { stockPage } = require('./stock.mjs');
const { readSettings, writeSettings } = require('./settings.js');
const { shortcutState, makeShortcut } = require('./shortcut.js');
const { sources, prepareImages, storeImage } = require('./images.js');
const { makeSheet } = require('./sheet.mjs');
const { inspect, partnersOf } = require('./check.mjs');
const shared = require('./shared.js');
const { PAPERS, fitTo, scaleTex } = require('./paper.mjs');

const DOCS = path.join(ROOT, 'documents');
const LAYOUTS = path.join(ROOT, 'config', 'layouts.json');
const SETTINGS = path.join(ROOT, 'config', 'settings.json');
const WORK = path.join(ROOT, 'work', 'compile');
const FORMATS = path.join(WORK, 'format');
const STATE = path.join(ROOT, 'work', 'server.json');
const PUBLIC = path.join(__dirname, 'public');
const TEMPLATES = path.join(__dirname, 'templates');
const LIMIT_MS = Number(process.env.MONDAITEX_LIMIT_MS) || 30000;
// 作るPDFの種類。sheet は、考査の原稿から作る解答用紙
const VARIANTS = {
  mondai: { label: '問題', ban: 'mondai' },
  kaitou: { label: '解答', ban: 'kaitou' },
  youshi: { label: '解答用紙', ban: 'mondai', sheet: true },
  'youshi-kaitou': { label: '解答用紙_解答', ban: 'kaitou', sheet: true },
};
const TOKEN = crypto.randomBytes(24).toString('hex');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.ico': 'image/x-icon' };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---- 教材 ----
function docPath(name, ext = '.tex') {
  const ok = typeof name === 'string' && name.length > 0 && name.length <= 80
    && !/[\\/:*?"<>|\u0000-\u001f]/.test(name) && !/^[. ]|[. ]$/.test(name)
    && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
  if (!ok) throw new HttpError(400, 'その名前は使えません。\\ / : * ? " < > | を含まない、80文字までの名前にしてください。');
  return path.join(DOCS, name + ext);
}
const revOf = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

async function readDoc(name) {
  let buf;
  try {
    buf = await fsp.readFile(docPath(name));
  } catch (e) {
    if (e.code === 'ENOENT') throw new HttpError(404, 'その教材は見つかりません。');
    throw e;
  }
  const r = decodeText(buf);
  if (!r) throw new HttpError(422, `「${name}」は文字コードを判別できないので開いていません。ファイルは変更していません。メモ帳などで UTF-8 で保存し直してください。`);
  return { ...r, buf };
}

async function writeDoc(name, text) {
  const file = docPath(name);
  const tmp = `${file}.saving`;
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, file);
}

// 古い文字コードの教材は、元のファイルを別名で残してから UTF-8 に変換する。控えを残せなければ変換しない。
async function keepOriginal(name, buf, label) {
  for (let i = 1; i < 100; i++) {
    const file = docPath(name, `.tex.${label}${i > 1 ? `-${i}` : ''}.bak`);
    try {
      await fsp.writeFile(file, buf, { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (!buf.equals(await fsp.readFile(file))) continue;
    }
    return path.basename(file);
  }
  throw new HttpError(409, '元のファイルの控えを作れないので、開いていません。');
}

const opening = new Map(); // 同じ教材を同時に変換しない
function openDoc(name) {
  const run = (opening.get(name) || Promise.resolve()).catch(() => {}).then(async () => {
    const { text, encoding, buf } = await readDoc(name);
    const out = { name, source: text, rev: revOf(text), layout: await readLayout(LAYOUTS, name) };
    if (encoding !== 'utf-8') {
      const backup = await keepOriginal(name, buf, LABELS[encoding]);
      await writeDoc(name, text);
      out.converted = { from: LABELS[encoding], backup };
    }
    return out;
  });
  opening.set(name, run);
  return run.finally(() => { if (opening.get(name) === run) opening.delete(name); });
}

async function listDocs() {
  const out = [];
  for (const f of await fsp.readdir(DOCS)) {
    if (!f.endsWith('.tex')) continue;
    out.push({ name: f.slice(0, -4), mtime: (await fsp.stat(path.join(DOCS, f))).mtimeMs });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

// from があれば、その教材の複製を作る。sheet もあれば、その教材の解答用紙を作る。
async function createDoc({ name, template, from, sheet }) {
  if (from !== undefined) {
    const { text } = await readDoc(from);
    const made = sheet ? makeSheet(text, from) : { text };
    if (made.errors) throw new HttpError(422, `${made.errors[0].message}。${made.errors[0].fix}`);
    return addDoc(name, made.text);
  }
  const list = JSON.parse(await fsp.readFile(path.join(TEMPLATES, 'templates.json'), 'utf8'));
  if (!list.some((t) => t.id === template)) throw new HttpError(400, 'テンプレートが見つかりません。');
  return addDoc(name, await fsp.readFile(path.join(TEMPLATES, template + '.tex'), 'utf8'));
}
async function addDoc(name, src) {
  try {
    await fsp.writeFile(docPath(name), src, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') throw new HttpError(409, '同じ名前の教材がすでにあります。別の名前にしてください。');
    throw e;
  }
  return { name };
}

async function saveDoc(name, { source, rev }) {
  if (typeof source !== 'string') throw new HttpError(400, '内容がありません。');
  const disk = await readDoc(name);
  const cur = revOf(disk.text);
  const next = revOf(source);
  if (cur === next) return { rev: next };
  if (rev !== cur || disk.encoding !== 'utf-8') throw new HttpError(409, 'この教材は別の画面か別のソフトで変更されています。上書きを避けるため保存していません。');
  // 履歴を残せなくても、保存は止めない。
  let historyFailed = false;
  try {
    const { mtimeMs } = await fsp.stat(docPath(name));
    await keepVersion(DOCS, name, { buf: disk.buf, time: mtimeMs, rev: cur });
  } catch (e) {
    console.error(e);
    historyFailed = true;
  }
  await writeDoc(name, source);
  return { rev: next, historyFailed };
}

const IN_USE = ['EBUSY', 'EPERM', 'EACCES'];
const inUse = (e) => (IN_USE.includes(e.code) ? new HttpError(409, 'ほかのソフトで開いているため、動かせません。閉じてから、もう一度試してください。') : e);
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase(); // Windows のファイル名は大文字と小文字を区別しない

// 名前を変える。履歴と並べ方も引き継ぐ。
async function renameDoc(name, to) {
  const from = docPath(name);
  const dest = docPath(to);
  const names = (await listDocs()).map((d) => d.name);
  if (!names.includes(name)) throw new HttpError(404, 'その教材は見つかりません。');
  if (to === name) return { name };
  if (names.some((n) => sameName(n, to) && n !== name)) throw new HttpError(409, '同じ名前の教材がすでにあります。別の名前にしてください。');
  const { mtime, atime } = await fsp.stat(from);
  await fsp.rename(from, dest).catch((e) => { throw inUse(e); });
  await fsp.utimes(dest, atime, mtime);
  if (sameName(name, to)) await fsp.rename(path.join(DOCS, '.history', name), path.join(DOCS, '.history', to)).catch(() => {});
  else await moveHistory(path.join(DOCS, '.history', name), path.join(DOCS, '.history', to));
  await renameLayout(LAYOUTS, name, to);
  return { name: to };
}

async function trashDoc(name) {
  const file = docPath(name);
  if (!(await listDocs()).some((d) => d.name === name)) throw new HttpError(404, 'その教材は見つかりません。');
  const layout = await readLayout(LAYOUTS, name);
  return { id: await toTrash(DOCS, file, { kind: 'doc', name, layout }).catch((e) => { throw inUse(e); }) };
}
// ---- 問題のストック ----
async function keepStock(body, id) {
  const item = await saveStock(DOCS, body, id, newId).catch((e) => { throw e.code === 'ENOENT' ? new HttpError(404, 'その問題は見つかりません。') : inUse(e); });
  if (!item) throw new HttpError(400, 'ストックに入れる中身がありません。');
  return item;
}
async function trashStock(id) {
  const item = (await listStock(DOCS)).find((s) => s.id === id);
  if (!item) throw new HttpError(404, 'その問題は見つかりません。');
  return { id: await toTrash(DOCS, fileOf(DOCS, id), { kind: 'stock', name: item.title || '（題名なし）' }).catch((e) => { throw inUse(e); }) };
}
async function restoreStock(info) {
  const file = fileOf(DOCS, path.basename(info.file, '.tex'));
  if (!file) throw new HttpError(404, 'ゴミ箱に見つかりません。');
  await fromTrash(DOCS, info, file).catch((e) => { throw e.code === 'EEXIST' ? new HttpError(409, '同じ問題がすでにストックにあります。') : inUse(e); });
  return { name: info.name };
}

// 元の名前が使われていれば「名前 (2)」のようにして戻す。
async function restoreTrash(id) {
  const info = await readInfo(DOCS, id);
  if (!info) throw new HttpError(404, 'ゴミ箱に見つかりません。');
  if (info.kind === 'stock') return restoreStock(info);
  for (let i = 1; i < 100; i++) {
    const name = i === 1 ? info.name : `${info.name.slice(0, 74)} (${i})`;
    try {
      await fromTrash(DOCS, info, docPath(name));
    } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw inUse(e);
    }
    await writeLayout(LAYOUTS, name, info.layout, (await listDocs()).map((d) => d.name));
    return { name };
  }
  throw new HttpError(409, '同じ名前の教材がたくさんあるので、戻せません。');
}

async function saveLayout(name, layout) {
  docPath(name);
  const names = (await listDocs()).map((d) => d.name);
  if (!names.includes(name)) throw new HttpError(404, 'その教材は見つかりません。');
  await writeLayout(LAYOUTS, name, layout, names);
  return { ok: true };
}

async function version(name, id) {
  docPath(name);
  if (!id) return listVersions(DOCS, name);
  const buf = await readVersion(DOCS, name, id);
  const r = buf && decodeText(buf);
  if (!r) throw new HttpError(404, 'その版は見つかりません。');
  return { source: r.text };
}

// ---- 共有フォルダ ----
const ownStyles = () => fs.readdirSync(path.join(__dirname, 'tex')); // アプリの .sty は、共有フォルダのものと取りかえない
async function sharedRoot() {
  const { shared: root } = await readSettings(SETTINGS);
  if (!root) throw new HttpError(409, '共有フォルダが決まっていません。');
  return root;
}
async function listShared() {
  const { shared: root } = await readSettings(SETTINGS);
  return root ? { path: root, ...await shared.list(root) } : { path: '', docs: [], more: false };
}
async function setShared({ path: given }) {
  let root = '';
  if (String(given ?? '').trim()) {
    root = shared.cleanPath(given);
    if (!root) throw new HttpError(400, 'フォルダの場所として読めません。「\\\\サーバー名\\フォルダ」か「Z:\\フォルダ」の形で入れてください。');
    if (shared.inside(ROOT, root)) throw new HttpError(400, 'それは、いま使っている MondaiTeX の中のフォルダです。ほかの先生と共有しているフォルダを選んでください。');
    await shared.check(root);
  }
  await writeSettings(SETTINGS, { shared: root });
  return listShared();
}
// 複製する前の見本。作業用のフォルダに写して組む
async function viewShared({ file, variant }) {
  if (!['mondai', 'kaitou'].includes(variant)) throw new HttpError(400, '依頼の形式が正しくありません。');
  const got = await shared.take(await sharedRoot(), file, ownStyles());
  const docs = path.join(WORK, 'shared');
  const r = await enqueue('aside', async () => {
    await fsp.rm(docs, { recursive: true, force: true });
    await fsp.mkdir(docs, { recursive: true });
    const { text } = await shared.place(got, docs);
    for (const v of ['mondai', 'kaitou']) await fsp.rm(path.join(workDir('\0shared', v), 'job.aux'), { force: true }); // 前に見た教材の配点を引き継がない
    return compile({ name: '\0shared', source: text, variant, full: false, docs });
  });
  return r.superseded ? r : { pdf: r.pdf && r.pdf.toString('base64'), errors: r.errors, missing: got.missing };
}
async function copyShared({ file, name }) {
  const dest = docPath(name);
  if ((await listDocs()).some((d) => sameName(d.name, name)) || fs.existsSync(dest)) throw new HttpError(409, '同じ名前の教材がすでにあります。別の名前にしてください。');
  const got = await shared.take(await sharedRoot(), file, ownStyles());
  const { text, made, renamed } = await shared.place(got, DOCS);
  try { await addDoc(name, text); } catch (e) {
    for (const f of made) await fsp.rm(path.join(DOCS, f), { force: true });
    throw e;
  }
  return { name, made, renamed, missing: got.missing };
}

// ---- 組版 ----
// 常に1件ずつ。編集中のプレビュー（preview）と、窓の中の見本（aside）は、それぞれ最新の1件だけを待たせ、古いものは捨てる。
// 前置きを取っておく準備（ready）は、ほかに待つものがないときだけ。途中で次の依頼が来たら、やめてゆずる。
// 同じ前置きでゆずるのは1度だけ。続けて打っているあいだ、いつまでも準備ができないことのないように。
// まだ開いていない教材の準備（ahead）は、しばらく依頼がないときだけ進め、いつでもゆずる。
let busy = false;
let readying = null; // { key, stop, ahead }
let yielded = null;
let ahead = []; // [{ name, variant }]
let calledAt = 0; // 最後に依頼が来た時刻
const QUIET_MS = 3000;
const waiting = { preview: null, aside: null, ready: null };
const waitingPrint = [];
let child = null;

// of は、プレビューする教材 { name, variant }。ちょうどその準備をしているときは、終わるのを待つほうが速い
function enqueue(kind, job, of = {}) {
  return new Promise((resolve, reject) => {
    const item = { job, resolve, reject };
    if (kind !== 'ready') calledAt = Date.now();
    if (kind === 'print') waitingPrint.push(item);
    else {
      if (waiting[kind]) waiting[kind].resolve({ superseded: true });
      waiting[kind] = item;
    }
    const a = readying && readying.ahead;
    if (kind !== 'ready' && readying && !readying.stop && (a ? a.name !== of.name || a.variant !== of.variant : yielded !== readying.key)) {
      if (!a) yielded = readying.key;
      readying.stop = true;
      if (child) killTree(child);
    }
    pump();
  });
}
async function pump() {
  if (busy) return;
  const next = () => {
    for (const kind of ['aside', 'preview', 'ready']) if (waiting[kind]) { const item = waiting[kind]; waiting[kind] = null; return item; }
    return null;
  };
  const item = waitingPrint.shift() || next() || nextAhead();
  if (!item) return;
  busy = true;
  try { item.resolve(await item.job()); } catch (e) { item.reject(e); } finally { busy = false; pump(); }
}

// 最近使った教材の前置きを、開かれる前に準備しておく。1日に1度だけ（format.js の印は日付で変わる）
const AHEAD = 3;
let aheadDay = '';
async function lookAhead() {
  const day = new Date().toDateString();
  if (aheadDay === day) return;
  aheadDay = day;
  const recent = (await listDocs()).slice(0, AHEAD);
  ahead = ['mondai', 'kaitou'].flatMap((variant) => recent.map(({ name }) => ({ name, variant })));
  pump();
}
let aheadTimer = null;
function nextAhead() {
  if (!ahead.length) return null;
  const wait = calledAt + QUIET_MS - Date.now();
  clearTimeout(aheadTimer);
  if (wait > 0) { aheadTimer = setTimeout(pump, wait); return null; }
  const of = ahead.shift();
  return { job: () => readyAhead(of), resolve() {}, reject() {} };
}
async function readyAhead(of) {
  const { text: source } = await readDoc(of.name);
  const p = await parts({ source, ban: VARIANTS[of.variant].ban, docs: DOCS });
  if (!p.key || noFormat.has(p.key) || await findFormat(FORMATS, p.key)) return;
  const called = waitingPrint.length || waiting.aside || waiting.preview; // 調べているあいだに依頼が来た
  if (called || !await ready({ key: p.key, start: p.start, head: p.cut.head, engine: p.engine }, of)) ahead.unshift(of);
}

// low なら、ほかのソフトのじゃまをしないように優先度を下げる
function tex(exe, args, cwd, deadline, docs = DOCS, low = false) {
  return new Promise((resolve, reject) => {
    const p = spawn(path.join(TEXBIN, exe), args, {
      cwd, windowsHide: true, stdio: 'ignore',
      env: texEnv({ TEXINPUTS: texInputs(docs) }),
    });
    child = p;
    if (low) try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(p); }, Math.max(1, deadline - Date.now()));
    p.on('error', (e) => { clearTimeout(timer); child = null; reject(e); });
    p.on('close', (code) => { clearTimeout(timer); child = null; resolve({ code, timedOut }); });
  });
}
function killTree(p) {
  spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
    .on('error', () => p.kill());
}

function extractSize(file) {
  return new Promise((resolve) => {
    execFile(path.join(TEXBIN, 'extractbb.exe'), ['-q', '-x', '-O', file], { windowsHide: true, timeout: 10000, env: texEnv() },
      (err, stdout) => resolve(!err && stdout.includes('%%BoundingBox') ? stdout : null));
  });
}

// 前置きを読み終えた状態を取っておき、次のプレビューから使う（format.js）
const noFormat = new Set(); // 取っておけないとわかった前置き
// 途中でゆずったら false
async function ready(of, aheadOf = null) {
  const me = readying = { key: of.key, stop: false, ahead: aheadOf };
  const run = (args, cwd) => (me.stop ? { code: null } : tex(`${of.engine}.exe`, args, cwd, Date.now() + LIMIT_MS, DOCS, !!aheadOf));
  const made = await makeFormat({ ...of, dir: FORMATS, docs: DOCS, texlive: TEXLIVE, run }).catch(() => false);
  readying = null;
  if (!made && !me.stop) noFormat.add(of.key);
  return made || !me.stop;
}

// 組むのに要るもの。key は、前置きを取っておくときの名前（取っておかないものは null）
async function parts({ source, ban, docs, keep = true }) {
  const engine = pickEngine(source);
  const files = await sources(source, docs);
  const text = files.map((f) => f.text).join('\n');
  const start = jobStart({ variant: ban, engine, text });
  const cut = keep ? splitSource(source) : null;
  const key = cut && await formatKey({ start, head: cut.head, text, engine, docs, texlive: TEXLIVE }).catch(() => null);
  return { engine, files, text, start, cut, key };
}

const MAX_RAW = 60 * 1024 * 1024; // 圧縮しないPDFの大きさの上限
const bulky = new Set(); // それを超えた教材の作業フォルダ

// once なら1回だけ（窓の中の見本）。full でなければ1回だけ組み、配点の合計や相互参照（.aux）が変わったときだけもう1回組む。
const workDir = (name, variant) => path.join(WORK, `${revOf(name)}-${variant}`);
async function compile({ name, source, variant, full, once = false, docs = DOCS }) {
  const started = Date.now();
  const deadline = started + LIMIT_MS;
  // 教材と版ごとに分けて、前回の .aux（配点の合計など）を次のプレビューで使う。
  const dir = workDir(name, variant);
  await fsp.mkdir(dir, { recursive: true });
  const at = (f) => path.join(dir, f);
  const { ban, sheet } = VARIANTS[variant];
  const made = sheet && makeSheet(source, name);
  if (made && made.errors) return { pdf: null, pages: [], sync: [], errors: made.errors, warnings: [], ms: Date.now() - started };
  if (made) source = made.text;
  // 印刷用は、いつも初めから全部を組む。プレビューは、前置きを取ってあればその続きから組む
  const { engine, files, text, start, cut, key } = await parts({ source, ban, docs, keep: !full && docs === DOCS });
  let format = key && await findFormat(FORMATS, key);
  await prepareImages({ text, docs, dir, extract: extractSize });
  for (const f of ['job.dvi', 'job.pdf', 'job.log', 'job.synctex.gz']) await fsp.rm(at(f), { force: true });

  let timedOut = false;
  const aux = () => fsp.readFile(at('job.aux'), 'utf8').catch(() => '');
  const typeset = async () => {
    await fsp.writeFile(at('source.tex'), format ? cut.body : source);
    await fsp.writeFile(at('job.tex'), format ? '\\MondaiHonbun\n' : `${start}\\input{source.tex}\n`);
    const args = ['-no-shell-escape', '-synctex=1', '-interaction=nonstopmode', '-file-line-error', '-kanji=utf8', 'job'];
    if (format) args.unshift(`-fmt=${path.relative(dir, format).replace(/\\/g, '/')}`);
    for (let i = 0; i < 2 && !timedOut; i++) {
      const before = await aux();
      ({ timedOut } = await tex(`${engine}.exe`, args, dir, deadline, docs));
      if (once || (!full && before === await aux())) break;
    }
  };
  await typeset();
  if (format && !timedOut && !fs.existsSync(at('job.log'))) { // 取っておいたものが壊れていて、始められなかった
    await dropFormat(FORMATS, key);
    noFormat.add(key);
    format = null;
    await typeset();
  }
  if (key && !format && !timedOut && !noFormat.has(key)) enqueue('ready', () => ready({ key, start, head: cut.head, engine }));
  const log = await fsp.readFile(at('job.log'), 'utf8').catch(() => '');
  const errors = parseLog(log, files, (f) => fs.existsSync(path.join(docs, f)));
  let pdf = null;
  if (!timedOut && fs.existsSync(at('job.dvi'))) {
    // プレビューは圧縮しない。画像の多い教材が速くなる。大きくなりすぎて画面に渡しにくいときだけ、圧縮してやり直す
    const convert = (fast) => tex('dvipdfmx.exe', ['-q', ...(fast ? ['-z', '0'] : []), '-o', 'job.pdf', 'job.dvi'], dir, deadline, docs);
    const fast = !full && !bulky.has(dir);
    let r = await convert(fast);
    if (fast && r.code === 0 && (await fsp.stat(at('job.pdf'))).size > MAX_RAW) {
      bulky.add(dir);
      r = await convert(false);
    }
    timedOut = r.timedOut;
    if (r.code === 0) pdf = await fsp.readFile(at('job.pdf'));
    else if (!timedOut && !errors.length) errors.push({ line: null, message: 'PDFへの変換に失敗しました', fix: '最後に入れた画像や図を、いったん消して確かめてください。', detail: 'dvipdfmx' });
  }
  if (timedOut) {
    errors.unshift({ line: null, message: `${LIMIT_MS / 1000}秒たっても終わらないので止めました`, fix: '最後に書きかえたところを、いったん消して確かめてください。', detail: '' });
  }
  if (!pdf && !errors.length) errors.push({ line: null, message: 'PDFを作れませんでした', fix: '最後に書きかえたところを確かめてください。', detail: log.slice(-400).trim(), unknown: true });
  const warnings = timedOut ? [] : findWarnings(log, files, errors);
  // 壊れた .aux が次の組版まで失敗させないようにする。
  if (errors.length) await fsp.rm(at('job.aux'), { force: true });
  const sync = pdf && !full ? await readSync(at('job.synctex.gz')) : [];
  const pages = pdf && !full ? await pageMarks(await fsp.readFile(at('job.dvi')), (f) => mark(path.resolve(docs, f))).catch(() => []) : [];
  if (made) {
    // 作った解答用紙の行を、先生の原稿の行に直す
    const real = (n) => made.lines[n - 1] || n;
    for (const e of [...errors, ...warnings]) {
      if (e.line && !e.file) e.line = real(e.line);
      if (e.at) e.at = real(e.at);
    }
    for (const b of sync.flat()) { b[4] = real(b[4]); for (let i = 0; i < b[5].length; i += 2) b[5][i] = real(b[5][i]); }
    if (ban === 'kaitou') warnings.push(...made.warnings);
  }
  return { pdf, pages, sync, errors, warnings, ms: Date.now() - started };
}

// 窓の中に出す見本。編集中の教材とは別に組み、保存もしない
async function aside({ stock, source, variant }) {
  const src = stock && typeof stock.body === 'string' ? stockPage({ body: stock.body, preamble: String(stock.preamble || '') }) : source;
  if (!['mondai', 'kaitou'].includes(variant) || typeof src !== 'string') throw new HttpError(400, '依頼の形式が正しくありません。');
  const r = await enqueue('aside', () => compile({ name: '\0aside', source: src, variant, full: false, once: true }));
  return r.superseded ? r : { pdf: r.pdf && r.pdf.toString('base64'), errors: r.errors, ms: r.ms };
}

async function preview(body) {
  docPath(body.name);
  if (!Object.hasOwn(VARIANTS, body.variant) || typeof body.source !== 'string') throw new HttpError(400, '依頼の形式が正しくありません。');
  const r = await enqueue('preview', () => compile({ name: body.name, source: body.source, variant: body.variant, full: false }), body);
  return r.superseded ? r : { ...r, pdf: r.pdf && r.pdf.toString('base64') };
}

// できたPDFを、ほかの用紙の大きさに拡大・縮小する。もともとその大きさなら null
async function resize(pdf, paper) {
  const dir = path.join(WORK, 'print');
  await fsp.mkdir(dir, { recursive: true });
  const at = (f) => path.join(dir, f);
  for (const f of ['scale.dvi', 'scale.pdf']) await fsp.rm(at(f), { force: true });
  await fsp.writeFile(at('in.pdf'), pdf);
  const size = await extractSize(at('in.pdf')) || '';
  const [, w, h] = /%%HiResBoundingBox: 0\.0+ 0\.0+ ([\d.]+) ([\d.]+)/.exec(size) || [];
  const [, pages] = /%%Pages: (\d+)/.exec(size) || [];
  const fail = new HttpError(500, 'PDFの大きさを変えられませんでした。用紙を「原稿のまま」にして作ってください。');
  if (!w || !pages) throw fail;
  const fit = fitTo(Number(w), Number(h), paper);
  if (!fit) return null;
  const deadline = Date.now() + LIMIT_MS;
  await fsp.writeFile(at('scale.tex'), scaleTex({ file: 'in.pdf', pages: Number(pages), w: Number(w), h: Number(h), fit }));
  await tex('uplatex.exe', ['-no-shell-escape', '-interaction=nonstopmode', 'scale.tex'], dir, deadline);
  const r = await tex('dvipdfmx.exe', ['-q', '-o', 'scale.pdf', 'scale.dvi'], dir, deadline);
  if (r.code !== 0) throw fail;
  return fsp.readFile(at('scale.pdf'));
}

// 配る前の点検。組版はせず、原稿と、組になる「○○ 解答用紙」の教材を読むだけ
async function precheck({ name, source }) {
  docPath(name);
  if (typeof source !== 'string') throw new HttpError(400, '依頼の形式が正しくありません。');
  const partners = partnersOf(name, (await listDocs()).map((d) => d.name));
  const others = [];
  for (const n of partners.names.slice(0, 5)) {
    const text = await readDoc(n).then((r) => r.text, () => null); // 読めない教材は比べない
    if (text !== null) others.push({ name: n, files: await sources(text, DOCS) });
  }
  const { total: goal } = await readLayout(LAYOUTS, name);
  return inspect({ name, files: await sources(source, DOCS), goal, sheet: partners.sheet, others });
}

// kinds の種類のPDFを作り、決まった名前（教材の名前_問題.pdf など）で保存する。1つでもエラーがあれば、どれも保存しない。
async function print({ name, kinds = ['mondai', 'kaitou'], paper = 'same' }) {
  if (!Array.isArray(kinds) || !kinds.length || !kinds.every((k) => Object.hasOwn(VARIANTS, k))) throw new HttpError(400, '作るものを1つ以上選んでください。');
  if (paper !== 'same' && !Object.hasOwn(PAPERS, paper)) throw new HttpError(400, 'その用紙には対応していません。');
  const { text: source } = await readDoc(name);
  return enqueue('print', async () => {
    const files = [];
    const built = [];
    for (const variant of Object.keys(VARIANTS).filter((k) => kinds.includes(k))) {
      const r = await compile({ name, source, variant, full: true });
      if (r.errors.length || !r.pdf) return { files, errors: r.errors };
      const scaled = paper === 'same' ? null : await resize(r.pdf, paper);
      built.push([docPath(name, `_${VARIANTS[variant].label}${scaled ? `_${paper}` : ''}.pdf`), scaled || r.pdf]);
    }
    for (const [file, pdf] of built) {
      try {
        await fsp.writeFile(file, pdf);
      } catch (e) {
        if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new HttpError(409, `${path.basename(file)} に書き込めません。PDFを開いているソフトを閉じてから、もう一度押してください。`);
        throw e;
      }
      files.push(path.basename(file));
    }
    return { files, errors: [] };
  });
}

// ---- HTTP ----
async function readRaw(req, limit) {
  const parts = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'ファイルが大きすぎます。');
    parts.push(c);
  }
  return Buffer.concat(parts);
}
async function readBody(req) {
  const buf = await readRaw(req, 4 * 1024 * 1024);
  try { return JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, '依頼の形式が正しくありません。'); }
}

async function addImage(req, name) {
  const file = await storeImage({ buf: await readRaw(req, 30 * 1024 * 1024), name, docs: DOCS, extract: extractSize });
  if (!file) throw new HttpError(415, '画像として読み込めません。PNG・JPEG・PDF のファイルか、壊れていないか確かめてください。');
  return { file };
}

async function addShortcut() {
  if (!await makeShortcut(ROOT).catch(() => false)) throw new HttpError(409, 'ショートカットを作れませんでした。start.bat を右クリックして「送る」から「デスクトップ（ショートカットを作成）」を選ぶと、同じものを作れます。');
  return shortcutState();
}

async function api(req, route, query) {
  const key = `${req.method} ${route}`;
  if (key === 'GET ping') return { ok: true };
  if (key === 'GET templates') return JSON.parse(await fsp.readFile(path.join(TEMPLATES, 'templates.json'), 'utf8'));
  if (key === 'GET documents') { lookAhead().catch(() => {}); return listDocs(); }
  if (key === 'POST documents') return createDoc(await readBody(req));
  if (key === 'GET search') return search(DOCS, (await listDocs()).map((d) => d.name), query.get('q') || '');
  if (key === 'GET trash') return listTrash(DOCS);
  if (key === 'GET settings') return readSettings(SETTINGS);
  if (key === 'PUT settings') return writeSettings(SETTINGS, await readBody(req));
  if (key === 'GET shortcut') return shortcutState();
  if (key === 'POST shortcut') return addShortcut();
  if (key === 'POST images') return addImage(req, query.get('name'));
  if (key === 'POST compile') return preview(await readBody(req));
  if (key === 'POST aside') return aside(await readBody(req));
  if (key === 'GET stock') return listStock(DOCS);
  if (key === 'POST stock') return keepStock(await readBody(req));
  if (key === 'POST check') return precheck(await readBody(req));
  if (key === 'POST print') return print(await readBody(req));
  if (key === 'GET shared') return listShared();
  if (key === 'PUT shared') return setShared(await readBody(req));
  if (key === 'POST shared/view') return viewShared(await readBody(req));
  if (key === 'POST shared/copy') return copyShared(await readBody(req));
  if (key === 'POST quit') { setTimeout(shutdown, 100); return { ok: true }; }
  const k = /^stock\/([\w-]+)$/.exec(route);
  if (k && req.method === 'PUT') return keepStock(await readBody(req), k[1]);
  if (k && req.method === 'DELETE') return trashStock(k[1]);
  const t = /^trash\/([\w-]+)$/.exec(route);
  if (t && req.method === 'POST') return restoreTrash(t[1]);
  if (t && req.method === 'DELETE' && await eraseTrash(DOCS, t[1])) return { ok: true };
  const m = /^documents\/([^/]+)(\/layout|\/name|\/history(?:\/([\w-]+))?)?$/.exec(route);
  if (m) {
    let name;
    try { name = decodeURIComponent(m[1]); } catch { throw new HttpError(400, '名前が正しくありません。'); }
    if (m[2] === '/layout') {
      if (req.method === 'PUT') return saveLayout(name, await readBody(req));
      throw new HttpError(404, '見つかりません。');
    }
    if (m[2] === '/name') {
      if (req.method === 'PUT') return renameDoc(name, (await readBody(req)).name);
      throw new HttpError(404, '見つかりません。');
    }
    if (m[2]) {
      if (req.method === 'GET') return version(name, m[3]);
      throw new HttpError(404, '見つかりません。');
    }
    if (req.method === 'GET') return openDoc(name);
    if (req.method === 'PUT') return saveDoc(name, await readBody(req));
    if (req.method === 'DELETE') return trashDoc(name);
  }
  throw new HttpError(404, '見つかりません。');
}

function tokenOk(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer(async (req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, {
      'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'",
    });
    res.end(body);
  };
  try {
    // 別サイトからの名前のすり替え（DNS rebinding）を防ぐ。
    if (req.headers.host !== `127.0.0.1:${server.address().port}`) throw new HttpError(403, 'forbidden');
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      if (!tokenOk(req.headers['x-mondaitex-token'])) throw new HttpError(403, 'この画面は古くなっています。start.bat を開き直してください。');
      return send(200, 'application/json; charset=utf-8', JSON.stringify(await api(req, url.pathname.slice(5), url.searchParams)));
    }
    const file = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css', '/pdf.worker.mjs': 'pdf.worker.mjs', '/icon.ico': 'icon.ico' }[url.pathname]
      || (/^\/cmaps\/[\w-]+\.bcmap$/.test(url.pathname) && url.pathname.slice(1));
    if (!file) throw new HttpError(404, 'not found');
    const data = await fsp.readFile(path.join(PUBLIC, file)).catch(() => { throw new HttpError(404, 'not found'); });
    send(200, TYPES[path.extname(file)] || 'application/octet-stream', data);
  } catch (e) {
    const known = e instanceof HttpError || e instanceof shared.SharedError;
    if (!known) console.error(e);
    send(known ? e.status : 500, 'application/json; charset=utf-8', JSON.stringify({ error: known ? e.message : `サーバーで問題が起きました（${e.code || e.message}）。` }));
  }
});

function shutdown() {
  ahead = [];
  waiting.ready = null;
  if (child) killTree(child);
  try { if (JSON.parse(fs.readFileSync(STATE, 'utf8')).token === TOKEN) fs.rmSync(STATE); } catch {}
  setTimeout(() => process.exit(0), 200);
}

function openBrowser(url) {
  if (process.env.MONDAITEX_NO_BROWSER) return;
  spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
}

async function runningUrl() {
  try {
    const s = JSON.parse(await fsp.readFile(STATE, 'utf8'));
    const r = await fetch(`http://127.0.0.1:${s.port}/api/ping`, { headers: { 'X-MondaiTeX-Token': s.token }, signal: AbortSignal.timeout(1500) });
    return r.ok ? `http://127.0.0.1:${s.port}/?token=${s.token}` : null;
  } catch { return null; }
}

async function main() {
  await fsp.mkdir(DOCS, { recursive: true });
  await fsp.mkdir(WORK, { recursive: true });
  const already = await runningUrl();
  if (already) {
    console.log('MondaiTeX はすでに動いています。その画面を開きます。');
    return openBrowser(already);
  }
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    fs.writeFileSync(STATE, JSON.stringify({ port, token: TOKEN }));
    const url = `http://127.0.0.1:${port}/?token=${TOKEN}`;
    console.log(`MondaiTeX を起動しました。\n\n  ${url}\n\nブラウザが開かないときは、上のアドレスを貼り付けてください。\n終わるときは画面の「終了」を押すか、この黒い画面を閉じてください。`);
    openBrowser(url);
    lookAhead().catch(() => {}); // ブラウザが開くまでの間に始める
  });
  process.on('SIGINT', shutdown);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
