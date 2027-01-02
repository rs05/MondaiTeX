// 原稿から大問・小問・配点を読み取り、書きかえる場所を決める。画面（src/）とサーバー（sheet.js）の両方で使う。
// 位置はすべて原稿の先頭からの文字数。書きかえは [{ from, to, insert }] で返す。

// コメントと verbatim を、同じ長さの空白にする（位置をずらさない）
export function blank(src) {
  const space = (s) => s.replace(/[^\n]/g, ' ');
  return src.replace(/\\begin\{(verbatim\*?|lstlisting)\}[^]*?\\end\{\1\}|\\verb\*?([^a-zA-Z\s*])[^\n]*?\2|\\[^]|%[^\n]*/g, (s, env, verb) => (env || verb || s[0] === '%' ? space(s) : s));
}
// text[i] の { に対応する } の次の位置。なければ -1
export function groupEnd(text, i) {
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
}
// 命令のすぐあとの [..] と {..} を順に読む。読めた中身の位置を返す
export function args(code, i, shape) {
  const out = [];
  for (const kind of shape) {
    const at = i + /^\s*/.exec(code.slice(i))[0].length;
    if (kind === '[') {
      const m = /^\[((?:[^\][{}]|\{[^{}]*\})*)\]/.exec(code.slice(at));
      out.push(m ? { from: at + 1, to: at + m[0].length - 1 } : null);
      if (m) i = at + m[0].length;
    } else {
      const end = code[at] === '{' ? groupEnd(code, at) : -1;
      if (end < 0) return null;
      out.push({ from: at + 1, to: end - 1 });
      i = end;
    }
  }
  return { list: out, end: i };
}

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
const FORMS = {
  arabic: String, roman: (n) => ROMAN[n] || String(n), Roman: (n) => (ROMAN[n] || String(n)).toUpperCase(),
  alph: (n) => String.fromCharCode(96 + n), Alph: (n) => String.fromCharCode(64 + n),
};
function labelOf(options, level, n) {
  const m = /(?:^|,)\s*label\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\}|[^,]*)/.exec(options);
  const form = m ? m[1] : level === 1 ? '(\\arabic*)' : '(\\roman*)';
  const text = form.replace(/\\(arabic|roman|Roman|alph|Alph)\s*\*/g, (s, f) => FORMS[f](n)).replace(/\\[a-zA-Z]+\s*|[{}]/g, '').trim();
  return text || `(${n})`;
}

const range = (code) => {
  const b = /\\begin\s*\{document\}/.exec(code);
  const from = b ? b.index + b[0].length : 0;
  const e = code.slice(from).search(/\\end\s*\{document\}/);
  return { from, to: e < 0 ? code.length : from + e, whole: !!b };
};
const COUNTER = /\\(setcounter|addtocounter)\s*\{daimon\}\s*\{\s*(-?\d+)\s*\}/g;

