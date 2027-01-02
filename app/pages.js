'use strict';
// DVI を読み、ページごとに中身の印を作る。前と同じ印のページは見た目も同じなので、画面は描き直さない。
// 同じと言い切れないページは null、DVI 全体で言い切れないときは空の配列にする（描き直せばよい）。
const crypto = require('node:crypto');

// そのページの中だけで効く指定。ほかの指定（用紙の大きさ、背景、部品の登録など）は、全部のページの印に入れる
const LOCAL = /^(?:color (?:push|pop)\b|pdf: ?(?:literal|content|code|[be](?:color|trans|content)|image|epdf)\b|x:|psfile=)/i;
// 同じ指定がページごとに繰り返されることが多いので、最後に出た順に1つずつにする。ページ数だけが変わっても、変わらない
const settled = (list) => [...new Set([...list].reverse())].join('\n');
const PUSH = /^(?:color push|pdf: ?bcolor)\b/i;
const POP = /^(?:color pop|pdf: ?ecolor)\b/i;
const FILE = /^(?:pdf: ?(?:image|epdf)\b[^]*\(([^()]+)\)|psfile="?([^"\s]+))/i;

// fileMark(名前) は、画像の大きさと日時など。見つからなければ null
async function pageMarks(dvi, fileMark = async () => null) {
  let p = 0;
  const num = (n) => { const v = dvi.readUIntBE(p, n); p += n; return v; };
  const fonts = new Map();
  const shared = [];
  const colors = []; // 色の指定は、次のページまで続くことがある
  const pages = [];
  let page = null;
  let raw = 0; // ここまでは page.body に入れた
  const flush = (to) => { if (page && to > raw) page.body.push(dvi.toString('latin1', raw, to)); raw = p; };
  for (;;) {
    const from = p;
    const op = num(1);
    if (op === 139) { // ページの始まり。ページ番号は見た目に関係ない
      p += 44;
      page = { body: [`色 ${colors.join('\n')}`, settled(shared)], files: [], depth: 0 };
      pages.push(page);
      raw = p;
    } else if (op === 140) { // ページの終わり
      flush(from);
      if (page.depth) return [];
      page = null;
    } else if (op >= 171 && op <= 238) {
      const font = op < 235 ? op - 171 : num(op - 234);
      flush(from);
      page.body.push(`\nf ${fonts.get(font)}\n`);
    } else if (op >= 239 && op <= 242) {
      const n = num(op - 238);
      const text = dvi.toString('utf8', p, p + n).trim();
      p += n;
      flush(from);
      page.body.push(`\ns ${text}\n`);
      if (/^pdf: ?b(?:egin)?xobj/i.test(text)) return []; // 部品の中身は、ほかのページの見た目にもなる
      if (PUSH.test(text)) colors.push(text); else if (POP.test(text)) colors.pop();
      if (/^(?:pdf: ?b(?:trans|content)\b|x: ?gsave)/i.test(text)) page.depth++; else if (/^(?:pdf: ?e(?:trans|content)\b|x: ?grestore)/i.test(text)) page.depth--;
      if (!LOCAL.test(text)) shared.push(text);
      const m = FILE.exec(text);
      if (m) page.files.push(m[1] || m[2]); else if (/^(?:pdf: ?(?:image|epdf)|psfile)/i.test(text)) page.files.push(null);
    } else if (op >= 243 && op <= 246) {
      const font = num(op - 242);
      const size = dvi.toString('hex', p + 4, p + 12);
      const len = dvi[p + 12] + dvi[p + 13];
      fonts.set(font, `${dvi.toString('latin1', p + 14, p + 14 + len)} ${size}`);
      p += 14 + len;
      flush(from);
    } else if (op === 247) {
      shared.push(dvi.toString('hex', p, p + 13));
      p += 13;
      p += num(1);
    } else if (op === 248) break;
    else if (op < 128 || [138, 141, 142, 147, 152, 161, 166].includes(op)) continue;
    else if (op < 137) p += op === 132 ? 8 : (op - 128) % 5 + 1;
    else if (op === 137) p += 8;
    else if (op < 147) p += op - 142;
    else if (op < 152) p += op - 147;
    else if (op < 157) p += op - 152;
    else if (op < 161) p += op - 156;
    else if (op < 166) p += op - 161;
    else if (op < 171) p += op - 166;
    else if (op === 255) p += 1; // 縦組みと横組みの切り替え
    else throw new Error(`知らない命令 ${op}`);
  }
  const common = settled(shared);
  return Promise.all(pages.map(async ({ body, files }) => {
    const of = await Promise.all(files.map((f) => f && fileMark(f)));
    return of.includes(null) ? null : crypto.createHash('sha256').update(JSON.stringify([common, body, of])).digest('hex').slice(0, 20);
  }));
}
module.exports = { pageMarks };
