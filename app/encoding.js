'use strict';
// 教材ファイルの文字コードを見分けて文字列にする。確信が持てないときは null を返す（呼び出し側は保存しない）。
const LABELS = { 'utf-8': 'UTF-8', shift_jis: 'Shift_JIS', 'euc-jp': 'EUC-JP', 'iso-2022-jp': 'JIS' };

function strict(encoding, buf) {
  try { return new TextDecoder(encoding, { fatal: true }).decode(buf); } catch { return null; }
}

// Shift_JIS と EUC-JP の両方で読めてしまうときの「日本語らしさ」。
// ひらがな・カタカナ・句読点を加点し、取り違えると大量に出る半角カナや外字を減点する。
function score(text) {
  let s = 0;
  for (const c of text) {
    const n = c.codePointAt(0);
    if (n >= 0x3041 && n <= 0x30fe) s += 2;
    else if ('、。，．「」（）・'.includes(c)) s += 2;
    else if (n >= 0xff61 && n <= 0xff9f) s -= 2;
    else if (n >= 0xe000 && n <= 0xf8ff) s -= 3;
  }
  return s;
}

function decodeText(buf) {
  if (buf.includes(0)) return null; // UTF-16 や、テキストでないファイル
  // JIS は7ビットなので UTF-8 としても読めてしまう。先に切り替え記号で見分ける。
  if (/\x1b\$[@B]/.test(buf.toString('latin1')) && !buf.some((b) => b > 0x7f)) {
    const text = strict('iso-2022-jp', buf);
    return text === null ? null : { text, encoding: 'iso-2022-jp' };
  }
  const utf8 = strict('utf-8', buf);
  if (utf8 !== null) return { text: utf8, encoding: 'utf-8' };
  const found = ['shift_jis', 'euc-jp'].map((encoding) => ({ encoding, text: strict(encoding, buf) }))
    .filter((c) => c.text !== null).map((c) => ({ ...c, score: score(c.text) })).sort((a, b) => b.score - a.score);
  if (!found.length || (found.length === 2 && found[0].score === found[1].score)) return null;
  return { text: found[0].text, encoding: found[0].encoding };
}
module.exports = { decodeText, LABELS };
