// 画像の行をソースのどこに入れるかを決める（画面に依存しない部分）。
const live = (src, re) => { // コメントアウトされていない最初の位置
  for (const m of src.matchAll(re)) {
    const head = src.slice(src.lastIndexOf('\n', m.index - 1) + 1, m.index);
    if (!/(^|[^\\])%/.test(head)) return m.index;
  }
  return -1;
};
const lineStart = (src, i) => src.lastIndexOf('\n', i - 1) + 1;
const lineEnd = (src, i) => { const e = src.indexOf('\n', i); return e < 0 ? src.length : e; };

// 返り値: 変更の一覧（元のソースでの位置）、入れた行の直後のカーソル位置、本文の外だったので末尾に回したか
export function planInsert(src, pos, line) {
  const begin = live(src, /\\begin\{document\}/g);
  const end = live(src, /\\end\{document\}/g);
  const changes = [];
  let moved = false;
  if (begin >= 0) {
    if (pos <= lineEnd(src, begin) || (end >= 0 && pos > lineStart(src, end))) {
      pos = end >= 0 ? lineStart(src, end) : src.length;
      moved = true;
    }
    const preamble = src.slice(0, begin).replace(/(^|[^\\])%.*$/gm, '$1');
    if (!/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^}]*\b(?:graphicx|mondaitex|tikz|pgfplots)\b/.test(preamble)) {
      changes.push({ from: lineStart(src, begin), insert: '\\usepackage{graphicx}\n' });
    }
  }
  const atEndDocument = end >= 0 && pos === lineStart(src, end);
  const ls = lineStart(src, pos);
  const le = lineEnd(src, pos);
  if (atEndDocument) changes.push({ from: pos, insert: `${line}\n` });
  else if (!src.slice(ls, le).trim()) changes.push({ from: le, insert: line });
  else changes.push({ from: le, insert: `\n${line}` }); // 行の途中では割らず、次の行に入れる
  const last = changes[changes.length - 1];
  const cursor = last.from + last.insert.length + (changes.length > 1 ? changes[0].insert.length : 0);
  return { changes, cursor, moved };
}
