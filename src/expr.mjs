// 先生が書いた数式（x^2-4x+3、2sin x、√(x+1)、\frac{1}{2}x など）を読み、値を求めたり LaTeX に直したりする。
// 式は配列の木で表す: ['n', 数] ['v', 文字] ['c', 'pi'|'e'] ['neg', a] ['+'|'-'|'*'|'/'|'^', a, b] ['f', 名前, 引数, 底・指数]
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9, '⁻': '-', 'ˣ': 'x', 'ⁿ': 'n' };
const FUNCS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, abs: Math.abs };
const NAMES = ['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'sqrt', 'abs', 'pi', 'theta'];

export function normalize(s) {
  return String(s).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻ˣⁿ]+/g, (m) => `^(${[...m].map((c) => SUP[c]).join('')})`)
    .normalize('NFKC').replace(/[−‐–—ー]/g, '-').replace(/[×·・⋅∙]/g, '*').replace(/÷/g, '/').replace(/[≦≤⩽]/g, '<=').replace(/[≧≥⩾]/g, '>=')
    .replace(/\\(?:leqq?|le|leqslant)(?![a-zA-Z])/g, '<=').replace(/\\(?:geqq?|ge|geqslant)(?![a-zA-Z])/g, '>=')
    .replace(/\\(?:left|right|displaystyle|,|;|!|:| )/g, ' ').replace(/\\(?:times|cdot)(?![a-zA-Z])/g, '*').replace(/\\div(?![a-zA-Z])/g, '/')
    .replace(/\\[dt]?frac(?![a-zA-Z])/g, '\\frac').replace(/\$/g, '').replace(/、/g, ',').replace(/\*\*/g, '^');
}

const bad = (message) => { throw new Error(message); };
function tokens(s) {
  const out = [];
  const src = normalize(s);
  for (let i = 0; i < src.length;) {
    const rest = src.slice(i);
    let m;
    if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(rest))) out.push({ t: 'n', v: m[0] });
    else if ((m = /^\\?([a-zA-Z]+)/.exec(rest))) {
      const slash = rest[0] === '\\';
      const name = NAMES.find((n) => m[1].startsWith(n)) || (slash && m[1] === 'frac' ? 'frac' : null);
      if (slash && !name) bad(`「${m[0]}」は、ここでは使えません。`);
      const w = name || m[1][0];
      out.push({ t: 'w', v: w });
      i += w.length + (slash ? 1 : 0);
      continue;
    } else if ((m = /^[πθ√]/.exec(rest))) out.push({ t: 'w', v: { π: 'pi', θ: 'theta', '√': 'sqrt' }[m[0]] });
    else if ((m = /^[-+*/^_()|[\]{},!]/.exec(rest))) out.push({ t: m[0] });
    else bad(`「${rest[0]}」は、式の中では使えません。`);
    i += m[0].length;
  }
  return out;
}

