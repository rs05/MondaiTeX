// 考査の原稿から、解答用紙の原稿を作る。問題数・配点・答えは原稿から読み取り、用紙と文字の大きさは前書きをそのまま使う。
import { args, blank, headEnd, outline } from './outline.mjs';

// node の中の命令を、出てくる順に
export function commands(code, node, name, shape) {
  const out = [];
  for (const m of code.slice(node.from, node.to).matchAll(new RegExp(`\\\\${name}(?![a-zA-Z@])`, 'g'))) {
    const from = node.from + m.index;
    const a = args(code, from + m[0].length, shape);
    if (a && a.end <= node.to) out.push({ from, to: a.end, list: a.list });
  }
  return out;
}
function kaitouOf(code, node) {
  return [...code.slice(node.from, node.to).matchAll(/\\begin\s*\{kaitou\}([^]*?)\\end\s*\{kaitou\}/g)]
    .map((m) => ({ from: node.from + m.index + m[0].indexOf('}') + 1, to: node.from + m.index + m[0].lastIndexOf('\\end') }));
}

// 解答欄の大きさ。w は行の幅に対する割合。\kaitouyoushi があればそれ、なければ \kaitouran の余白や答えの長さから決める。
export function frameOf(src, node, code = blank(src)) {
  const [own] = commands(code, node, 'kaitouyoushi', '[{');
  const text = (r) => src.slice(r.from, r.to).trim();
  if (own) return { w: own.list[0] ? Number(text(own.list[0])) || 1 : 1, h: text(own.list[1]), own };
  const room = commands(code, node, 'kaitouran', '{').map((c) => text(c.list[0]));
  if (room.length) return { w: 1, h: room.length === 1 ? room[0] : `\\dimexpr ${room.join('+')}\\relax` };
  if (commands(code, node, 'kotae', '[{').length) return { w: 0.49, h: '12mm' };
  const answer = kaitouOf(code, node).map(text).join('\n');
  if (answer && answer.length <= 50 && !/\n|\\begin/.test(answer)) return { w: 0.49, h: '15mm' };
  return { w: 1, h: '40mm' };
}
// 解答欄の大きさを原稿に書く。h が空なら、書いたものを消して自動に戻す
export function setFrame(src, node, { w, h }) {
  const { own } = frameOf(src, node);
  const insert = h ? `\\kaitouyoushi${w === 1 ? '' : `[${String(w).replace(/^0/, '')}]`}{${h}}` : '';
  if (own) return [{ from: own.from, to: own.to, insert }];
  if (!insert) return [];
  const at = headEnd(blank(src), node.textFrom, node.to);
  return [{ from: at, to: at, insert }];
}
export const WIDTHS = [[1, '全体'], [0.49, '半分'], [0.323, '3分の1'], [0.24, '4分の1']];

// 解答欄を作る小問と、その番号。小問が (i) などに分かれているときは「(1) (i)」とする
export function boxesOf(d) {
  if (!d.items.length) return [{ node: d, label: '' }];
  const names = [];
  return d.items.flatMap((it) => {
    names.length = it.level - 1;
    names.push(it.label);
    return it.parts ? [] : [{ node: it, label: names.join(' ') }];
  });
}

