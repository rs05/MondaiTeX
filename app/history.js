'use strict';
// 教材の前の版を documents/.history/教材名/ に残す。ふつうの .tex なので、メモ帳でも開ける。
const fsp = require('node:fs/promises');
const path = require('node:path');

const RECENT = 20; // 新しいものは、この数までそのまま残す
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const KEEP_DAYS = 90;
const ID = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-(\d{3})-[0-9a-f]{16}$/;

const pad = (n, w = 2) => String(n).padStart(w, '0');
function idOf(time, rev) {
  const d = new Date(time);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}-${rev}`;
}
function timeOf(id) {
  const m = ID.exec(id);
  return m && new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]).getTime();
}

// 消してよい版を選ぶ。直近20件のほかは、1日以内は10分ごと、90日以内は1日ごとに、最後の1件だけ残す。
function expired(ids, now) {
  const seen = new Set();
  return [...ids].sort().reverse().filter((id, i) => {
    const t = timeOf(id);
    const slot = now - t < DAY ? `m${Math.floor(t / (10 * MIN))}` : `d${id.slice(0, 8)}`;
    const first = !seen.has(slot);
    seen.add(slot);
    return i >= RECENT && (!first || now - t > KEEP_DAYS * DAY);
  });
}

const dirOf = (docs, name) => path.join(docs, '.history', name);

async function listVersions(docs, name) {
  const files = await fsp.readdir(dirOf(docs, name)).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
  return files.filter((f) => f.endsWith('.tex') && ID.test(f.slice(0, -4))).map((f) => f.slice(0, -4)).sort().reverse()
    .map((id) => ({ id, time: timeOf(id) }));
}

// time は、その版が保存された時刻
async function keepVersion(docs, name, { buf, time, rev, now = Date.now() }) {
  const dir = dirOf(docs, name);
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${idOf(time, rev)}.tex`);
  await fsp.writeFile(`${file}.saving`, buf);
  await fsp.rename(`${file}.saving`, file);
  for (const id of expired((await listVersions(docs, name)).map((v) => v.id), now)) await fsp.rm(path.join(dir, `${id}.tex`), { force: true });
}

// 見つからなければ null
async function readVersion(docs, name, id) {
  if (!ID.test(id)) return null;
  return fsp.readFile(path.join(dirOf(docs, name), `${id}.tex`)).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
}
module.exports = { expired, idOf, timeOf, keepVersion, listVersions, readVersion };
