'use strict';
// 画面の設定を config/settings.json に覚える。知らない項目と正しくない値は捨てる。
const fsp = require('node:fs/promises');
const path = require('node:path');

const { PAPERS } = require('./paper.mjs');
const { cleanPath } = require('./shared.js');

const KINDS = ['mondai', 'kaitou', 'youshi', 'youshi-kaitou'];
const SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28];
// 項目ごとに、はじめの値と、正しい値かどうか
const ITEMS = {
  fontSize: [15, (v) => SIZES.includes(v)],
  print: [['mondai', 'kaitou'], (v) => Array.isArray(v) && v.length <= KINDS.length && v.every((k) => KINDS.includes(k))], // 印刷用PDFの種類
  paper: ['same', (v) => v === 'same' || Object.hasOwn(PAPERS, v)], // 印刷用PDFの用紙。same は原稿のまま
  shared: ['', (v) => v === '' || cleanPath(v) === v], // 共有フォルダ。空なら使わない
};

function cleanSettings(v) {
  const has = (k) => v && typeof v === 'object' && Object.hasOwn(v, k) && ITEMS[k][1](v[k]);
  return Object.fromEntries(Object.entries(ITEMS).map(([k, [first]]) => [k, has(k) ? v[k] : first]));
}

async function readSettings(file) {
  try { return cleanSettings(JSON.parse(await fsp.readFile(file, 'utf8'))); } catch { return cleanSettings(null); }
}

let writing = Promise.resolve();
// some にある項目だけを変える
function writeSettings(file, some) {
  const run = writing.catch(() => {}).then(async () => {
    const next = cleanSettings({ ...await readSettings(file), ...some });
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(`${file}.saving`, JSON.stringify(next, null, 1));
    await fsp.rename(`${file}.saving`, file);
    return next;
  });
  writing = run;
  return run;
}
module.exports = { cleanSettings, readSettings, writeSettings, SIZES };