// 大問（items に小問）と配点。どこにも入らない配点は loose
export function outline(src) {
  const code = blank(src);
  const body = range(code);
  let n = 0;
  const count = (m) => { n = (m[1] === 'setcounter' ? 0 : n) + Number(m[2]); };
  if (body.whole) for (const m of code.slice(0, body.from).matchAll(COUNTER)) count(m);
  const out = { daimon: [], loose: [], inputs: [], body, total: 0, unknown: false };
  const envs = []; // 開いている環境。shoumon なら { level, n, options }
  const last = [0, 0, 0]; // resume のための、前の小問の番号
  let big = null;
  const open = []; // 開いている小問（外から順に）
  const close = (to, level = 1) => { while (open.length && open.at(-1).level >= level) open.pop().to = to; };
  const end = (to) => { close(to); if (big) big.to = to; };
  const start = (from, textFrom, number) => {
    big = { number, from, textFrom, to: body.to, items: [], points: [] };
    out.daimon.push(big);
  };
  const TOKEN = /\\(begin|end)\s*\{([^{}]*)\}|\\(daimon|item|haiten|setcounter|addtocounter|input|include)(?![a-zA-Z@])/g;
  TOKEN.lastIndex = body.from;
  for (let m; (m = TOKEN.exec(code)) && m.index < body.to;) {
    const after = m.index + m[0].length;
    if (m[1] === 'begin') {
      const env = { name: m[2] };
      // 解答の中の番号つきの箇条書きは、小問ではない
      if (m[2] === 'shoumon' && !envs.some((e) => e.name === 'kaitou')) {
        const o = args(code, after, '[').list[0];
        env.options = o ? src.slice(o.from, o.to) : '';
        env.level = envs.filter((e) => e.level).length + 1;
        const first = /(?:^|,)\s*start\s*=\s*(\d+)/.exec(env.options);
        env.n = first ? Number(first[1]) - 1 : /(?:^|,)\s*resume\*?\s*(?:,|$)/.test(env.options) ? last[env.level] || 0 : 0;
        if (!big) start(m.index, m.index, null);
      }
      envs.push(env);
    } else if (m[1] === 'end') {
      const i = envs.findLastIndex((e) => e.name === m[2]);
      if (i < 0) continue;
      for (const e of envs.splice(i)) if (e.level) { close(m.index, e.level); last[e.level] = e.n; }
    } else if (m[3] === 'daimon') {
      end(m.index);
      const { list: [o], end: textFrom } = args(code, after, '[');
      start(m.index, textFrom, ++n);
      if (o) big.option = src.slice(o.from, o.to);
    } else if (m[3] === 'item') {
      const env = envs.at(-1);
      if (!env || !env.level) continue;
      close(m.index, env.level);
      const { list: [o], end: textFrom } = args(code, after, '[');
      const item = { label: o ? src.slice(o.from, o.to) : labelOf(env.options, env.level, ++env.n), level: env.level, from: m.index, textFrom, to: body.to, points: [], parts: 0 };
      if (open.length) open.at(-1).parts++;
      big.items.push(item);
      open.push(item);
    } else if (m[3] === 'haiten') {
      const a = args(code, after, '{');
      if (!a) continue;
      const [{ from, to }] = a.list;
      const text = code.slice(from, to).trim();
      const point = { from: m.index, to: a.end, inner: { from, to }, value: /^\d+$/.test(text) ? Number(text) : 0 };
      if (!/^\d+$/.test(text)) out.unknown = true;
      out.total += point.value;
      (open.at(-1) || big || { points: out.loose }).points.push(point);
    } else if (m[3] === 'input' || m[3] === 'include') out.inputs.push(m.index);
    else {
      const [c] = code.slice(m.index, m.index + 60).matchAll(COUNTER);
      if (c && c.index === 0) count(c);
    }
  }
  end(body.to);
  const sum = (list) => list.reduce((s, p) => s + p.value, 0);
  for (const d of out.daimon) {
    d.items.forEach((it, i) => {
      it.own = sum(it.points);
      it.total = it.own;
      for (let j = i + 1; j < d.items.length && d.items[j].level > it.level; j++) it.total += sum(d.items[j].points);
    });
    d.own = sum(d.points);
    d.total = d.own + d.items.reduce((s, it) => s + it.own, 0);
    d.block = (text) => blockOf(text, code, d); // すぐ上のコメントを含み、うしろの空行や改ページを含まない範囲
  }
  return out;
}

// 配点を書くところ。小問があれば小問、さらに (i) などに分かれていればそちら
export function leaves(o) {
  return o.daimon.flatMap((d) => (d.items.length ? d.items.filter((it) => !it.parts) : d.number === null ? [] : [d]));
}

