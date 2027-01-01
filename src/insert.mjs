// 画像や式の部品を、ソースのどこに、どんな形で入れるかを決める（画面に依存しない部分）。
const live = (src, re) => { // コメントアウトされていない最初の位置
  for (const m of src.matchAll(re)) {
    const head = src.slice(src.lastIndexOf('\n', m.index - 1) + 1, m.index);
    if (!/(^|[^\\])%/.test(head)) return m.index;
  }
  return -1;
};
const lineStart = (src, i) => src.lastIndexOf('\n', i - 1) + 1;
const lineEnd = (src, i) => { const e = src.indexOf('\n', i); return e < 0 ? src.length : e; };

// それを読み込めば使えるようになるパッケージ
const GIVEN_BY = {
  graphicx: 'graphicx|mondaitex|tikz|pgfplots', tikz: 'tikz|pgfplots', amsmath: 'amsmath|mathtools|mondaitex',
  amssymb: 'amssymb|mondaitex', multicol: 'multicol|mondaitex', mondaitex: 'mondaitex',
};
const beginOf = (src) => live(src, /\\begin\{document\}/g);
export function hasPackage(src, name) {
  const begin = beginOf(src);
  if (begin < 0) return true; // \input される側の原稿。読み込みは親に任せる
  const preamble = src.slice(0, begin).replace(/(^|[^\\])%.*$/gm, '$1');
  return new RegExp(`\\\\(?:usepackage|RequirePackage)\\s*(?:\\[[^\\]]*\\])?\\s*\\{[^}]*\\b(?:${GIVEN_BY[name]})\\b`).test(preamble);
}
// 足りないパッケージを \begin{document} の前に足す変更（なければ null）
export function packageChange(src, names = []) {
  const missing = names.filter((n) => n !== 'mondaitex' && !hasPackage(src, n));
  return missing.length ? { from: lineStart(src, beginOf(src)), insert: missing.map((n) => `\\usepackage{${n}}\n`).join('') } : null;
}