const escape = (s) => s.replace(/[\\{}]/g, '').replace(/[#$%&_]/g, '\\$&').replace(/[~^]/g, '');

// 返り値: { text, lines, warnings }。lines[i] は、作った原稿の i+1 行目にあたる、元の原稿の行。作れないときは { errors }
export function makeSheet(src, name) {
  src = src.replace(/\r\n?/g, '\n');
  const o = outline(src);
  const code = blank(src);
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;
  const fail = (line, message, fix) => ({ errors: [{ line, file: null, at: line, message, fix, detail: '' }] });
  if (!o.body.whole) return fail(null, 'この原稿からは解答用紙を作れません', '\\begin{document} のある原稿を開いてください。');
  if (!/\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^}]*\bmondaitex\b/.test(code.slice(0, o.body.from))) {
    return fail(1, 'この原稿からは解答用紙を作れません', '\\begin{document} の前に \\usepackage{mondaitex} を書き足し、大問を \\daimon、小問を \\begin{shoumon} で書くと作れます。');
  }
  if (!o.daimon.length) return fail(lineOf(o.body.from), '大問が見つからないので、解答用紙を作れません', '大問を \\daimon で書きます。番号を手で書いた原稿は、「大問と配点」で \\daimon に置きかえられます。');

  const out = [];
  const lines = [];
  const warnings = [];
  const put = (s, line) => s.split('\n').forEach((l, i) => { out.push(l); lines.push(line + i); });
  const fixed = (s, line) => s.split('\n').forEach((l) => { out.push(l); lines.push(line); });

  const begin = code.slice(0, o.body.from).lastIndexOf('\\begin');
  put(src.slice(0, begin).replace(/\n$/, ''), 1);
  const top = lineOf(begin);
  const title = commands(code, { from: o.body.from, to: o.body.to }, 'midashi', '{')[0];
  const head = title ? src.slice(title.list[0].from, title.list[0].to).replace(/(^|[^\\])%.*\n?/g, '$1').trim() : escape(name);
  fixed('\\begin{document}\n\\setlength{\\parindent}{0pt}', top);
  const titleLine = title ? lineOf(title.from) : top;
  fixed(`\\midashi{${head} 解答用紙}`, titleLine);
  fixed(`\\kimeiran${o.total ? '\\hfill\\underline{\\makebox[4zw]{}}／\\haitengoukei 点' : ''}`, titleLine);

  let n = 0;
  for (const d of o.daimon) {
    const at = lineOf(d.from);
    fixed('', at);
    if (d.number !== null) {
      if (d.number !== n + 1) fixed(`\\setcounter{daimon}{${d.number - 1}}`, at);
      n = d.number;
      fixed(`\\daimon${d.option ? `[${d.option}]` : ''}${d.total ? ` \\haiten{${d.total}}` : ''}\\par\\nopagebreak\\medskip`, at);
    }
    const boxes = boxesOf(d);
    let used = 0;
    boxes.forEach(({ node, label }, i) => {
      const line = lineOf(node.from);
      const { w, h } = frameOf(src, node, code);
      used += w;
      const next = boxes[i + 1];
      const wrap = !next || used + frameOf(src, next.node, code).w > 1.001;
      const blanks = commands(code, node, 'kotae', '[{').map((c) => c.list[1]);
      const parts = blanks.length ? blanks : kaitouOf(code, node);
      fixed(`\\kaitouwaku${w === 1 ? '' : `[${String(w).replace(/^0/, '')}\\linewidth]`}{${label}}{${h}}{%`, line);
      let any = false;
      parts.forEach((p, k) => {
        // 前後の空行を除き、もとの行との対応を保つ
        const raw = src.slice(p.from, p.to);
        const lead = /^(?:[ \t]*(?:%[^\n]*)?\n)*/.exec(raw)[0];
        const body = raw.slice(lead.length).trimEnd();
        if (!body.trim()) return;
        if (k && any) fixed(blanks.length ? '\\quad' : '\\par', line);
        any = true;
        put(body, lineOf(p.from + lead.length));
      });
      if (!any) warnings.push({ line, file: null, at: line, message: `${d.number === null ? '' : `大問${d.number} `}${label} の答えが原稿にありません`, fix: '問題のすぐ下に \\begin{kaitou}…\\end{kaitou} を書くと、解答用紙の解答にも入ります。', detail: '' });
      fixed(`}${wrap ? '\\par\\medskip' : '\\hfill'}`, line);
      if (wrap) used = 0;
    });
  }
  fixed('\n\\end{document}\n', lineOf(o.body.to));
  return { text: out.join('\n'), lines, warnings };
}
