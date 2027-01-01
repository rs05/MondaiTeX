'use strict';
// 原稿を読み、$・{ }・\begin と \end の対応がくずれている場所を探す。
// TeX は、閉じ忘れに気づいた場所（段落や文書の終わり）をエラーの行として出す。本当の場所を示すために使う。
// ここで見つけたものは、それだけではエラーにしない。TeX がエラーを出したときにだけ使う（texlog.js）。

const MATH_ENV = /^(?:equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math)\*?$/;
// 数式の途中に来たら、その前の $ が閉じられていないと考えてよい環境
const BLOCK_ENV = /^(?:document|itemize|enumerate|description|shoumon|kaitou|center|flushleft|flushright|quote|quotation|figure|table|multicols)\*?$/;
const TABLE_ENV = /^(?:tabular[xy]?|longtable)\*?$/;
const VERB_ENV = /^(?:verbatim|Verbatim|lstlisting|comment|filecontents)\*?$/;
// 数式の中でも、{ } の中が文章になる命令
const TEXT_CMD = /^(?:text\w*|mbox|hbox|fbox|parbox|makebox|intertext|shortintertext|kotae|section|subsection|midashi)$/;
const BREAK_CMD = /^(?:item|par|section|subsection|subsubsection|chapter|paragraph|daimon|midashi|newpage|clearpage)$/;
const DEFINES = /\\(?:(?:re|provide)?newcommand|renewcommand|providecommand|(?:re)?newenvironment|[egx]?def|DeclareMathOperator|newtheorem|DeclareRobustCommand|newcolumntype)\b/;
const TOKEN = /%.*|\\verb\*?([^A-Za-z*\s]).*?\1|\\(begin|end)\s*\{([^{}]*)\}|\\([A-Za-z@]+)|\\(.)|(\$\$?)|([{}&])|[ぁ-んァ-ヶ一-龠々]+/g;
const JA_NEXT = /^\s*[ぁ-んァ-ヶ一-龠々、。，．]/;

