'use strict';
// 原稿を pLaTeX と upLaTeX のどちらで組むかを、原稿の書き方から決める。ふだんは upLaTeX。
// アスキーのクラス（jarticle など）は pLaTeX 用なので、upLaTeX では文字の大きさなどがエラーになる。
const P_CLASS = /^(?:jarticle|jbook|jreport|tarticle|tbook|treport)$/;

const withoutComments = (s) => s.replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, '$1$2');

function pickEngine(source) {
  // 「% !TEX program = platex」と書いてあれば、それに従う。
  const magic = /^[ \t]*%[ \t]*!TEX (?:TS-)?program[ \t]*=[ \t]*(u?platex)\b/im.exec(source.slice(0, 2000));
  if (magic) return magic[1].toLowerCase();
  const text = withoutComments(source);
  const m = /\\document(?:class|style)\s*(?:\[([^\]]*)\])?\s*\{\s*([^}]*?)\s*\}/.exec(text);
  const options = ((m && m[1]) || '').split(',').map((o) => o.trim());
  if (options.includes('uplatex')) return 'uplatex';
  if (options.includes('platex') || (m && P_CLASS.test(m[2]))) return 'platex';
  // 前書きで pLaTeX 用の和文フォント（JY1・JT1）を直接使っている
  if (/\{J[YT]1\}/.test(text.split('\\begin{document}')[0])) return 'platex';
  return 'uplatex';
}

// pLaTeX がそのまま組めるのは JIS X 0208 の文字だけ。①・㈱・髙 などは、あらかじめ TeX に教えておく必要がある。
let jis = null;
function jisChars() {
  if (jis) return jis;
  const bytes = [];
  for (let row = 1; row <= 84; row++) {
    if (row === 13 || (row > 8 && row < 16)) continue; // 13区は①などの機種依存文字
    for (let cell = 1; cell <= 94; cell++) bytes.push(0xa0 + row, 0xa0 + cell);
  }
  jis = new Set(new TextDecoder('euc-jp').decode(Uint8Array.from(bytes)));
  // 変換表によって別の文字になるもの（〜 − ‖ など）は、どちらでも組める。
  for (const c of '\u301c\uff5e\u2212\uff0d\u2016\u2225\u2014\u2015\uffe0\uffe1\uffe2\uff3c\uffe5') jis.add(c);
  return jis;
}
// 返り値: TeX に教える文字の番号（16進）。欧文の記号（U+2100 より前）は LaTeX が知っている。
function extraChars(text) {
  const out = new Set();
  for (const c of text) if (c.codePointAt(0) >= 0x2100 && c !== '\ufeff' && !jisChars().has(c)) out.add(c);
  return [...out].map((c) => c.codePointAt(0).toString(16).toUpperCase());
}

// 組版の入口になる job.tex。text は \input 先も含めた原稿。
function jobStart({ variant, engine, text }) {
  const extra = engine === 'platex' ? extraChars(withoutComments(text)) : [];
  return `\\def\\MondaiVariant{${variant}}\\input{mondaitex-pre.tex}${extra.length ? `\\MondaiMoji{${extra.join(',')}}` : ''}`;
}
const jobTex = ({ file = 'source.tex', ...of }) => `${jobStart(of)}\\input{${file}}\n`;
module.exports = { withoutComments, pickEngine, extraChars, jobStart, jobTex };