export function parse(s) {
  const list = tokens(s);
  if (!list.length) bad('式が空です。');
  let i = 0;
  let abs = 0; // 開いている | の数
  const at = () => (list[i] ? list[i].t : '');
  const word = () => (at() === 'w' ? list[i].v : '');
  const eat = (t) => { if (at() !== t) bad(t === ')' || t === '}' ? 'かっこが閉じていません。' : t === '|' ? '絶対値の | が閉じていません。' : '式の書き方を確かめてください。'); i++; };
  const isFunc = () => ['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'abs'].includes(word());
  const starts = () => ['n', 'w', '(', '{'].includes(at()) || (at() === '|' && !abs);

  function sum() {
    let a = product();
    while (at() === '+' || at() === '-') { const op = at(); i++; a = [op, a, product()]; }
    return a;
  }
  function product() {
    let a = signed();
    for (;;) {
      if (at() === '*' || at() === '/') { const op = at(); i++; a = [op, a, signed()]; } else if (starts()) a = ['*', a, power()];
      else return a;
    }
  }
  function signed() {
    if (at() === '-') { i++; return ['neg', signed()]; }
    if (at() === '+') { i++; return signed(); }
    return power();
  }
  function power() {
    const a = atom();
    if (at() !== '^') return a;
    i++;
    return ['^', a, exponent()];
  }
  function exponent() { // x^2、x^{-1}、x^-1。x^23 は x の 23 乗と読む
    if (at() === '-') { i++; return ['neg', exponent()]; }
    const a = atom();
    if (at() === '^') { i++; return ['^', a, exponent()]; }
    return a;
  }
  const group = (close) => { const held = abs; abs = 0; const a = sum(); abs = held; eat(close); return a; };
  const braced = () => { if (at() === '{') { i++; return group('}'); } return atom(); };
  function argument() { // sin 2x、sin(x+1)、log x。かっこがなければ、続くかけ算のところまで
    if (at() === '(') { i++; return group(')'); }
    if (at() === '-') { i++; return ['neg', argument()]; }
    if (!starts() || isFunc()) bad('sin や log のうしろに、式がありません。');
    let a = power();
    while (['n', 'w'].includes(at()) && !isFunc()) a = ['*', a, power()];
    return a;
  }
  function atom() {
    const tok = list[i];
    if (!tok) bad('式が途中で終わっています。');
    i++;
    if (tok.t === 'n') return ['n', Number(tok.v), tok.v];
    if (tok.t === '(') return group(')');
    if (tok.t === '{') return group('}');
    if (tok.t === '|') { abs++; const a = sum(); abs--; eat('|'); return ['f', 'abs', a]; }
    if (tok.t !== 'w') bad('式の書き方を確かめてください。');
    const w = tok.v;
    if (w === 'pi') return ['c', 'pi'];
    if (w === 'e') return ['c', 'e'];
    if (w === 'theta') return ['v', 'θ'];
    if (w === 'frac') { const a = braced(); return ['/', a, braced()]; }
    if (w === 'sqrt') {
      if (at() === '[') { i++; const n = group(']'); return ['f', 'sqrt', braced(), n]; }
      return ['f', 'sqrt', braced()];
    }
    if (w.length === 1) return ['v', w];
    let base = null;
    let pow = null;
    for (;;) {
      if (at() === '_' && w === 'log' && !base) { i++; base = braced(); } else if (at() === '^' && !pow) { i++; pow = at() === '-' ? exponent() : braced(); } else break;
    }
    const f = ['f', w === 'ln' ? 'log' : w, argument(), ...(base ? [base] : [])];
    return pow ? ['^', f, pow] : f;
  }
  const a = sum();
  if (i < list.length) bad(at() === ')' || at() === '}' ? 'かっこが多すぎます。' : at() === '|' ? '絶対値の | が閉じていません。' : '式の書き方を確かめてください。');
  return a;
}

export function value(a, vars = {}) {
  switch (a[0]) {
    case 'n': return a[1];
    case 'c': return a[1] === 'pi' ? Math.PI : Math.E;
    case 'v': return a[1] in vars ? vars[a[1]] : NaN;
    case 'neg': return -value(a[1], vars);
    case '+': return value(a[1], vars) + value(a[2], vars);
    case '-': return value(a[1], vars) - value(a[2], vars);
    case '*': return value(a[1], vars) * value(a[2], vars);
    case '/': return value(a[1], vars) / value(a[2], vars);
    case '^': return value(a[1], vars) ** value(a[2], vars);
    default: {
      const x = value(a[2], vars);
      if (a[1] === 'log') return a[3] ? Math.log(x) / Math.log(value(a[3], vars)) : Math.log(x);
      if (a[1] === 'sqrt') {
        if (!a[3]) return Math.sqrt(x);
        const n = value(a[3], vars);
        return x < 0 && n % 2 === 1 ? -((-x) ** (1 / n)) : x ** (1 / n);
      }
      return FUNCS[a[1]](x);
    }
  }
}
export const letters = (a) => [...new Set(a[0] === 'v' ? [a[1]] : a.slice(1).filter(Array.isArray).flatMap(letters))];

// ---- LaTeX に直す ----
const RANK = { '+': 1, '-': 1, neg: 1, '*': 2, '/': 4, '^': 3, f: 2.5, n: 5, c: 5, v: 5 };
const rank = (a) => (a[0] === 'f' && (a[1] === 'sqrt' || a[1] === 'abs') ? 5 : RANK[a[0]]);
const wrap = (a, min, small) => (rank(a) < min ? `\\left(${tex(a, small)}\\right)`.replace(/\\left\(([^\\]*)\\right\)/, '($1)') : tex(a, small));
export function tex(a, small = false) {
  switch (a[0]) {
    case 'n': return a[2] || String(a[1]);
    case 'c': return a[1] === 'pi' ? '\\pi' : 'e';
    case 'v': return a[1] === 'θ' ? '\\theta' : a[1];
    case 'neg': return `-${wrap(a[1], 2, small)}`;
    case '+': return `${tex(a[1], small)}+${wrap(a[2], a[2][0] === 'neg' ? 2 : 1, small)}`;
    case '-': return `${tex(a[1], small)}-${wrap(a[2], 2, small)}`;
    case '*': {
      const l = wrap(a[1], 2, small);
      const r = wrap(a[2], 2, small);
      const close = /^\d/.test(r) || (a[2][0] === '/' && /\d$/.test(l)) || (a[1][0] === 'f' && !['sqrt', 'abs'].includes(a[1][1]) && !/^[\\(]/.test(r));
      return close ? `${l}\\times ${r}` : `${l}${/\\[a-zA-Z]+$/.test(l) && /^[a-zA-Z]/.test(r) ? ' ' : ''}${r}`;
    }
    case '/': return `\\${small ? '' : 'd'}frac{${tex(a[1], small)}}{${tex(a[2], small)}}`;
    case '^': {
      const p = `^{${tex(a[2], true)}}`;
      if (a[1][0] === 'f' && ['sin', 'cos', 'tan'].includes(a[1][1])) return func(a[1], small, p);
      return `${a[1][0] === '/' ? `\\left(${tex(a[1], small)}\\right)` : wrap(a[1], 5, small)}${p}`;
    }
    default: return func(a, small, '');
  }
}
function func([, name, arg, extra], small, pow) {
  if (name === 'sqrt') return `\\sqrt${extra ? `[${tex(extra, true)}]` : ''}{${tex(arg, small)}}`;
  if (name === 'abs') return `\\left|${tex(arg, small)}\\right|`;
  const inner = rank(arg) < 2 || (arg[0] === '*' && /\\(?:sin|cos|tan|log|exp)/.test(tex(arg))) ? wrap(arg, 9, small) : tex(arg, small);
  return `\\${name}${extra ? `_{${tex(extra, true)}}` : ''}${pow}${/^[a-zA-Z\d]/.test(inner) ? ' ' : ''}${inner}`;
}

// 「0≦x≦3」「y>x^2」「x^2+y^2=4」を、式と記号に分ける → { sides: [式…], ops: ['<=', …] }
export function relation(s) {
  const parts = normalize(s).split(/(<=|>=|<|>|=)/);
  if (parts.some((p, i) => i % 2 === 0 && !p.trim())) bad(`「${s.trim()}」は、等号や不等号の片側が空です。`);
  return { sides: parts.filter((_, i) => i % 2 === 0).map(parse), ops: parts.filter((_, i) => i % 2 === 1) };
}
// かっこの外にある , で分ける
export function splitList(s) {
  const out = [''];
  let depth = 0;
  for (const c of String(s).replace(/[、，\n]/g, ',').replace(/（/g, '(').replace(/）/g, ')')) {
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === ',' && depth <= 0) out.push(''); else out[out.length - 1] += c;
  }
  return out.map((p) => p.trim()).filter(Boolean);
}