// 返り値: [{ type, line, end, … }]。line は直す行、end は TeX が気づくはずの行
//   dollar（stray: 始まりの $ がない）・display・brace・braceExtra・mathblank・mathdollar・envOpen・envMismatch・envEnd
function scan(text) {
  const lines = text.split(/\r?\n/);
  const issues = [];
  const stack = []; // { t: '$' | '$$' | '\\(' | '\\[' | '{' | 'env', line, … }
  let dollars = []; // この段落で見た $。{ line, stray（すぐ後が日本語）, ja・wrap（次の $ までに日本語・改行がある）, depth }
  let cmd = null; // 直前の命令。あとに続く { の持ち主
  let gap = '';
  let verb = null;
  let body = !/\\begin\s*\{document\}/.test(text); // \input されるファイルは、はじめから本文
  const add = (type, line, end, more) => { const i = { type, line, end, ...more }; issues.push(i); return i; };
  const top = () => stack[stack.length - 1];
  const inMath = (t) => t === '$' || t === '$$' || t === '\\(' || t === '\\[';

  // いまの場所が数式の中なら、その枠の位置。文章なら -1
  const math = () => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const f = stack[i];
      if (inMath(f.t)) return i;
      if (f.t === '{' && TEXT_CMD.test(f.cmd || '')) return -1;
      if (f.t === 'env') {
        if (MATH_ENV.test(f.name)) return i;
        if (BLOCK_ENV.test(f.name) || TABLE_ENV.test(f.name)) return -1;
      }
    }
    return -1;
  };
  // 段落の $ が奇数個のとき、対になっていない $ を1つ選ぶ。
  // 1つずつ除いてみて、残りを対にしたとき、文章（日本語や \\）が数式の中にいちばん入らないものを採る。
  const culprit = () => {
    let best = null;
    let min = Infinity;
    dollars.forEach((d, k) => {
      const rest = dollars.filter((_, i) => i !== k);
      let cost = d.stray ? 0.1 : 0;
      for (let i = 0; i + 1 < rest.length; i += 2) {
        for (const e of dollars.slice(dollars.indexOf(rest[i]), dollars.indexOf(rest[i + 1]))) cost += e.ja ? 1 : e.wrap ? 0.25 : 0;
      }
      if (cost <= min) { best = d; min = cost; }
    });
    return best;
  };
  // stack を at の位置まで片付け、閉じられていないものを記録する
  const unwind = (at, line) => {
    const left = stack.splice(at);
    const m = left.findIndex((f) => inMath(f.t));
    left.forEach((f, i) => {
      if (f.t === '$') {
        // $\frac{1}{2$ のような形なら、かっこの方が原因
        if (left[i + 1] && left[i + 1].t === '{' && !TEXT_CMD.test(left[i + 1].cmd || '') && dollars.length === 1) return;
        const d = culprit() || { line: f.line };
        add('dollar', d.line, line, { stray: !!d.stray });
      } else if (inMath(f.t)) add('display', f.line, line, { open: f.t });
      else if (f.t === '{' && (m < 0 || i < m || left[m].t !== '$' || dollars.length === 1)) add('brace', f.line, line, { cmd: f.cmd });
      else if (f.t === 'env') {
        for (let k = issues.length - 1; k >= 0; k--) if (issues[k].frame === f && issues[k].type === 'mathblank') issues.splice(k, 1);
        add('envOpen', f.name === 'document' ? line : f.line, line, { name: f.name });
      }
    });
    dollars = [];
  };
  // 段落や項目の切れ目。ここまでに数式が終わっていなければ、閉じ忘れ
  const boundary = (line) => {
    let base = 0;
    stack.forEach((f, i) => { if (f.t === 'env') base = i + 1; });
    const i = stack.findIndex((f, k) => k >= base && inMath(f.t));
    if (i >= 0) unwind(i, line);
    dollars = [];
  };
  const dollar = (line, rest) => {
    const at = math();
    const f = stack[at];
    if (f && f.t === 'env') { if (!f.dollar) { f.dollar = true; f.marks.push(add('mathdollar', line, line, { name: f.name, frame: f })); } return; }
    if (f && f.t !== '$') { add(f.t === '$$' ? 'display' : 'mathdollar', line, line, { open: f.t, name: f.t }); if (f.t === '$$') stack.splice(at); return; }
    dollars.push({ line, stray: JA_NEXT.test(rest), ja: false, wrap: false, depth: 0 });
    if (f) {
      const over = stack.slice(at + 1);
      if (over.length && !dollars.slice(0, -1).some((d) => d.ja)) {
        for (const b of over) {
          if (b.t === '{') add('brace', b.line, line, { cmd: b.cmd });
          else if (b.t === 'env') add('envOpen', b.line, line, { name: b.name });
        }
      }
      stack.splice(at);
    } else stack.push({ t: '$', line });
    dollars[dollars.length - 1].depth = stack.length;
  };

  for (let n = 1; n <= lines.length; n++) {
    const s = lines[n - 1];
    if (verb) { if (s.includes(`\\end{${verb}}`)) verb = null; continue; }
    if (!s.trim()) {
      const f = stack[math()];
      if (f && f.t === 'env') { if (!f.blank) { f.blank = true; f.marks.push(add('mathblank', n, n, { name: f.name, frame: f })); } } else boundary(n);
      cmd = null;
      continue;
    }
    const mark = (k) => { const d = dollars[dollars.length - 1]; if (d && d.depth === stack.length) d[k] = true; };
    mark('wrap');
    TOKEN.lastIndex = 0;
    let last = 0;
    for (let m; (m = TOKEN.exec(s));) {
      const tok = m[0];
      gap += s.slice(last, m.index);
      last = TOKEN.lastIndex;
      if (tok[0] === '%') break;
      const rest = s.slice(last);
      const def = stack.some((f) => f.def);
      if (m[2] === 'begin') {
        const name = m[3].trim();
        cmd = null;
        if (name === 'document') { body = true; stack.length = 0; dollars = []; }
        if (!body || def) continue;
        if (VERB_ENV.test(name)) { if (!rest.includes(`\\end{${name}}`)) verb = name; continue; }
        if (BLOCK_ENV.test(name)) { const f = stack[math()]; if (f && f.t === '$') boundary(n); }
        stack.push({ t: 'env', name, line: n, marks: [] });
      } else if (m[2] === 'end') {
        if (!body || def) continue;
        const name = m[3].trim();
        cmd = null;
        let at = stack.length - 1;
        while (at >= 0 && !(stack[at].t === 'env' && stack[at].name === name)) at--;
        if (at >= 0) {
          unwind(at + 1, n);
          for (const k of stack.pop().marks) k.end = n;
          if (name === 'document') return issues;
          continue;
        }
        if (name === 'document') { unwind(0, n); return issues; }
        let near = stack.length - 1;
        while (near >= 0 && stack[near].t !== 'env') near--;
        const f = stack[near];
        const later = f && (lines.slice(n).join('\n') + rest).includes(`\\end{${f.name}}`);
        if (f && f.name !== 'document' && !later) {
          unwind(near + 1, n);
          stack.pop();
          add('envMismatch', n, n, { name, open: f.name, from: f.line });
        } else add('envEnd', n, n, { name });
      } else if (m[4]) {
        cmd = m[4];
        gap = '';
        if (body && !def && BREAK_CMD.test(cmd)) boundary(n);
      } else if (m[5]) {
        cmd = null;
        if (!body || def) continue;
        if (m[5] === '\\') mark('ja');
        else if (m[5] === '(' || m[5] === '[') stack.push({ t: `\\${m[5]}`, line: n });
        else if (m[5] === ')' || m[5] === ']') {
          const at = math();
          const open = m[5] === ')' ? '\\(' : '\\[';
          if (at >= 0 && stack[at].t === open) { unwind(at + 1, n); stack.pop(); } else add('display', n, n, { open, lone: true });
        }
      } else if (m[6]) {
        cmd = null;
        if (!body || def) continue;
        if (tok === '$') dollar(n, rest);
        else {
          const f = stack[math()];
          if (f && f.t === '$') { dollar(n, ''); dollar(n, rest); } else if (f && f.t === '$$') { unwind(stack.indexOf(f) + 1, n); stack.pop(); } else if (f) dollar(n, rest); else stack.push({ t: '$$', line: n });
        }
      } else if (tok === '{') {
        const mine = /^\s*(?:\[[^\]]*\]|\s|\*|#\d)*$/.test(gap) ? cmd : null;
        const f = { t: '{', line: n, cmd: mine, def: def || DEFINES.test(s.slice(0, m.index)) };
        if (TEXT_CMD.test(mine || '') && math() >= 0) { f.outer = dollars; dollars = []; } // $…\text{ここの $ は別に数える}…$
        stack.push(f);
        cmd = null;
        gap = '';
      } else if (tok === '}') {
        let at = stack.length - 1;
        while (at >= 0 && stack[at].t !== '{' && stack[at].t !== 'env') at--;
        if (at < 0 || stack[at].t === 'env') { if (body) add('braceExtra', n, n); continue; }
        if (at < stack.length - 1) unwind(at + 1, n);
        const f = stack.pop();
        cmd = f.cmd; // \frac{1}{2} の2つ目のかっこも \frac のもの
        if (f.outer) dollars = f.outer;
        gap = '';
      } else if (tok === '&') {
        const f = stack[math()];
        if (f && f.t === '$' && stack.some((e) => e.t === 'env' && TABLE_ENV.test(e.name)) && top() === f) boundary(n);
      } else mark('ja');
      if (!/^[\\{}]/.test(tok)) cmd = null;
    }
    gap += s.slice(last);
  }
  let end = lines.length;
  while (end > 1 && !lines[end - 1].trim()) end--;
  unwind(0, end);
  return issues;
}

module.exports = { scan };
