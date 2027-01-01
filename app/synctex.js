'use strict';
// SyncTeX の記録から、原稿の行とPDF上の位置の対応を取り出す。外部コマンド（synctex）は使わない。
const fsp = require('node:fs/promises');
const zlib = require('node:zlib');
const { promisify } = require('node:util');

const PT = 72 / 72.27 / 65536; // sp → PDFのpt

// 返り値: ページごとの行ボックス [x, 上端y, 幅, 高さ, 行番号, [中の要素の行番号, x, …]]（PDFのpt、用紙の左上が原点）
function parseSync(text, name = 'source.tex') {
  const num = (k, d) => Number((new RegExp(`^${k}:(-?[\\d.]+)`, 'm').exec(text) || [])[1] ?? d);
  const scale = num('Unit', 1) * num('Magnification', 1000) / 1000 * PT;
  const dx = num('X Offset', 0) * PT;
  const dy = num('Y Offset', 0) * PT;
  const round = (n) => Math.round(n * 10) / 10;
  let tag = null;
  const pages = [];
  let page = null;
  let stack = [];
  for (const line of text.split('\n')) {
    const c = line[0];
    if (c === 'I') {
      const m = /^Input:(\d+):(.*?)\r?$/.exec(line);
      if (m && m[2].replace(/\\/g, '/').split('/').pop() === name) tag = m[1];
    } else if (c === '{') {
      page = pages[Number(line.slice(1)) - 1] = [];
      stack = [];
    } else if (c === '}') page = null;
    else if (!page) continue;
    else if (c === '[') stack.push(null);
    else if (c === ']' || c === ')') stack.pop();
    else if (c === '(') {
      const m = /^\((\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+):(-?\d+),(-?\d+),(-?\d+)/.exec(line);
      let box = null;
      if (m && m[1] === tag) {
        const [x, y, w, h, d] = m.slice(3).map(Number);
        if (w > 0 && h + d > 0) {
          box = [round(x * scale + dx), round((y - h) * scale + dy), round(w * scale), round((h + d) * scale), Number(m[2]), []];
          page.push(box);
        }
      }
      stack.push(box);
    } else if ('xkg$r'.includes(c)) {
      const m = /^.(\d+),(\d+)(?:,\d+)?:(-?\d+),/.exec(line);
      if (!m || m[1] !== tag) continue;
      const box = stack.findLast((b) => b);
      if (box) box[5].push(Number(m[2]), round(Number(m[3]) * scale + dx));
    }
  }
  return Array.from(pages, (p) => p || []);
}

async function readSync(file) {
  try {
    return parseSync((await promisify(zlib.gunzip)(await fsp.readFile(file))).toString('utf8'));
  } catch {
    return []; // 対応が取れなくても、プレビューは出す
  }
}
module.exports = { parseSync, readSync };