// 問題文の終わり。解答や余白、段落の切れめ、図や表の前まで。数式の中は見ない
export function headEnd(code, from, to) {
  const re = /\\begin\s*\{(?:math|cases|array|[pbvBV]?matrix|aligned|gathered)\}|\\(?:begin|end)\s*\{|\\(?:par|kaitouran|kaitouwaku|kaitouyoushi|vspace|vfill|newpage|clearpage|columnbreak|item|daimon|bigskip|medskip|smallskip)(?![a-zA-Z@])|\\[([]|\\[)\]]|\\[^]|\$\$?|\n[ \t]*\n/g;
  re.lastIndex = from;
  let math = false;
  let end = to;
  for (let m; (m = re.exec(code)) && m.index < to;) {
    const t = m[0];
    if (t[0] === '$') math = !math;
    else if (t === '\\(' || t === '\\[') math = true;
    else if (t === '\\)' || t === '\\]') math = false;
    else if (!math && !/^\\begin\s*\{[^]*\}$/.test(t) && !/^\\[^a-zA-Z]$/.test(t) && !/^\\[a-zA-Z]$/.test(t)) { end = m.index; break; }
  }
  return from + code.slice(from, end).trimEnd().length;
}

// node（大問か小問）の配点を value にする。value が 0 なら配点を消す。2か所以上あるときは null
export function setPoints(src, node, value) {
  if (node.points.length > 1) return null;
  const [p] = node.points;
  if (p) {
    if (value) return [{ from: p.inner.from, to: p.inner.to, insert: String(value) }];
    const from = p.from - /[ \t]*$/.exec(src.slice(0, p.from))[0].length;
    return [{ from, to: p.to, insert: '' }];
  }
  if (!value) return [];
  const at = headEnd(blank(src), node.textFrom, node.to);
  const before = src[at - 1] || '';
  return [{ from: at, to: at, insert: `${/[\x21-\x7e]/.test(before) ? ' ' : ''}\\haiten{${value}}` }];
}

// ---- 大問の入れかえ ----
const BREAK = /(?:\s|\\(?:newpage|clearpage|cleardoublepage|pagebreak|columnbreak|vfill|bigskip|medskip|smallskip)(?![a-zA-Z@])(?:\s*\[\d\])?)*$/;
// 動かすひとかたまり。すぐ上のコメント行を含み、うしろの空行や改ページ、閉じていない環境は含まない
function blockOf(src, code, d) {
  let from = src.lastIndexOf('\n', d.from - 1) + 1;
  if (src.slice(from, d.from).trim()) from = d.from;
  else for (let p; from > 0 && (p = src.lastIndexOf('\n', from - 2) + 1) < from && /^[ \t]*%/.test(src.slice(p, from)); from = p);
  let { to } = d;
  const open = [];
  for (const m of code.slice(d.from, d.to).matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) {
    if (m[1] === 'begin') open.push({ name: m[2], at: d.from + m.index });
    else if (open.length && open.at(-1).name === m[2]) open.pop();
    else { to = d.from + m.index; open.length = 0; break; }
  }
  if (open.length) to = open[0].at;
  // 本文の途中で環境が開きっぱなしなら、動かすと壊れる
  const rest = code.slice(to, d.to).replace(/\\(?:begin|end)\s*\{[^{}]*\}(?:\s*(?:\{[^{}]*\}|\[[^\][]*\]))*/g, '').replace(BREAK, '').trim();
  to = d.from + code.slice(d.from, to).replace(BREAK, '').length;
  let depth = 0;
  for (const m of code.slice(d.from, to).matchAll(/\\[^]|[{}]/g)) {
    if (m[0] === '{') depth++;
    if (m[0] === '}' && --depth < 0) break;
  }
  // コメントで終わる行は、コメントも一緒に動かす
  const tail = /^[ \t]*%[^\n]*/.exec(src.slice(to));
  return { from, to: tail ? to + tail[0].length : to, ok: depth === 0 && rest.length < 40 };
}
// i 番目と i+1 番目の大問を入れかえる。できないときは null
export function swapDaimon(src, o, i) {
  const [a, b] = [o.daimon[i], o.daimon[i + 1]];
  if (!a || !b || a.number === null) return null;
  const code = blank(src);
  const [x, y] = [blockOf(src, code, a), blockOf(src, code, b)];
  if (!x.ok || !y.ok || x.to > y.from) return null;
  return [{ from: x.from, to: y.to, insert: src.slice(y.from, y.to) + src.slice(x.to, y.from) + src.slice(x.from, x.to) }];
}

// 最初の大問の番号を first にする
export function setFirst(src, o, first) {
  const d = o.daimon.find((x) => x.number !== null);
  if (!d || d.number === first) return [];
  const code = blank(src);
  const found = [...code.slice(0, d.from).matchAll(COUNTER)];
  const gap = code.slice(o.body.from, d.from);
  const changes = found.map((m) => {
    const line = src.slice(src.lastIndexOf('\n', m.index - 1) + 1).split('\n', 1)[0];
    const alone = line.trim() === m[0];
    return alone ? { from: src.lastIndexOf('\n', m.index - 1) + 1, to: Math.min(src.length, src.lastIndexOf('\n', m.index - 1) + 1 + line.length + 1), insert: '' } : { from: m.index, to: m.index + m[0].length, insert: '' };
  });
  if (first !== 1) {
    const ls = src.lastIndexOf('\n', d.from - 1) + 1;
    const own = !src.slice(ls, d.from).trim() && gap.length > 0;
    changes.push({ from: own ? ls : d.from, to: own ? ls : d.from, insert: `\\setcounter{daimon}{${first - 1}}${own ? '\n' : ' '}` });
  }
  return changes;
}

// ---- 手で書いた番号 ----
const KANJI = '〇一二三四五六七八九';
const toKanji = (n) => (n < 10 ? KANJI[n] : `${n >= 20 ? KANJI[Math.floor(n / 10)] : ''}十${n % 10 ? KANJI[n % 10] : ''}`);
const fromKanji = (s) => { const [a, b] = s.split('十'); return b === undefined ? KANJI.indexOf(a) : (a ? KANJI.indexOf(a) : 1) * 10 + (b ? KANJI.indexOf(b) : 0); };
const WRITE = [
  [/^[0-9]+$/, Number, String],
  [/^[０-９]+$/, (s) => Number(s.normalize('NFKC')), (n) => String(n).replace(/\d/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))],
  [/^[一二三四五六七八九十]+$/, fromKanji, toKanji],
  [/^[Ⅰ-Ⅻ]$/, (s) => s.charCodeAt(0) - 0x215f, (n) => (n <= 12 ? String.fromCharCode(0x215f + n) : String(n))],
];
const NUM = '(?<num>[0-9０-９]{1,2}|[一二三四五六七八九十]{1,3}|[Ⅰ-Ⅻ])';
const DECO = '(?:\\\\(?:textbf|textgt|textsf|textrm|bf|gt|bfseries|gtfamily|sffamily|normalsize|large|Large|LARGE|huge|Huge|hspace\\*?\\{[^{}]*\\}|,|;|\\s)\\s*|[{~\\s　])*';
const STYLES = [
  `第[\\s~]*${NUM}[\\s~]*問`, `大問[\\s~]*${NUM}`, `問題[\\s~]*${NUM}`, `問[\\s~]*${NUM}`,
  `\\\\(?:fbox|framebox|frame|ovalbox|Ovalbox|doublebox|shadowbox)\\s*\\{${DECO}${NUM}[\\s~　]*\\}`,
  `[\\[［【〔]\\s*${NUM}\\s*[\\]］】〕]`,
];
const LEAD = '^[ \\t　]*(?:\\\\(?:noindent|par|bigskip|medskip|smallskip|section\\*?|subsection\\*?|item)(?![a-zA-Z])\\s*|\\\\vspace\\*?\\{[^{}]*\\}\\s*)*';
// 行の頭に手で書いた大問の番号。最初に出てくる書き方だけを大問とみなす
export function handNumbers(src) {
  const code = blank(src);
  const { from, to } = range(code);
  let best = null;
  STYLES.forEach((style) => {
    const re = new RegExp(`(?<lead>${LEAD}${DECO})(?<head>${style})(?![0-9０-９])`, 'gm');
    const list = [];
    re.lastIndex = from;
    for (let m; (m = re.exec(code)) && m.index < to;) {
      const { num, head, lead } = m.groups;
      const headFrom = m.index + lead.length;
      const at = headFrom + head.lastIndexOf(num);
      const [, read, write] = WRITE.find(([ok]) => ok.test(num));
      list.push({ from: headFrom, to: headFrom + head.length, num: { from: at, to: at + num.length }, number: read(num), write, text: src.slice(headFrom, headFrom + head.length), lead: src.slice(m.index, headFrom) });
    }
    if (list.length >= 2 && (!best || list[0].from < best[0].from)) best = list;
  });
  return best || [];
}
export const renumber = (list, first = 1) => list.map((h, i) => ({ h, n: first + i })).filter(({ h, n }) => h.number !== n).map(({ h, n }) => ({ from: h.num.from, to: h.num.to, insert: h.write(n) }));

