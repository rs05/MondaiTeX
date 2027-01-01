// 大問を「ストック」として取り出し、ほかの教材に差し込む。画面（src/）とサーバーの両方で使う。
// ストックは1件が1つの .tex ファイルで、はじめのコメントに題名・単元・タグと、要るパッケージを書いておく。
import { blank, groupEnd, outline } from './outline.mjs';
import words from './texwords.js';

const { PACKAGES, BRINGS } = words;
const PRE = '% ---- 前書きに要るもの ----';
const BODY = '% ---- 本文 ----';
const FIELDS = { title: '題名', unit: '単元', tags: 'タグ', from: 'もと', date: '日付' };
const oneLine = (s) => String(s || '').replace(/[\s%]+/g, ' ').trim().slice(0, 120);
export const tagsOf = (s) => [...new Set(String(s || '').split(/[、,，\s　]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 12);

export function parseStock(text) {
  const src = text.replace(/\r\n?/g, '\n');
  const at = src.indexOf(`${BODY}\n`);
  const head = at < 0 ? '' : src.slice(0, at);
  const pre = head.indexOf(`${PRE}\n`);
  const out = { body: (at < 0 ? src : src.slice(at + BODY.length + 1)).replace(/^\n+|\s+$/g, ''), preamble: pre < 0 ? '' : head.slice(pre + PRE.length + 1).trim() };
  for (const [k, label] of Object.entries(FIELDS)) out[k] = (new RegExp(`^% ${label}:[ \\t]*(.*)$`, 'm').exec(head) || ['', ''])[1].trim();
  out.tags = tagsOf(out.tags);
  return out;
}
export function formatStock(s) {
  const head = Object.entries(FIELDS).map(([k, label]) => `% ${label}: ${k === 'tags' ? tagsOf([].concat(s.tags || []).join(' ')).join(', ') : oneLine(s[k])}`);
  return ['% MondaiTeX のストック（大問の部品）', ...head, PRE, ...(s.preamble ? [s.preamble.trim()] : []), BODY, s.body.trim(), ''].join('\n');
}

// ---- 前書き ----
const beginOf = (code) => { const m = /\\begin\s*\{document\}/.exec(code); return m ? m.index : 0; };
const has = (code, name) => new RegExp(`\\\\${name}(?![a-zA-Z@])`).test(code);
// 前書きを、1つずつの命令に分ける。{ kind: 'package' | 'define' | 'setup', names, text }
function preambleItems(src) {
  const code = blank(src);
  const end = beginOf(code) || (/\\documentclass|\\begin\s*\{document\}/.test(code) ? 0 : code.length);
  const out = [];
  const re = /\\(usepackage|RequirePackage|(?:re|provide)?newcommand|renewcommand|providecommand|DeclareMathOperator|newenvironment|renewenvironment|[egx]?def|newlength|newcounter|newsavebox|usetikzlibrary|usepgfplotslibrary|pgfplotsset|tikzset|tikzstyle|tcbuselibrary|tcbset|newtcolorbox|definecolor|colorlet|setlength|setcounter|newtheorem|theoremstyle)(?![a-zA-Z@])\*?/g;
  for (let m; (m = re.exec(code)) && m.index < end;) {
    // 命令の終わりまで、[..] と {..} を読む
    let i = m.index + m[0].length;
    const groups = [];
    if (/def$/.test(m[1])) { const g = code.indexOf('{', i); if (g < 0) break; groups.push(code.slice(i, g)); i = groupEnd(code, g); } else {
      for (;;) {
        const at = i + /^[ \t]*\n?[ \t]*/.exec(code.slice(i))[0].length;
        if (code[at] === '[') { const e = code.indexOf(']', at); if (e < 0) break; i = e + 1; continue; }
        if (code[at] === '{') { const e = groupEnd(code, at); if (e < 0) break; groups.push(code.slice(at + 1, e - 1)); i = e; continue; }
        if (code[at] === '\\' && !groups.length && m[1] !== 'usepackage') { const c = /^\\[a-zA-Z@]+/.exec(code.slice(at)); if (c) { groups.push(c[0]); i = at + c[0].length; continue; } }
        if (code[at] === '=' && m[1] === 'tikzstyle') { i = at + 1; continue; }
        break;
      }
    }
    if (i < 0 || !groups.length) continue;
    const text = src.slice(m.index, i);
    re.lastIndex = i;
    if (/package$/i.test(m[1])) {
      const names = groups[0].split(',').map((n) => n.trim()).filter(Boolean);
      const option = (/^\\\w+\s*(\[[^\]]*\])/.exec(text) || ['', ''])[1];
      for (const n of names) out.push({ kind: 'package', names: [n], text: `\\usepackage${option}{${n}}` });
    } else if (/library|set$|style|color|tcb/.test(m[1]) && !/^set/.test(m[1]) && m[1] !== 'newtcolorbox') out.push({ kind: 'setup', names: [m[1]], text, arg: groups[0].trim() });
    else if (/^(?:setlength|setcounter|theoremstyle)$/.test(m[1])) continue; // 教材ごとの見た目なので持ち運ばない
    else out.push({ kind: 'define', names: [groups[0].trim()], env: /environment|theorem|tcolorbox/.test(m[1]), text });
  }
  return out;
}
// 読み込むと使えるようになるパッケージも含めて
function loadedOf(items) {
  const set = new Set();
  const add = (p) => { if (!set.has(p)) { set.add(p); (BRINGS[p] || []).forEach(add); } };
  for (const i of items) if (i.kind === 'package') add(i.names[0]);
  return set;
}
const gives = (p, code) => PACKAGES[p] && (PACKAGES[p][0].some((c) => has(code, c.replace('*', ''))) || PACKAGES[p][1].some((e) => code.includes(`\\begin{${e}}`)));

// body を組むのに要る前書き。src は、もとの教材
export function needsOf(src, body) {
  const items = preambleItems(src);
  let code = blank(body);
  const take = new Set();
  // 定義が別の定義を使っていることがあるので、増えなくなるまで見る
  for (let more = true; more;) {
    more = false;
    for (const it of items) {
      if (take.has(it)) continue;
      const use = it.kind === 'define' ? (it.env ? code.includes(`\\begin{${it.names[0]}}`) : has(code, it.names[0].replace(/^\\/, '').replace(/[^a-zA-Z@].*$/s, '') || '-'))
        : it.kind === 'package' && gives(it.names[0], code);
      if (use) { take.add(it); code += `\n${blank(it.text)}`; more = true; }
    }
  }
  const got = loadedOf([...take]);
  const wanted = items.filter((it) => take.has(it) || (it.kind === 'setup' && (got.has('tikz') ? /tikz|pgf/.test(it.names[0]) && !(/pgfplots/.test(it.names[0]) && !got.has('pgfplots')) : false))
    || (it.kind === 'setup' && /color/.test(it.names[0]) && code.includes(it.arg)) || (it.kind === 'setup' && /tcb/.test(it.names[0]) && got.has('tcolorbox')));
  // 表にないパッケージは、要るかどうかわからないので、名前だけ伝える
  const unknown = items.filter((it) => it.kind === 'package' && !PACKAGES[it.names[0]] && !/^(?:geometry|enumitem|inputenc|fontenc|otf|bxpapersize|fancyhdr|lastpage|hyperref|pxjahyper|mathtools|empheq|calc|xparse|ifthen|comment|plext)$/.test(it.names[0])).map((it) => it.names[0]);
  return { preamble: wanted.map((it) => it.text).join('\n'), unknown };
}

// pos のある大問。大問のはじめにあるときは、前の大問ではなくその大問
const daimonAt = (o, pos) => o.daimon.findLast((x) => x.number !== null && pos >= x.from && pos <= x.to) || null;

// 保存するところ。選んだ文があればその行、なければカーソルのある大問。どちらもなければ null
export function pickPart(src, { from, to }) {
  if (src.slice(from, to).trim()) {
    const a = src.lastIndexOf('\n', from - 1) + 1;
    const b = src.indexOf('\n', src[to - 1] === '\n' ? to - 1 : to);
    return { from: a, to: b < 0 ? src.length : b, number: null };
  }
  const o = outline(src);
  const d = daimonAt(o, from);
  if (!d) return null;
  return { ...d.block(src), number: d.number };
}

// ---- 差し込み ----
// 返り値: { changes, line（入れた行）, conflicts（同じ名前で中身のちがう定義）, mondaitex（読み込みを足したか） }
export function planStock(src, pos, stock) {
  const code = blank(src);
  const begin = beginOf(code);
  const whole = /\\begin\s*\{document\}/.test(code);
  const here = preambleItems(src);
  const loaded = loadedOf(here);
  const add = [];
  const conflicts = [];
  for (const it of preambleItems(`${stock.preamble}\n\\begin{document}`)) {
    if (it.kind === 'package') { if (!loaded.has(it.names[0])) add.push(it.text); continue; }
    if (it.kind === 'setup') { if (!here.some((h) => h.kind === 'setup' && h.text.replace(/\s/g, '') === it.text.replace(/\s/g, ''))) add.push(it.text); continue; }
    const same = here.find((h) => h.kind === 'define' && h.names[0] === it.names[0]);
    if (!same) add.push(it.text);
    else if (same.text.replace(/\s/g, '') !== it.text.replace(/\s/g, '')) conflicts.push(it.names[0]);
  }
  const reads = () => add.some((t) => t.includes('{mondaitex}'));
  if (!loaded.has('mondaitex') && !reads() && gives('mondaitex', blank(stock.body))) add.push('\\usepackage{mondaitex}');
  const mondaitex = reads();
  const changes = [];
  if (whole && add.length) changes.push({ from: src.lastIndexOf('\n', begin - 1) + 1, to: src.lastIndexOf('\n', begin - 1) + 1, insert: `${add.join('\n')}\n` });
  // カーソルのある大問のうしろ。大問の外なら、本文の最後
  const o = outline(src);
  const d = daimonAt(o, pos);
  let at;
  let text;
  if (d && d.to !== o.body.to) {
    at = d.block(src).to;
    text = `\n\n${stock.body}`;
  } else {
    at = o.body.from + src.slice(o.body.from, o.body.to).trimEnd().length;
    text = `${src.slice(0, at).trim() ? '\n\n' : ''}${stock.body}${at === o.body.to ? '\n' : ''}`;
  }
  changes.push({ from: at, to: at, insert: text });
  const before = src.slice(0, at) + text.slice(0, text.length - text.trimStart().length);
  return { changes, conflicts, mondaitex, line: before.split('\n').length + (changes.length > 1 ? changes[0].insert.split('\n').length - 1 : 0) };
}

// 1件だけを組んで見せるための原稿
export function stockPage(stock) {
  const pre = stock.preamble.includes('{mondaitex}') ? stock.preamble : `${stock.preamble}\n\\usepackage{mondaitex}`;
  return `\\documentclass[uplatex,dvipdfmx,11pt,nomag*]{jsarticle}\n\\usepackage[dvipdfmx,papersize={170mm,400mm},margin=8mm]{geometry}\n${pre}\n\\pagestyle{empty}\n\\begin{document}\n${stock.body}\n\\end{document}\n`;
}
