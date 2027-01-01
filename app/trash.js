'use strict';
// 消した教材を documents/.trash/番号/ に移しておき、元に戻せるようにする。
//   教材名.tex … 教材そのもの　history/ … 履歴　info.json … 名前・消した時刻・並べ方など
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ID = /^\d{8}-\d{6}-[0-9a-f]{6}$/;
const pad = (n) => String(n).padStart(2, '0');
function newId(now = new Date()) {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${d}-${crypto.randomBytes(3).toString('hex')}`;
}
const dirOf = (docs, id) => path.join(docs, '.trash', id);
const historyOf = (docs, name) => path.join(docs, '.history', name);
const gone = (e) => { if (e.code !== 'ENOENT') throw e; };

// 履歴のフォルダを移す。移す先にもう履歴があれば、中身を合わせる。
async function moveHistory(from, to) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  try {
    await fsp.access(to);
  } catch {
    return fsp.rename(from, to).catch(gone);
  }
  const files = await fsp.readdir(from).catch((e) => { gone(e); return []; });
  for (const f of files) await fsp.rename(path.join(from, f), path.join(to, f));
  await fsp.rm(from, { recursive: true, force: true });
}

// file は、消すファイルの絶対パス。info は戻すときに要ること（name は必須）
async function toTrash(docs, file, info, now = new Date()) {
  const id = newId(now);
  const dir = dirOf(docs, id);
  await fsp.mkdir(dir, { recursive: true });
  try {
    await fsp.writeFile(path.join(dir, 'info.json'), JSON.stringify({ ...info, file: path.basename(file), time: now.getTime() }, null, 1));
    await fsp.rename(file, path.join(dir, path.basename(file)));
  } catch (e) {
    await fsp.rm(dir, { recursive: true, force: true });
    throw e;
  }
  if (info.kind === 'doc') await moveHistory(historyOf(docs, info.name), path.join(dir, 'history'));
  return id;
}

async function readInfo(docs, id) {
  if (!ID.test(id)) return null;
  try {
    const info = JSON.parse(await fsp.readFile(path.join(dirOf(docs, id), 'info.json'), 'utf8'));
    // 手で書きかえられていても、ゴミ箱の外のファイルは動かさない
    return typeof info.name === 'string' && typeof info.file === 'string' && path.basename(info.file) === info.file ? { ...info, id } : null;
  } catch {
    return null;
  }
}

async function listTrash(docs) {
  const ids = await fsp.readdir(path.join(docs, '.trash')).catch((e) => { gone(e); return []; });
  const all = await Promise.all(ids.map((id) => readInfo(docs, id)));
  return all.filter(Boolean).sort((a, b) => b.time - a.time);
}

// file に戻す。すでにあるときは EEXIST
async function fromTrash(docs, info, file) {
  const dir = dirOf(docs, info.id);
  const from = path.join(dir, info.file);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.copyFile(from, file, fsp.constants.COPYFILE_EXCL);
  const { atime, mtime } = await fsp.stat(from);
  await fsp.utimes(file, atime, mtime);
  if (info.kind === 'doc') await moveHistory(path.join(dir, 'history'), historyOf(docs, path.basename(file, '.tex')));
  await fsp.rm(dir, { recursive: true, force: true });
}

async function eraseTrash(docs, id) {
  if (!ID.test(id)) return false;
  await fsp.rm(dirOf(docs, id), { recursive: true, force: true });
  return true;
}
module.exports = { newId, toTrash, listTrash, readInfo, fromTrash, eraseTrash, moveHistory };