// 手で書いた番号を \daimon に置きかえる。飾りの波かっこが残るものがあれば null
export function toDaimon(src, list) {
  const out = [];
  for (const h of list) {
    const lead = h.lead.trim();
    let { from, to } = h;
    const bold = /(\\(?:textbf|textgt|section\*?|subsection\*?)\s*\{)$/.exec(lead);
    if (bold) {
      if (src[to] !== '}') return null;
      from -= h.lead.length - h.lead.lastIndexOf(bold[1]);
      to++;
    } else if (/[{\\]/.test(lead.replace(/\\(?:noindent|par|bigskip|medskip|smallskip)(?![a-zA-Z])/g, ''))) return null;
    from -= /(?:\\noindent\s*)?$/.exec(src.slice(0, from))[0].length;
    to += /^(?:[ \t　.．:：~]|\\(?:quad|qquad|hspace\*?\{[^{}]*\}|,|;| ))*/.exec(src.slice(to))[0].length;
    out.push({ from, to, insert: '\\daimon ' });
  }
  return out;
}

// 「（5点）」のように手で書いた配点。「各5点」は each。解答の中のもの（部分点）は数えない
export function handPoints(src) {
  const code = blank(src).replace(/\\begin\s*\{kaitou\}[^]*?\\end\s*\{kaitou\}/g, (s) => s.replace(/[^\n]/g, ' '));
  const { from, to } = range(code);
  const list = [...code.slice(from, to).matchAll(/[（(〔［[【]\s*(?:配点\s*)?(各)?\s*\$?\s*([0-9０-９]{1,3})\s*\$?\s*点(?:ずつ)?\s*[）)〕］\]】]/g)];
  return { total: list.filter((m) => !m[1]).reduce((s, m) => s + Number(m[2].normalize('NFKC')), 0), count: list.filter((m) => !m[1]).length, each: list.filter((m) => m[1]).length };
}

// 一覧に出す短い文
export function snippetOf(src, node) {
  const code = blank(src);
  return src.slice(node.textFrom, headEnd(code, node.textFrom, node.to)).replace(/\\haiten\s*\{[^{}]*\}/g, '').replace(/\\kotae\s*(?:\[[^\]]*\])?\s*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, '＿＿').replace(/%.*$/gm, '').replace(/\s+/g, ' ').trim();
}

export function apply(src, changes) {
  let out = '';
  let at = 0;
  for (const c of [...changes].sort((a, b) => a.from - b.from)) { out += src.slice(at, c.from) + c.insert; at = c.to; }
  return out + src.slice(at);
}