// 返り値: 変更の一覧（元のソースでの位置）、入れた行の直後のカーソル位置、本文の外だったので末尾に回したか
export function planInsert(src, pos, line, needs = ['graphicx']) {
  const begin = beginOf(src);
  const end = live(src, /\\end\{document\}/g);
  const changes = [];
  let moved = false;
  if (begin >= 0) {
    if (pos <= lineEnd(src, begin) || (end >= 0 && pos > lineStart(src, end))) {
      pos = end >= 0 ? lineStart(src, end) : src.length;
      moved = true;
    }
    const pkg = packageChange(src, needs);
    if (pkg) changes.push(pkg);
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

const MATH_ENV = /^(?:math|displaymath|equation|align|alignat|gather|multline|eqnarray|flalign)\*?$/;
const TOKEN = new RegExp([
  /\\verb\*?([^a-zA-Z\s*])[^\n]*?\1/, /\\begin\{verbatim\}[^]*?\\end\{verbatim\}/,
  /\\(?:text|textbf|textrm|mbox|hbox|fbox|kotae(?:\[[^\]]*\])?)\s*(?<text>\{)/,
  /\\(?<be>begin|end)\s*\{(?<env>[^}]*)\}/, /\\[^]/, /%[^\n]*/, /\$\$?/, /\n[ \t]*\n/, /[{}]/,
].map((r) => r.source).join('|'), 'g');

// pos が数式の中かどうか。コメント・\$・\verb・数式の中の \text{…} を考えに入れる。$ の閉じ忘れは空行で打ち切る。
export function inMath(src, pos) {
  const stack = []; // 開いているもの: '$' '$$' '\\(' '\\[' 環境名。数式の中の文字は '{'（その中の波かっこも）
  const top = () => stack[stack.length - 1];
  const math = () => stack.length > 0 && top() !== '{';
  for (const m of src.matchAll(TOKEN)) {
    if (m.index >= pos) break;
    const t = m[0];
    const { text, be, env } = m.groups;
    if (m.index + t.length > pos && /^[%\\]/.test(t)) break;
    if (text) {
      if (stack.length) stack.push('{');
    } else if (be) {
      if (!MATH_ENV.test(env)) continue;
      if (be === 'begin') stack.push(env);
      else stack.length = Math.max(0, stack.lastIndexOf(env));
    } else if (t === '\\(' || t === '\\[') stack.push(t);
    else if (t === '\\)' || t === '\\]') {
      if (math()) stack.pop();
    } else if (t === '{') {
      if (top() === '{') stack.push('{');
    } else if (t === '}') {
      if (top() === '{') stack.pop();
    } else if (t[0] === '\n') {
      if (stack[0] === '$') stack.length = 0;
    } else if (t[0] === '$') {
      if (t === '$$' && !math() && m.index + 1 === pos) return true; // 空の $|$ の間
      if (top() === '$') {
        stack.pop();
        if (t === '$$') stack.push('$'); // $a$$b$ の真ん中
      } else if (top() === '$$') stack.pop();
      else stack.push(t);
    }
  }
  return math();
}

// CodeMirror の部品の書式（${番号:文字}）にする。もとからある波かっこが書式と読まれないようにする。
const literal = (s) => s.replace(/\\([{}])/g, '\\\\$1').replace(/([#$])\{/g, '$1\\{');
function template(body, first) {
  let n = 0;
  const parts = body.split(/«([^»]*)»/);
  return parts.map((p, i) => {
    if (i % 2 === 0) return literal(p);
    if (i === 1 && first) return literal(first);
    return `\${${++n}:${p}}`;
  }).join('') + '${0}';
}

// 部品の入れ方。返り値の from・to は元のソースでの位置、pkg は先に足す \usepackage。
// inline: 補完から。行を移さず、打った場所にそのまま入れる。
export function planSnippet(src, { from, to }, item, { inline = false } = {}) {
  const begin = beginOf(src);
  const end = live(src, /\\end\{document\}/g);
  const pkg = packageChange(src, item.needs);
  const outside = begin >= 0 && (from <= lineEnd(src, begin) || (end >= 0 && to > lineStart(src, end)));
  let moved = false;
  let { body } = item;
  let before = '';
  let after = '';
  if (!inline && outside) {
    from = to = end >= 0 ? lineStart(src, end) : src.length;
    moved = true;
    after = '\n';
  }
  let picked = inline || moved ? '' : src.slice(from, to);
  if (item.kind === 'block' && !inline && !moved) {
    const [ls, le] = [lineStart(src, from), lineEnd(src, to > from && src[to - 1] === '\n' ? to - 1 : to)];
    if (item.wrap && picked.trim()) { // 選んだ行をまるごと囲む
      const indent = /^[ \t]*/.exec(src.slice(ls, le))[0];
      picked = src.slice(ls + indent.length, le).split('\n').map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l)).join('\n\t');
      [from, to] = [ls + indent.length, le];
    } else {
      picked = '';
      if (src.slice(ls, le).trim()) before = '\n'; // 行の途中では割らず、次の行に入れる
      from = to = le;
    }
  } else if (item.kind !== 'block') {
    const math = inMath(src, from);
    if (item.kind === 'math' && !math && /^\$[^$]+\$$/.test(picked)) picked = picked.slice(1, -1);
    // 文と数式が混ざった選択や段落をまたぐ選択は中に入れず、そのうしろに置く
    if (!item.fill || (item.kind === 'math' && /(^|[^\\])\$|\n\s*\n/.test(picked))) { picked = ''; if (!inline) from = to; }
    if (item.follow && math && from === to && /[\w)\]}]/.test(src[from - 1] || '')) body = item.follow;
    if (item.kind === 'math' && !math && !(inline && outside)) { before = '$'; after = `$${after}`; }
  }
  return { from, to, moved, pkg, template: before + template(body, picked).replace(/\$\{0\}$/, () => `${after}\${0}`) };
}
