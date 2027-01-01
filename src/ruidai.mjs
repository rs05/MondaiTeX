// 類題づくり。問題の型ごとに、係数を変えた問題と答えを作る。答えは分数と根号のまま、正確に計算する。画面に依存しない部分。
import { blank, groupEnd, headEnd, outline } from '../app/outline.mjs';
import { planStock } from '../app/stock.mjs';
import { letters, relation, value } from './expr.mjs';

// ---- 乱数（同じ種なら同じ問題） ----
export function random(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (a, b) => a + Math.floor(next() * (b - a + 1));
  return { int, pick: (list) => list[int(0, list.length - 1)], nz: (a, b) => { let v; do v = int(a, b); while (!v); return v; }, sign: () => (next() < 0.5 ? -1 : 1) };
}

// ---- 分数・根号 ----
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
const lcm = (a, b) => Math.abs(a * b) / gcd(a, b);
const Q = (n, d = 1) => { const g = gcd(n, d) || 1; const s = d < 0 ? -1 : 1; return { n: s * n / g, d: s * d / g }; };
const plus = (a, b) => Q(a.n * b.d + b.n * a.d, a.d * b.d);
const times = (a, b) => Q(a.n * b.n, a.d * b.d);
const q = (v) => (typeof v === 'number' ? Q(v) : v);
const T = (v) => { const { n, d } = q(v); return d === 1 ? String(n) : `${n < 0 ? '-' : ''}\\dfrac{${Math.abs(n)}}{${d}}`; };
const root = (n) => { let k = 1; for (let i = 2; i * i <= n; i++) while (n % (i * i) === 0) { n /= i * i; k *= i; } return [k, n]; }; // √n = k√m
// 有理数 c × √n
function surd(c, n) {
  const [k, m] = root(n);
  const v = times(q(c), Q(k));
  if (m === 1 || !v.n) return T(v);
  const a = Math.abs(v.n);
  const top = `${a === 1 ? '' : a}\\sqrt{${m}}`;
  return `${v.n < 0 ? '-' : ''}${v.d === 1 ? top : `\\dfrac{${top}}{${v.d}}`}`;
}
const pow = (v, n) => (n === 1 ? v : `${v}^${n > 9 ? `{${n}}` : n}`);
// 係数の並び（次数の高い順）→ 式
function P(coefs, v = 'x') {
  let s = '';
  coefs.map(q).forEach((c, i) => {
    if (!c.n) return;
    const k = coefs.length - 1 - i;
    const one = k && Math.abs(c.n) === 1 && c.d === 1;
    const t = T({ n: Math.abs(c.n), d: c.d });
    s += `${c.n < 0 ? '-' : s ? '+' : ''}${one ? '' : t}${k ? pow(v, k) : ''}`;
  });
  return s || '0';
}
// [[係数, 文字], …] → 式（3x-2y など）
const sum = (list) => list.reduce((s, [c, v]) => { const { n, d } = q(c); if (!n) return s; const t = T({ n: Math.abs(n), d }); return `${s}${n < 0 ? '-' : s ? '+' : ''}${v && t === '1' ? '' : t}${v}`; }, '') || '0';
const par = (v) => (q(v).n < 0 ? `(${T(v)})` : T(v));
const shift = (v, h) => (h ? `(${v}${h > 0 ? '-' : '+'}${Math.abs(h)})` : v); // x-h
const sq = (v, h) => (h ? `${shift(v, h)}^2` : `${v}^2`);
const factor = (a, b) => `(${P([a, b])})`;
const tail = (v) => { const { n } = q(v); return n ? `${n > 0 ? '+' : ''}${T(v)}` : ''; };
const evalP = (coefs, x) => coefs.reduce((s, c) => plus(times(s, q(x)), q(c)), Q(0));
const comma = ',\\ ';
const M = (s) => `$${s}$`;
const perm = (n, r) => { let v = 1; for (let i = 0; i < r; i++) v *= n - i; return v; };
const comb = (n, r) => perm(n, r) / perm(r, r);

const TRIG = { // 度 → [sin, cos] を [係数, 根号の中]（2で割る前）で
  30: [[1, 1], [1, 3]], 45: [[1, 2], [1, 2]], 60: [[1, 3], [1, 1]], 90: [[2, 1], [0, 1]], 120: [[1, 3], [-1, 1]], 135: [[1, 2], [-1, 2]], 150: [[1, 1], [-1, 3]],
};

// ---- 型の一覧 ----
// make(r, m) は { q 問題, a 答え }。m は使う数の大きさ。f: true なら q は式だけ、そうでなければ文。
// ask は、まとめて出すときの大問の文。is(c) は、いまの問題がこの型かどうか（c は下の clues）
const poly = (c, n) => c.p && c.p.length === n + 1;
const isQuad = (c) => poly(c, 2);
const eq = (c) => c.ops.length === 1 && c.ops[0] === '=';
const noEq = (c) => c.ast && !c.ops.length;
const less = (c) => c.ops.length === 1 && c.ops[0] !== '=';
const says = (c, re) => re.test(c.say);
const disc = ([c, b, a]) => b * b - 4 * a * c;
const square = (v) => v >= 0 && Number.isInteger(Math.sqrt(v));
const product = (c, test) => { // (ax+b)(cx+d) の形
  const a = c.ast;
  if (!a || c.ops.length) return false;
  const two = a[0] === '*' ? [a[1], a[2]] : a[0] === '^' && a[2][0] === 'n' && a[2][1] === 2 ? [a[1], a[1]] : null;
  if (!two) return false;
  const [l, r] = two.map((t) => polyOf(t));
  return !!l && !!r && l.length === 2 && r.length === 2 && test([l[1], l[0]], [r[1], r[0]]);
};

export const TOPICS = [
  // 中1
  { id: 'seifu', unit: '中1 正負の数', name: '正負の数の計算', ask: '次の計算をせよ。', f: true,
    is: (c) => noEq(c) && !c.letters.length && !/sqrt|log|sum|int/.test(c.tex) && says(c, /計算/),
    make(r, m) {
      const [a, b, d] = [r.nz(-m, m), r.nz(-m, m), r.nz(-m, m)];
      if (Math.abs(b) === 1 || Math.abs(d) === 1) return null;
      const n = Math.min(Math.abs(a), 9) + 1;
      return r.pick([
        () => ({ q: `${a}+${par(b)}\\times ${par(d)}`, a: M(a + b * d) }), () => ({ q: `${a}-${par(-Math.abs(b))}\\times ${par(d)}`, a: M(a + Math.abs(b) * d) }),
        () => ({ q: `(-${n})^2-${Math.abs(b * d)}\\div ${par(-Math.abs(d))}`, a: M(n * n + Math.abs(b)) }), () => ({ q: `-${n}^2+${par(b)}\\times ${par(d)}`, a: M(-n * n + b * d) }),
        () => ({ q: `${par(b * d)}\\div ${par(d)}-${par(a)}`, a: M(b - a) }),
      ])();
    } },
  { id: 'moji', unit: '中1 文字と式', name: '文字式の計算 2(3x-1)-3(x+4)', ask: '次の計算をせよ。', f: true,
    is: (c) => noEq(c) && poly(c, 1) && says(c, /計算|簡単/),
    make(r, m) { const [p, s] = [r.int(2, 5), r.nz(-5, 5)]; const [a, b, c, d] = [r.nz(-m, m), r.nz(-m, m), r.nz(-m, m), r.nz(-m, m)]; if (!(p * a + s * c)) return null; return { q: `${p}${factor(a, b)}${s > 0 ? '+' : '-'}${Math.abs(s) === 1 ? '' : Math.abs(s)}${factor(c, d)}`, a: M(P([p * a + s * c, p * b + s * d])) }; } },
  { id: 'houteishiki1', unit: '中1 一次方程式', name: '一次方程式 ax+b=cx+d', ask: '次の方程式を解け。', f: true,
    is: (c) => eq(c) && poly(c, 1) && !c.letters.includes('y'),
    make(r, m) { const [a, c, x, b] = [r.nz(-m, m), r.int(-m, m), r.int(-m, m), r.nz(-2 * m, 2 * m)]; const d = (a - c) * x + b; if (a === c || a - c === 1) return null; return { q: `${P([a, b])}=${P([c, d])}`, a: `${M(`${P([a - c, 0])}=${d - b}`)} より ${M(`x=${x}`)}` }; } },
  { id: 'hirei', unit: '中1 比例と反比例', name: '比例の式を求める', ask: '次の問いに答えよ。', is: (c) => says(c, /比例/) && !says(c, /反比例|2乗/),
    make(r, m) { const [a, x] = [r.nz(-m, m), r.nz(-6, 6)]; return { q: `$y$ は $x$ に比例し、$x=${x}$ のとき $y=${a * x}$ である。$y$ を $x$ の式で表せ。`, a: `$y=ax$ に $x=${x}${comma}y=${a * x}$ を代入して $a=${a}$。よって $y=${P([a, 0])}$` }; } },
  { id: 'hanpirei', unit: '中1 比例と反比例', name: '反比例の式を求める', ask: '次の問いに答えよ。', is: (c) => says(c, /反比例/),
    make(r, m) { const [x, y] = [r.nz(-6, 6), r.nz(-m, m)]; const a = x * y; return { q: `$y$ は $x$ に反比例し、$x=${x}$ のとき $y=${y}$ である。$y$ を $x$ の式で表せ。`, a: `$y=\\dfrac{a}{x}$ に $x=${x}${comma}y=${y}$ を代入して $a=${a}$。よって $y=${a < 0 ? '-' : ''}\\dfrac{${Math.abs(a)}}{x}$` }; } },
  // 中2
  { id: 'shiki2', unit: '中2 式の計算', name: '2種類の文字の計算 2(3x-y)-3(x+2y)', ask: '次の計算をせよ。', f: true,
    is: (c) => noEq(c) && c.letters.length === 2 && says(c, /計算|簡単/),
    make(r, m) { const [p, s] = [r.int(2, 5), r.nz(-5, 5)]; const [a, b, c, d] = [r.nz(-m, m), r.nz(-m, m), r.nz(-m, m), r.nz(-m, m)]; if (!(p * a + s * c) || !(p * b + s * d)) return null; const g = (u, v) => `(${sum([[u, 'x'], [v, 'y']])})`; return { q: `${p}${g(a, b)}${s > 0 ? '+' : '-'}${Math.abs(s) === 1 ? '' : Math.abs(s)}${g(c, d)}`, a: M(sum([[p * a + s * c, 'x'], [p * b + s * d, 'y']])) }; } },
  { id: 'renritsu', unit: '中2 連立方程式', name: '連立方程式', ask: '次の連立方程式を解け。', f: true, is: (c) => c.system === '=',
    make(r, m) { const k = Math.min(m, 7); const [a, b, c, d, x, y] = [r.nz(1, k), r.nz(-k, k), r.nz(1, k), r.nz(-k, k), r.nz(-k, k), r.nz(-k, k)]; if (a * d === b * c) return null; const e = (u, v) => `${sum([[u, 'x'], [v, 'y']])}=${u * x + v * y}`; return { q: `\\begin{cases} ${e(a, b)} \\\\ ${e(c, d)} \\end{cases}`, a: M(`x=${x}${comma}y=${y}`) }; } },
  { id: 'chokusen', unit: '中2 一次関数', name: '2点を通る直線の式', ask: '次の問いに答えよ。', is: (c) => says(c, /2\s*点.*直線/),
    make(r, m) { const [a, b, x, w] = [r.nz(-5, 5), r.int(-m, m), r.int(-5, 3), r.int(1, 5)]; return { q: `2点 $(${x}${comma}${a * x + b})$、$(${x + w}${comma}${a * (x + w) + b})$ を通る直線の式を求めよ。`, a: `傾きは $\\dfrac{${a * (x + w) + b}-${par(a * x + b)}}{${x + w}-${par(x)}}=${a}$。よって $y=${P([a, b])}$` }; } },
  // 中3
  { id: 'tenkai1', unit: '中3 展開と因数分解', name: '展開 (x+a)(x+b)', ask: '次の式を展開せよ。', f: true,
    is: (c) => says(c, /展開/) && product(c, (p, s) => p[0] === 1 && s[0] === 1 && p[1] !== s[1] && p[1] !== -s[1]),
    make(r, m) { const [a, b] = [r.nz(-m, m), r.nz(-m, m)]; if (a === b || a === -b) return null; return { q: `${factor(1, a)}${factor(1, b)}`, a: M(P([1, a + b, a * b])) }; } },
  { id: 'tenkai2', unit: '中3 展開と因数分解', name: '展開 (x+a)²', ask: '次の式を展開せよ。', f: true, is: (c) => says(c, /展開/) && product(c, (p, s) => p[0] === 1 && s[0] === 1 && p[1] === s[1]),
    make(r, m) { const a = r.nz(-m, m); return { q: `${factor(1, a)}^2`, a: M(P([1, 2 * a, a * a])) }; } },
  { id: 'tenkai3', unit: '中3 展開と因数分解', name: '展開 (x+a)(x-a)', ask: '次の式を展開せよ。', f: true, is: (c) => says(c, /展開/) && product(c, (p, s) => p[0] === s[0] && p[1] === -s[1]),
    make(r, m) { const [a, k] = [r.int(1, m), r.pick([1, 1, 2, 3])]; if (gcd(a, k) > 1) return null; const s = r.sign(); return { q: `${factor(k, s * a)}${factor(k, -s * a)}`, a: M(P([k * k, 0, -a * a])) }; } },
  { id: 'insu1', unit: '中3 展開と因数分解', name: '因数分解 x²+bx+c', ask: '次の式を因数分解せよ。', f: true, is: (c) => says(c, /因数分解/) && isQuad(c) && c.p[2] === 1 && c.p[1] !== 0 && disc(c.p) !== 0,
    make(r, m) { const [a, b] = [r.nz(-m, m), r.nz(-m, m)]; if (a === b || a === -b) return null; return { q: P([1, a + b, a * b]), a: M(`${factor(1, Math.max(a, b))}${factor(1, Math.min(a, b))}`) }; } },
  { id: 'insu2', unit: '中3 展開と因数分解', name: '因数分解 x²±2ax+a²', ask: '次の式を因数分解せよ。', f: true, is: (c) => says(c, /因数分解/) && isQuad(c) && disc(c.p) === 0,
    make(r, m) { const [a, k] = [r.nz(-m, m), r.pick([1, 1, 1, 2, 3])]; if (gcd(a, k) > 1) return null; return { q: P([k * k, 2 * k * a, a * a]), a: M(`${factor(k, a)}^2`) }; } },
  { id: 'insu3', unit: '中3 展開と因数分解', name: '因数分解 x²-a²', ask: '次の式を因数分解せよ。', f: true, is: (c) => says(c, /因数分解/) && isQuad(c) && c.p[1] === 0 && c.p[0] < 0,
    make(r, m) { const [a, k] = [r.int(1, m + 2), r.pick([1, 1, 2, 3, 5])]; if (gcd(a, k) > 1) return null; return { q: P([k * k, 0, -a * a]), a: M(`${factor(k, a)}${factor(k, -a)}`) }; } },
  { id: 'heihokon', unit: '中3 平方根', name: '平方根の計算 √12+√27-√3', ask: '次の計算をせよ。', f: true, is: (c) => noEq(c) && !c.letters.length && /sqrt/.test(c.tex) && !/frac/.test(c.tex),
    make(r, m) { const n = r.pick([2, 3, 5, 6, 7]); const [a, b, c] = [r.int(2, 6), r.int(1, 6), r.int(1, 6)]; if (m < 6 && n > 5) return null; const [s, t] = [r.sign(), r.sign()]; const k = a + s * b + t * c; if (new Set([a, b, c]).size < 3) return null; const w = (v) => `\\sqrt{${v * v * n}}`; return { q: `${w(a)}${s > 0 ? '+' : '-'}${w(b)}${t > 0 ? '+' : '-'}${w(c)}`, a: `$${[[a, ''], [b, s > 0 ? '+' : '-'], [c, t > 0 ? '+' : '-']].map(([v, g]) => g + surd(1, v * v * n)).join('')}=${surd(k, n)}$` }; } },
  { id: 'yurika1', unit: '中3 平方根', name: '分母の有理化 a/√b', ask: '次の数の分母を有理化せよ。', f: true, is: (c) => noEq(c) && /^\\d?frac\{[^{}]*\}\{\d*\\sqrt\{\d+\}\}$/.test(c.tex),
    make(r, m) { const [a, n] = [r.int(1, 2 * m), r.pick([2, 3, 5, 6, 7, 8, 10, 12])]; return { q: `\\dfrac{${a}}{\\sqrt{${n}}}`, a: M(surd(Q(a, n), n)) }; } },
  { id: 'niji1', unit: '中3 二次方程式', name: '二次方程式（因数分解で解く）', ask: '次の方程式を解け。', f: true, is: (c) => eq(c) && isQuad(c) && square(disc(c.p)),
    make(r, m) { const [a, b] = [r.int(-m, m), r.nz(-m, m)]; const [s, t] = [Math.min(a, b), Math.max(a, b)]; return { q: `${P([1, -a - b, a * b])}=0`, a: `${M(`${s === t ? `${shift('x', s)}^2` : `${s === 0 ? 'x' : shift('x', s)}${t === 0 ? 'x' : shift('x', t)}`}=0`)} より ${M(`x=${s === t ? s : `${s}${comma}${t}`}`)}` }; } },
  { id: 'niji2', unit: '中3 二次方程式', name: '二次方程式（解の公式）', ask: '次の方程式を解け。', f: true, is: (c) => eq(c) && isQuad(c) && disc(c.p) > 0,
    make(r, m) {
      const [a, b, c] = [r.pick([1, 1, 2, 3]), r.nz(-m, m), r.nz(-m, m)];
      const D = b * b - 4 * a * c;
      if (D <= 0 || square(D) || gcd(gcd(a, b), c) > 1) return null;
      const [k, n] = root(D);
      const g = gcd(gcd(b, k), 2 * a);
      const [u, v, w] = [-b / g, k / g, 2 * a / g];
      const top = `${u}\\pm ${v === 1 ? '' : v}\\sqrt{${n}}`;
      return { q: `${P([a, b, c])}=0`, a: M(`x=${w === 1 ? top : `\\dfrac{${top}}{${w}}`}`) };
    } },
  { id: 'henka', unit: '中3 関数 y=ax²', name: '変化の割合', ask: '次の問いに答えよ。', is: (c) => says(c, /変化の割合/),
    make(r, m) { const [a, s, w] = [r.nz(-4, 4), r.int(-5, 4), r.int(1, Math.min(m, 6))]; const t = s + w; return { q: `関数 $y=${P([a, 0, 0])}$ で、$x$ の値が $${s}$ から $${t}$ まで増加するときの変化の割合を求めよ。`, a: `$\\dfrac{${a * t * t}-${par(a * s * s)}}{${t}-${par(s)}}=${a * (s + t)}$` }; } },
  { id: 'sanheihou', unit: '中3 三平方の定理', name: '直角三角形の辺の長さ', ask: '次の問いに答えよ。', is: (c) => says(c, /直角三角形|三平方/),
    make(r, m) { const [a, b] = [r.int(2, m + 2), r.int(2, m + 2)]; if (r.int(0, 1)) return { q: `直角をはさむ2辺の長さが $${a}$ cm、$${b}$ cm の直角三角形の斜辺の長さを求めよ。`, a: `$\\sqrt{${a}^2+${b}^2}=${surd(1, a * a + b * b)}$（cm）` }; const c = Math.max(a, b); const d = Math.min(a, b); if (c === d) return null; return { q: `斜辺の長さが $${c}$ cm、ほかの1辺の長さが $${d}$ cm の直角三角形の、残りの1辺の長さを求めよ。`, a: `$\\sqrt{${c}^2-${d}^2}=${surd(1, c * c - d * d)}$（cm）` }; } },
  // 数学I
  { id: 'tenkai4', unit: '数学I 数と式', name: '展開 (ax+b)(cx+d)', ask: '次の式を展開せよ。', f: true, is: (c) => says(c, /展開/) && product(c, () => true),
    make(r, m) { const k = Math.min(m, 7); const [a, b, c, d] = [r.int(1, 5), r.nz(-k, k), r.int(2, 5), r.nz(-k, k)]; if (a * d === b * c || a * d === -b * c || gcd(a, b) > 1 || gcd(c, d) > 1) return null; return { q: `${factor(a, b)}${factor(c, d)}`, a: M(P([a * c, a * d + b * c, b * d])) }; } },
  { id: 'tenkai5', unit: '数学I 数と式', name: '展開 (ax+b)²', ask: '次の式を展開せよ。', f: true, first: true, is: (c) => says(c, /展開/) && product(c, (p, s) => p[0] !== 1 && p[0] === s[0] && p[1] === s[1]),
    make(r, m) { const [a, b] = [r.int(2, 5), r.nz(-m, m)]; if (gcd(a, b) > 1) return null; return { q: `${factor(a, b)}^2`, a: M(P([a * a, 2 * a * b, b * b])) }; } },
  { id: 'insu4', unit: '数学I 数と式', name: '因数分解 ax²+bx+c（たすきがけ）', ask: '次の式を因数分解せよ。', f: true, is: (c) => says(c, /因数分解/) && isQuad(c),
    make(r, m) { const k = Math.min(m, 7); const [a, b, c, d] = [r.int(1, 3), r.nz(-k, k), r.int(2, 5), r.nz(-k, k)]; if (gcd(a, b) > 1 || gcd(c, d) > 1 || (a === c && Math.abs(b) === Math.abs(d)) || !(a * d + b * c)) return null; return { q: P([a * c, a * d + b * c, b * d]), a: M(`${factor(a, b)}${factor(c, d)}`) }; } },
  { id: 'yurika2', unit: '数学I 数と式', name: '分母の有理化 a/(√b±√c)', ask: '次の数の分母を有理化せよ。', f: true, is: (c) => noEq(c) && !c.letters.length && /sqrt/.test(c.tex) && /frac/.test(c.tex),
    make(r, m) { const list = [2, 3, 5, 6, 7, 10, 11]; const [b, c, a, s] = [r.pick(list), r.pick(list), r.int(1, m), r.sign()]; if (b <= c) return null; const k = Q(a, b - c); const g = s > 0 ? '-' : '+'; const inner = `\\sqrt{${b}}${g}\\sqrt{${c}}`; return { q: `\\dfrac{${a}}{\\sqrt{${b}}${s > 0 ? '+' : '-'}\\sqrt{${c}}}`, a: M(k.d === 1 ? (k.n === 1 ? inner : `${k.n}(${inner})`) : `\\dfrac{${k.n === 1 ? inner : `${k.n}(${inner})`}}{${k.d}}`) }; } },
  { id: 'futoushiki1', unit: '数学I 数と式', name: '1次不等式', ask: '次の不等式を解け。', f: true, is: (c) => less(c) && poly(c, 1),
    make(r, m) { const [a, c, b, d] = [r.nz(-m, m), r.int(-m, m), r.nz(-2 * m, 2 * m), r.nz(-2 * m, 2 * m)]; const k = a - c; if (!k || k === 1) return null; const op = r.pick(['<', '>', '\\leqq ', '\\geqq ']); const flip = { '<': '>', '>': '<', '\\leqq ': '\\geqq ', '\\geqq ': '\\leqq ' }; return { q: `${P([a, b])}${op}${P([c, d])}`, a: `${M(`${P([k, 0])}${op}${d - b}`)} より ${M(`x${k < 0 ? flip[op] : op}${T(Q(d - b, k))}`)}` }; } },
  { id: 'chouten', unit: '数学I 2次関数', name: '放物線の頂点', ask: '次の2次関数のグラフの頂点の座標を求めよ。', f: true, is: (c) => says(c, /頂点|平方完成/) && c.y && isQuad(c),
    make(r, m) { const [a, p, k] = [r.pick([1, 1, -1, 2, -2, 3]), r.nz(-5, 5), r.int(-m, m)]; return { q: `y=${P([a, -2 * a * p, a * p * p + k])}`, a: `$y=${a === 1 ? '' : a === -1 ? '-' : a}${sq('x', p)}${tail(k)}$ より、頂点は $(${p}${comma}${k})$` }; } },
  { id: 'saidai', unit: '数学I 2次関数', name: '2次関数の最大・最小（範囲つき）', ask: '次の関数の最大値と最小値を求めよ。', f: true, is: (c) => says(c, /最大|最小/) && (c.y || c.ast) && isQuad(c),
    make(r, m) {
      const [a, p, k, s, w] = [r.pick([1, 1, -1, 2, -2]), r.int(-3, 4), r.int(-m, m), r.int(-4, 3), r.int(2, 5)];
      const f = (x) => a * (x - p) ** 2 + k;
      const t = s + w;
      if (2 * p === s + t) return null; // 両端で同じ値になるものは避ける
      const xs = [s, t, ...(p > s && p < t ? [p] : [])];
      const hi = xs.reduce((u, v) => (f(v) > f(u) ? v : u));
      const lo = xs.reduce((u, v) => (f(v) < f(u) ? v : u));
      return { q: `y=${P([a, -2 * a * p, a * p * p + k])}\\ (${s}\\leqq x\\leqq ${t})`, a: `$y=${a === 1 ? '' : a === -1 ? '-' : a}${sq('x', p)}${tail(k)}$ より、$x=${hi}$ で最大値 $${f(hi)}$、$x=${lo}$ で最小値 $${f(lo)}$` };
    } },
  { id: 'futoushiki2', unit: '数学I 2次関数', name: '2次不等式', ask: '次の2次不等式を解け。', f: true, is: (c) => less(c) && isQuad(c),
    make(r, m) { const [u, v] = [r.int(-m, m), r.int(-m, m)]; if (u >= v) return null; const op = r.pick(['<', '>', '\\leqq ', '\\geqq ']); const inside = op === '<' || op === '\\leqq '; const less1 = /q/.test(op) ? '\\leqq ' : '<'; return { q: `${P([1, -u - v, u * v])}${op}0`, a: `${M(`${u ? shift('x', u) : 'x'}${v ? shift('x', v) : 'x'}${op}0`)} より ${M(inside ? `${u}${less1}x${less1}${v}` : `x${less1}${u}${comma}${v}${less1}x`)}` }; } },
  { id: 'sankakuhi', unit: '数学I 図形と計量', name: '三角比の相互関係', ask: '次の問いに答えよ。', is: (c) => /\\(?:sin|cos|tan)\s*\\theta\s*=/.test(c.all) && says(c, /求めよ|値/),
    make(r) {
      const [x, y, z] = r.pick([[3, 4, 5], [4, 3, 5], [5, 12, 13], [12, 5, 13], [8, 15, 17], [15, 8, 17], [7, 24, 25], [24, 7, 25]]);
      const f = (a, b) => `\\dfrac{${a}}{${b}}`;
      if (r.int(0, 1)) return { q: `$\\sin\\theta=${f(x, z)}$（$0^\\circ<\\theta<90^\\circ$）のとき、$\\cos\\theta$ と $\\tan\\theta$ の値を求めよ。`, a: `$\\cos^2\\theta=1-\\sin^2\\theta=${f(y * y, z * z)}$。$\\cos\\theta>0$ より $\\cos\\theta=${f(y, z)}$、$\\tan\\theta=\\dfrac{\\sin\\theta}{\\cos\\theta}=${f(x, y)}$` };
      return { q: `$\\cos\\theta=${f(x, z)}$（$0^\\circ<\\theta<90^\\circ$）のとき、$\\sin\\theta$ と $\\tan\\theta$ の値を求めよ。`, a: `$\\sin^2\\theta=1-\\cos^2\\theta=${f(y * y, z * z)}$。$\\sin\\theta>0$ より $\\sin\\theta=${f(y, z)}$、$\\tan\\theta=\\dfrac{\\sin\\theta}{\\cos\\theta}=${f(y, x)}$` };
    } },
  { id: 'yogen', unit: '数学I 図形と計量', name: '余弦定理で辺の長さ', ask: '次の問いに答えよ。', is: (c) => /triangle/.test(c.all) && (/\^\\circ/.test(c.all)) && says(c, /求めよ/) && !says(c, /面積|外接円/) && (c.all.match(/[abc]\s*=/g) || []).length === 2,
    make(r, m) { const [b, c, A] = [r.int(2, m), r.int(2, m), r.pick([60, 120])]; const s = A === 60 ? 1 : -1; const v = b * b + c * c - s * b * c; return { q: `$\\triangle\\mathrm{ABC}$ で $b=${b}$、$c=${c}$、$A=${A}^\\circ$ のとき、$a$ を求めよ。`, a: `余弦定理より $a^2=${b}^2+${c}^2-2\\cdot${b}\\cdot${c}\\cos${A}^\\circ=${v}$。$a>0$ より $a=${surd(1, v)}$` }; } },
  { id: 'seigen', unit: '数学I 図形と計量', name: '正弦定理で辺の長さ', ask: '次の問いに答えよ。', is: (c) => says(c, /正弦定理/) || (/triangle/.test(c.all) && (c.all.match(/[ABC]\s*=\s*\d+\s*\^\\circ/g) || []).length === 2 && !says(c, /面積/)),
    make(r, m) { const [A, B, a] = [r.pick([30, 45, 60, 120, 135]), r.pick([30, 45, 60]), r.int(2, m + 1)]; if (A === B || A + B >= 180) return null; const [[, sa]] = TRIG[A]; const [[, sb]] = TRIG[B]; return { q: `$\\triangle\\mathrm{ABC}$ で $a=${a}$、$A=${A}^\\circ$、$B=${B}^\\circ$ のとき、$b$ を求めよ。`, a: `正弦定理より $\\dfrac{${a}}{\\sin${A}^\\circ}=\\dfrac{b}{\\sin${B}^\\circ}$。よって $b=${surd(Q(a, sa), sa * sb)}$` }; } },
  { id: 'menseki', unit: '数学I 図形と計量', name: '三角形の面積（2辺とその間の角）', ask: '次の問いに答えよ。', is: (c) => /triangle/.test(c.all) && says(c, /面積/),
    make(r, m) { const [b, c, A] = [r.int(2, m + 2), r.int(2, m + 2), r.pick([30, 45, 60, 120, 135, 150])]; const [[, n]] = TRIG[A]; return { q: `$\\triangle\\mathrm{ABC}$ で $b=${b}$、$c=${c}$、$A=${A}^\\circ$ のとき、面積 $S$ を求めよ。`, a: `$S=\\dfrac{1}{2}\\cdot${b}\\cdot${c}\\sin${A}^\\circ=${surd(Q(b * c, 4), n)}$` }; } },
  { id: 'bunsan', unit: '数学I データの分析', name: '平均値と分散', ask: '次の問いに答えよ。', is: (c) => says(c, /分散|標準偏差/),
    make(r, m) { const list = Array.from({ length: 5 }, () => r.int(1, m + 3)); const s = list.reduce((a, b) => a + b, 0); if (s % 5) return null; const a = s / 5; const v = Q(list.reduce((t, x) => t + (x - a) ** 2, 0), 5); if (!v.n) return null; return { q: `5個の値 $${list.join(comma)}$ の平均値と分散を求めよ。`, a: `平均値は $${a}$、分散は $\\dfrac{1}{5}\\{${list.map((x) => `${par(x - a)}^2`).join('+')}\\}=${T(v)}$` }; } },
  // 数学A
  { id: 'junretsu', unit: '数学A 場合の数と確率', name: '順列', ask: '次の問いに答えよ。', is: (c) => says(c, /並べ|並び/),
    make(r, m) { const [n, k] = [r.int(5, Math.min(m + 2, 9)), r.int(2, 4)]; if (k >= n) return null; const [what, unit] = r.pick([['異なる', '冊の本'], ['異なる', '枚のカード']]); return { q: `${what}$${n}$${unit}から$${k}$${unit[0]}を選んで、1列に並べる方法は何通りあるか。`, a: `${M(`{}_{${n}}\\mathrm{P}_{${k}}=${perm(n, k)}`)}（通り）` }; } },
  { id: 'kumiawase', unit: '数学A 場合の数と確率', name: '組合せ', ask: '次の問いに答えよ。', is: (c) => says(c, /何通り/) && says(c, /選/),
    make(r, m) { const [n, k] = [r.int(5, Math.min(m + 3, 12)), r.int(2, 4)]; if (k >= n) return null; return { q: `$${n}$人の生徒から$${k}$人の委員を選ぶ方法は何通りあるか。`, a: `${M(`{}_{${n}}\\mathrm{C}_{${k}}=${comb(n, k)}`)}（通り）` }; } },
  { id: 'pc', unit: '数学A 場合の数と確率', name: '順列・組合せの値 ₙPᵣ ₙCᵣ', ask: '次の値を求めよ。', f: true, is: (c) => /^\{\}_\{?\d+\}?\s*(?:\\mathrm\{[PC]\}|[PC])_\{?\d\}?\s*=?$/.test(c.tex),
    make(r, m) { const [n, k, C] = [r.int(4, Math.min(m + 1, 12)), r.int(2, 4), r.int(0, 1)]; if (k >= n || (!C && n > 9)) return null; return { q: `{}_{${n}}\\mathrm{${C ? 'C' : 'P'}}_{${k}}`, a: M(C ? comb(n, k) : perm(n, k)) }; } },
  { id: 'saikoro', unit: '数学A 場合の数と確率', name: 'さいころ2個の確率', ask: '次の確率を求めよ。', is: (c) => says(c, /さいころ/),
    make(r) {
      const [name, ok] = r.pick([...[3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => [`目の和が$${k}$になる`, (a, b) => a + b === k]), ...[4, 5, 9, 10].map((k) => [`目の和が$${k}$以${k < 7 ? '下' : '上'}になる`, (a, b) => (k < 7 ? a + b <= k : a + b >= k)]),
        ...[3, 4, 5].map((k) => [`目の和が$${k}$の倍数になる`, (a, b) => (a + b) % k === 0]), ...[6, 12].map((k) => [`目の積が$${k}$になる`, (a, b) => a * b === k]), ['目の積が奇数になる', (a, b) => a * b % 2 === 1], ['目の差が$1$になる', (a, b) => Math.abs(a - b) === 1], ['同じ目が出る', (a, b) => a === b]]);
      let n = 0;
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (ok(a, b)) n++;
      return { q: `大小2個のさいころを同時に投げるとき、${name}確率を求めよ。`, a: `あてはまる目の出方は $${n}$ 通り。よって $${Q(n, 36).d === 36 ? T(Q(n, 36)) : `\\dfrac{${n}}{36}=${T(Q(n, 36))}`}$` };
    } },
  { id: 'tama', unit: '数学A 場合の数と確率', name: '玉を同時に取り出す確率', ask: '次の確率を求めよ。', is: (c) => says(c, /玉/) && says(c, /確率/),
    make(r, m) { const k = Math.min(m, 6); const [a, b] = [r.int(3, k + 1), r.int(2, k + 1)]; const all = comb(a + b, 2); const [name, n, how] = r.pick([['2個とも赤玉である', comb(a, 2), `{}_{${a}}\\mathrm{C}_{2}`], ['赤玉と白玉が1個ずつである', a * b, `${a}\\times ${b}`], ['2個とも同じ色である', comb(a, 2) + comb(b, 2), `{}_{${a}}\\mathrm{C}_{2}+{}_{${b}}\\mathrm{C}_{2}`]]); return { q: `赤玉$${a}$個、白玉$${b}$個が入った袋から、同時に2個の玉を取り出すとき、${name}確率を求めよ。`, a: `$\\dfrac{${how}}{{}_{${a + b}}\\mathrm{C}_{2}}=\\dfrac{${n}}{${all}}${Q(n, all).d === all ? '' : `=${T(Q(n, all))}`}$` }; } },
  { id: 'yakusu', unit: '数学A 数学と人間の活動（整数）', name: '最大公約数と最小公倍数', ask: '次の問いに答えよ。', is: (c) => says(c, /公約数|公倍数/),
    make(r, m) { const g = r.int(2, m + 3); const [a, b] = [r.int(2, 9), r.int(2, 9)]; if (gcd(a, b) > 1) return null; return { q: `$${g * a}$ と $${g * b}$ の最大公約数と最小公倍数を求めよ。`, a: `最大公約数は $${g}$、最小公倍数は $${lcm(g * a, g * b)}$` }; } },
  // 数学II
  { id: 'hukuso', unit: '数学II 複素数と方程式', name: '複素数の計算 (a+bi)(c+di)', ask: '次の計算をせよ。', f: true, is: (c) => noEq(c) && /(?<![a-zA-Z\\])i(?![a-zA-Z])/.test(c.tex) && !/int|lim/.test(c.tex),
    make(r, m) { const k = Math.min(m, 7); const [a, b, c, d] = [r.nz(-k, k), r.nz(-k, k), r.nz(-k, k), r.nz(-k, k)]; const g = (u, v) => sum([[u, ''], [v, 'i']]); return { q: `(${g(a, b)})(${g(c, d)})`, a: M(g(a * c - b * d, a * d + b * c)) }; } },
  { id: 'kaikeisu', unit: '数学II 複素数と方程式', name: '解と係数の関係', ask: '次の問いに答えよ。', is: (c) => /alpha/.test(c.all) && /beta/.test(c.all),
    make(r, m) { const [a, b, c] = [r.pick([1, 1, 2]), r.nz(-m, m), r.nz(-m, m)]; if (a === 2 && b % 2 === 0 && c % 2 === 0) return null; const [s, p] = [Q(-b, a), Q(c, a)]; const v = plus(times(s, s), times(Q(-2), p)); return { q: `2次方程式 $${P([a, b, c])}=0$ の2つの解を $\\alpha${comma}\\beta$ とするとき、$\\alpha^2+\\beta^2$ の値を求めよ。`, a: `$\\alpha+\\beta=${T(s)}$、$\\alpha\\beta=${T(p)}$ より $\\alpha^2+\\beta^2=(\\alpha+\\beta)^2-2\\alpha\\beta=${T(v)}$` }; } },
  { id: 'joyo', unit: '数学II 複素数と方程式', name: '剰余の定理', ask: '次の問いに答えよ。', is: (c) => says(c, /割った|割る/) && says(c, /余り/),
    make(r, m) { const k = Math.min(m, 7); const [a, b, c, x] = [r.int(-k, k), r.int(-k, k), r.nz(-k, k), r.nz(-3, 3)]; const co = [r.pick([1, 1, 2]), a, b, c]; return { q: `整式 $P(x)=${P(co)}$ を $${P([1, -x])}$ で割ったときの余りを求めよ。`, a: `剰余の定理より $P(${x})=${T(evalP(co, x))}$` }; } },
  { id: 'en', unit: '数学II 図形と方程式', name: '円の中心と半径', ask: '次の円の中心の座標と半径を求めよ。', f: true, is: (c) => says(c, /円/) && says(c, /中心/) && /x/.test(c.tex) && /y/.test(c.tex),
    make(r, m) { const k = Math.min(m, 6); const [a, b, R] = [r.nz(-k, k), r.nz(-k, k), r.int(1, k)]; const c = a * a + b * b - R * R; return { q: `x^2+y^2${sum([[1, ''], [-2 * a, 'x'], [-2 * b, 'y'], [c, '']]).slice(1)}=0`, a: `$${sq('x', a)}+${sq('y', b)}=${R * R}$ より、中心 $(${a}${comma}${b})$、半径 $${R}$` }; } },
  { id: 'sankakueq', unit: '数学II 三角関数', name: '三角方程式（0≦θ<2π）', ask: '$0\\leqq\\theta<2\\pi$ のとき、次の方程式を解け。', f: true, is: (c) => /\\(?:sin|cos|tan)\s*\\theta\s*=/.test(c.tex) && says(c, /解け|解き/),
    make(r) { const angle = (n, d) => { const v = Q(n, d); return v.n === 0 ? '0' : `${v.d === 1 ? '' : '\\dfrac{'}${v.n === 1 ? '' : v.n}\\pi${v.d === 1 ? '' : `}{${v.d}}`}`; }; const [q1, list] = r.pick([['\\sin\\theta=\\dfrac{1}{2}', [1, 5]], ['\\sin\\theta=-\\dfrac{1}{2}', [7, 11]], ['\\sin\\theta=\\dfrac{\\sqrt{3}}{2}', [2, 4]], ['\\sin\\theta=-\\dfrac{\\sqrt{3}}{2}', [8, 10]], ['\\cos\\theta=\\dfrac{1}{2}', [2, 10]], ['\\cos\\theta=-\\dfrac{1}{2}', [4, 8]], ['\\cos\\theta=\\dfrac{\\sqrt{3}}{2}', [1, 11]], ['\\cos\\theta=-\\dfrac{\\sqrt{3}}{2}', [5, 7]], ['\\tan\\theta=\\sqrt{3}', [2, 8]], ['\\tan\\theta=-\\sqrt{3}', [4, 10]], ['\\tan\\theta=\\dfrac{1}{\\sqrt{3}}', [1, 7]], ['\\tan\\theta=-\\dfrac{1}{\\sqrt{3}}', [5, 11]], ['\\sin\\theta=\\dfrac{1}{\\sqrt{2}}', [1.5, 4.5]], ['\\cos\\theta=-\\dfrac{1}{\\sqrt{2}}', [4.5, 7.5]], ['\\tan\\theta=1', [1.5, 7.5]], ['\\tan\\theta=-1', [4.5, 10.5]]]); return { q: q1, a: M(`\\theta=${list.map((v) => angle(2 * v, 12)).join(comma)}`) }; } },
  { id: 'shisueq', unit: '数学II 指数関数と対数関数', name: '指数方程式', ask: '次の方程式を解け。', f: true, is: (c) => eq(c) && /\^\{[^}]*x/.test(c.tex),
    make(r, m) { const b = r.pick([2, 2, 3, 5]); const e = r.int(-2, b === 2 ? 6 : 3); const [p, s] = [r.pick([1, 2, 3]), r.int(-Math.min(m, 5), Math.min(m, 5))]; if (p === 1 && s === 0) return null; const x = Q(e - s, p); const v = b ** Math.abs(e); return { q: `${b}^{${P([p, s])}}=${e < 0 ? `\\dfrac{1}{${v}}` : v}`, a: `$${b}^{${P([p, s])}}=${b}^{${e}}$ より $${P([p, s])}=${e}$。よって $x=${T(x)}$` }; } },
  { id: 'taisu', unit: '数学II 指数関数と対数関数', name: '対数の計算', ask: '次の計算をせよ。', f: true, is: (c) => noEq(c) && /log/.test(c.tex) && !/int|lim|'/.test(c.tex),
    make(r, m) { const b = r.pick([2, 2, 3, 5, 6, 10]); const k = r.int(1, b > 3 ? 2 : Math.min(m, 4)); const c = r.int(2, 9); const t = b ** k; if (r.int(0, 1)) { const v = Q(t, c); if (v.d === 1 && v.n === 1) return null; return { q: `\\log_{${b}}${c}+\\log_{${b}}${T(v)}`, a: `$\\log_{${b}}\\left(${c}\\times ${T(v)}\\right)=\\log_{${b}}${t}=${k}$` }; } if (t * c > 400) return null; return { q: `\\log_{${b}}${t * c}-\\log_{${b}}${c}`, a: `$\\log_{${b}}\\dfrac{${t * c}}{${c}}=\\log_{${b}}${t}=${k}$` }; } },
  { id: 'taisueq', unit: '数学II 指数関数と対数関数', name: '対数方程式', ask: '次の方程式を解け。', f: true, is: (c) => eq(c) && /log/.test(c.tex),
    make(r, m) { const [b, k, a, c] = [r.pick([2, 3, 5]), r.int(1, 3), r.pick([1, 1, 2]), r.nz(-m, m)]; const v = b ** k - c; if (v % a) return null; return { q: `\\log_{${b}}(${P([a, c])})=${k}`, a: `真数条件より $${P([a, c])}>0$。$${P([a, c])}=${b}^{${k}}$ より $x=${v / a}$（条件を満たす）` }; } },
  { id: 'bibun', unit: '数学II 微分法', name: '整関数の微分', ask: '次の関数を微分せよ。', f: true, is: (c) => says(c, /微分/) && c.p && c.p.length >= 3 && !/\)\^/.test(c.tex),
    make(r, m) { const co = [r.nz(-3, 4), r.int(-m, m), r.nz(-m, m), r.int(-m, m)]; return { q: `y=${P(co)}`, a: M(`y'=${P([3 * co[0], 2 * co[1], co[2]])}`) }; } },
  { id: 'sessen', unit: '数学II 微分法', name: '接線の方程式', ask: '次の問いに答えよ。', is: (c) => says(c, /接線/),
    make(r, m) { const k = Math.min(m, 6); const [co, x] = [[r.pick([1, 1, -1, 2]), r.int(-k, k), r.int(-k, k)], r.nz(-3, 3)]; const [a, b] = co; const y = evalP(co, x).n; const s = 2 * a * x + b; return { q: `曲線 $y=${P(co)}$ 上の点 $(${x}${comma}${y})$ における接線の方程式を求めよ。`, a: `$y'=${P([2 * a, b])}$ より、傾きは $${s}$。よって $y=${P([s, y - s * x])}$` }; } },
  { id: 'kyokuchi', unit: '数学II 微分法', name: '3次関数の極値', ask: '次の関数の極値を求めよ。', f: true, is: (c) => says(c, /極値|極大|極小/) && poly(c, 3),
    make(r, m) { const [u, v, a, k] = [r.int(-3, 2), r.int(-2, 4), r.pick([1, 1, -1, 2]), r.int(-m, m)]; if (u >= v || (a % 2 && (u + v) % 2)) return null; const co = [a, -3 * a * (u + v) / 2, 3 * a * u * v, k]; const [hi, lo] = a > 0 ? [u, v] : [v, u]; const f = (x) => T(evalP(co, x)); return { q: `y=${P(co)}`, a: `$y'=${3 * a === 1 ? '' : 3 * a}${u ? shift('x', u) : 'x'}${v ? shift('x', v) : 'x'}$ より、$x=${hi}$ で極大値 $${f(hi)}$、$x=${lo}$ で極小値 $${f(lo)}$` }; } },
  { id: 'teisekibun', unit: '数学II 積分法', name: '定積分', ask: '次の定積分を求めよ。', f: true, is: (c) => /\\int_/.test(c.tex),
    make(r, m) { const k = Math.min(m, 6); const [a, b, c, s, w] = [r.nz(-3, 6), r.int(-k, k), r.int(-k, k), r.int(-2, 2), r.int(1, 3)]; const F = [Q(a, 3), Q(b, 2), Q(c), Q(0)]; const v = plus(evalP(F, s + w), times(Q(-1), evalP(F, s))); return { q: `\\int_{${s}}^{${s + w}}(${P([a, b, c])})\\,dx`, a: `$\\left[${P(F)}\\right]_{${s}}^{${s + w}}=${T(v)}$` }; } },
  { id: 'menseki2', unit: '数学II 積分法', name: '放物線とx軸で囲まれた面積', ask: '次の放物線と $x$ 軸で囲まれた部分の面積 $S$ を求めよ。', f: true, is: (c) => says(c, /囲まれ/) && says(c, /面積/) && isQuad(c),
    make(r, m) { const [u, v, a] = [r.int(-4, 3), r.int(-3, 5), r.pick([1, -1, 1, -1, 2, -2])]; if (u >= v || v - u > Math.min(m, 6)) return null; const S = Q(Math.abs(a) * (v - u) ** 3, 6); const co = [a, -a * (u + v), a * u * v]; return { q: `y=${P(co)}`, a: `$x$ 軸との交点は $x=${u}${comma}${v}$。$S=\\displaystyle\\int_{${u}}^{${v}}${a > 0 ? '\\{' : ''}${a > 0 ? '-' : ''}(${P(co)})${a > 0 ? '\\}' : ''}\\,dx=${T(S)}$` }; } },
  // 数学B
  { id: 'tousa', unit: '数学B 数列', name: '等差数列の一般項', ask: '次の問いに答えよ。', is: (c) => says(c, /等差数列/) && says(c, /一般項/),
    make(r, m) { const [a, d, i, w] = [r.int(-2 * m, 2 * m), r.nz(-m, m), r.int(2, 5), r.int(2, 6)]; const at = (n) => a + (n - 1) * d; return { q: `第$${i}$項が $${at(i)}$、第$${i + w}$項が $${at(i + w)}$ である等差数列 $\\{a_n\\}$ の一般項を求めよ。`, a: `初項 $${a}$、公差 $${d}$ より $a_n=${P([d, a - d], 'n')}$` }; } },
  { id: 'tousawa', unit: '数学B 数列', name: '等差数列の和', ask: '次の問いに答えよ。', is: (c) => says(c, /等差数列/) && says(c, /和/),
    make(r, m) { const [a, d, n] = [r.int(-m, m), r.nz(-m, m), r.int(8, 20)]; const s = n * (2 * a + (n - 1) * d) / 2; return { q: `初項 $${a}$、公差 $${d}$ の等差数列の、初項から第$${n}$項までの和を求めよ。`, a: `$\\dfrac{${n}}{2}\\{2\\cdot${par(a)}+(${n}-1)\\cdot${par(d)}\\}=${s}$` }; } },
  { id: 'touhiwa', unit: '数学B 数列', name: '等比数列の和', ask: '次の問いに答えよ。', is: (c) => says(c, /等比数列/),
    make(r, m) { const [a, q1, n] = [r.nz(-Math.min(m, 5), Math.min(m, 5)), r.pick([2, 3, -2, -3]), r.int(4, 7)]; const s = a * (q1 ** n - 1) / (q1 - 1); return { q: `初項 $${a}$、公比 $${q1}$ の等比数列の、初項から第$${n}$項までの和を求めよ。`, a: q1 > 0 ? `$\\dfrac{${a}(${q1}^${n}-1)}{${q1}-1}=${s}$` : `$\\dfrac{${a}\\{1-(${q1})^${n}\\}}{1-(${q1})}=${s}$` }; } },
  { id: 'sigma', unit: '数学B 数列', name: '和の計算 Σ(ak+b)', ask: '次の和を求めよ。', f: true, is: (c) => /\\sum/.test(c.tex),
    make(r, m) { const [a, b] = [r.int(1, Math.min(m, 8)), r.nz(-m, m)]; const c = a + 2 * b; const g = gcd(a, c); const inner = c ? `(${P([a / g, c / g], 'n')})` : pow('n', 1); const k = Q(g, 2); const head = k.n === 1 ? (k.d === 1 ? '' : '\\dfrac{1}{2}') : T(k); return { q: `\\sum_{k=1}^{n}(${P([a, b], 'k')})`, a: `$${a === 1 ? '' : a}\\cdot\\dfrac{1}{2}n(n+1)${b > 0 ? '+' : '-'}${Math.abs(b) === 1 ? '' : Math.abs(b)}n=${c ? `${head}n${inner}` : P([Q(a, 2), 0, 0], 'n')}$`.replace('$\\cdot', '$') }; } },
  // 数学III
  { id: 'kyokugen', unit: '数学III 極限', name: '関数の極限（約分する形）', ask: '次の極限を求めよ。', f: true, is: (c) => /\\lim/.test(c.tex),
    make(r, m) { const [a, b] = [r.nz(-m, m), r.int(-m, m)]; if (a === b) return null; return { q: `\\lim_{x\\to ${a}}\\dfrac{${P([1, -a - b, a * b])}}{${P([1, -a])}}`, a: `$\\displaystyle\\lim_{x\\to ${a}}\\dfrac{${shift('x', a)}${b ? shift('x', b) : 'x'}}{${P([1, -a])}}=\\lim_{x\\to ${a}}${b ? shift('x', b) : 'x'}=${a - b}$` }; } },
  { id: 'gousei', unit: '数学III 微分法', name: '合成関数の微分 (ax+b)ⁿ', ask: '次の関数を微分せよ。', f: true, is: (c) => says(c, /微分/) && /\)\^/.test(c.tex),
    make(r, m) { const [a, b, n] = [r.nz(-5, 5), r.nz(-m, m), r.int(3, 6)]; if (a === 1) return null; return { q: `y=${factor(a, b)}^${n}`, a: `$y'=${n}${factor(a, b)}^${n - 1}\\cdot${par(a)}=${n * a}${factor(a, b)}^${n - 1}$` }; } },
  { id: 'sekibibun', unit: '数学III 微分法', name: '積の微分 (ax+b)eᵏˣ', ask: '次の関数を微分せよ。', f: true, is: (c) => says(c, /微分/) && /e\^/.test(c.tex),
    make(r, m) { const k = Math.min(m, 6); const [a, b, c] = [r.nz(-k, k), r.int(-k, k), r.pick([1, 2, 3, -1, -2])]; const e = `e^{${P([c, 0])}}`; const [u, v] = [a * c, a + b * c]; const t = (p, s) => (s ? factor(p, s) : P([p, 0])); return { q: `y=${t(a, b)}${e}`, a: M(`y'=${t(u, v)}${e}`) }; } },
  // 数学C
  { id: 'naiseki', unit: '数学C ベクトル', name: '内積（成分）', ask: '次の2つのベクトルの内積 $\\vec{a}\\cdot\\vec{b}$ を求めよ。', f: true, is: (c) => says(c, /内積/) && !says(c, /なす角/),
    make(r, m) { const [a, b, c, d] = [r.nz(-m, m), r.int(-m, m), r.nz(-m, m), r.int(-m, m)]; return { q: `\\vec{a}=(${a}${comma}${b})${comma}\\vec{b}=(${c}${comma}${d})`, a: `$${par(a).replace(/^\((.*)\)$/, '$1')}\\times ${par(c)}+${par(b)}\\times ${par(d)}=${a * c + b * d}$` }; } },
  { id: 'nasukaku', unit: '数学C ベクトル', name: 'ベクトルのなす角', ask: '次の2つのベクトルのなす角 $\\theta$ を求めよ。', f: true, is: (c) => says(c, /なす角/),
    make(r, m) { const k = Math.min(m, 5); const [a, b, c, d] = [r.nz(-k, k), r.int(-k, k), r.nz(-k, k), r.int(-k, k)]; const [dot, cr, l1, l2] = [a * c + b * d, a * d - b * c, a * a + b * b, c * c + d * d]; const g = dot === 0 ? 90 : Math.abs(dot) === Math.abs(cr) ? (dot > 0 ? 45 : 135) : 0; if (!g) return null; return { q: `\\vec{a}=(${a}${comma}${b})${comma}\\vec{b}=(${c}${comma}${d})`, a: `$\\vec{a}\\cdot\\vec{b}=${dot}$${g === 90 ? '' : `、$|\\vec{a}|=${surd(1, l1)}$、$|\\vec{b}|=${surd(1, l2)}$ より $\\cos\\theta=${g === 45 ? '' : '-'}\\dfrac{1}{\\sqrt{2}}$`}。よって $\\theta=${g}^\\circ$` }; } },
  { id: 'ookisa', unit: '数学C ベクトル', name: 'ベクトルの大きさ', ask: '次の問いに答えよ。', is: (c) => /\|\s*\\vec|\\left\|/.test(c.all) || ((says(c, /ベクトル/) || /\\vec/.test(c.all)) && says(c, /大きさ/)),
    make(r, m) { const k = Math.min(m, 6); const [a, b, c, d, s, t] = [r.int(-k, k), r.nz(-k, k), r.int(-k, k), r.nz(-k, k), r.int(1, 3), r.nz(-3, 3)]; const [x, y] = [s * a + t * c, s * b + t * d]; if (!x && !y) return null; const v = sum([[s, '\\vec{a}'], [t, '\\vec{b}']]); return { q: `$\\vec{a}=(${a}${comma}${b})$、$\\vec{b}=(${c}${comma}${d})$ のとき、$${v}$ の大きさを求めよ。`, a: `$${v}=(${x}${comma}${y})$ より、大きさは $${surd(1, x * x + y * y)}$` }; } },
];
const BY_ID = new Map(TOPICS.map((t) => [t.id, t]));
export const topic = (id) => BY_ID.get(id);
export const SIZES = { 小さめ: 5, ふつう: 9, 大きめ: 13 };

// n 問つくる。同じ問題と、avoid（もとの問題の式）は出さない
export function makeProblems(id, n, { seed = 1, size = 'ふつう', avoid = [] } = {}) {
  const t = topic(id);
  const r = random(seed);
  const squeeze = (s) => s.replace(/[\s$]|\\[,;! ]/g, '').replace(/\{(\w)\}/g, '$1');
  const seen = new Set(avoid.map(squeeze));
  const out = [];
  for (let i = 0; i < 4000 && out.length < n; i++) {
    const p = t.make(r, SIZES[size] || SIZES.ふつう);
    if (!p || seen.has(squeeze(p.q))) continue;
    seen.add(squeeze(p.q));
    out.push(p);
  }
  return out;
}

// ---- いまの問題の型を見分ける ----
// 式の木 → x の多項式の係数（次数の低い順）。多項式でなければ null
export function polyOf(a) {
  const trim = (p) => { while (p.length > 1 && Math.abs(p[p.length - 1]) < 1e-12) p.pop(); return p; };
  const join = (p, s, k) => trim(Array.from({ length: Math.max(p.length, s.length) }, (_, i) => (p[i] || 0) + k * (s[i] || 0)));
  const mul = (p, s) => { const o = Array(p.length + s.length - 1).fill(0); p.forEach((u, i) => s.forEach((v, j) => { o[i + j] += u * v; })); return trim(o); };
  if (a[0] === 'n') return [a[1]];
  if (a[0] === 'c') return [value(a)];
  if (a[0] === 'v') return a[1] === 'x' ? [0, 1] : null;
  if (a[0] === 'f') return letters(a).length ? null : [value(a)];
  const [p, s] = [polyOf(a[1]), a[2] ? polyOf(a[2]) : null];
  if (!p || (a[2] && !s)) return null;
  if (a[0] === 'neg') return p.map((v) => -v);
  if (a[0] === '+') return join(p, s, 1);
  if (a[0] === '-') return join(p, s, -1);
  if (a[0] === '*') return mul(p, s);
  if (a[0] === '/') return s.length === 1 ? p.map((v) => v / s[0]) : null;
  if (s.length === 1 && Number.isInteger(s[0]) && s[0] >= 0 && s[0] < 12) { let o = [1]; for (let i = 0; i < s[0]; i++) o = mul(o, p); return o; }
  return null;
}
const MATH = /\$([^$]+)\$|\\\(([^]+?)\\\)|\\\[([^]+?)\\\]/g;
// say は問題の文（大問の文も続ける）、text は型を見分ける問題そのもの
export function clues(text, say = text) {
  const c = { all: text, say: say.replace(MATH, ' '), tex: '', ast: null, ops: [], p: null, letters: [], y: false, system: '' };
  const found = (s) => [...s.matchAll(MATH)].map((m) => (m[1] || m[2] || m[3]).trim());
  const list = [...found(text), ...(say === text ? [] : found(say))];
  for (const raw of list) { // 型がわかる最初の式
    const tex = raw.replace(/\\displaystyle|\\(?:left|right)(?![a-zA-Z])/g, '').replace(/\\ ?\s*[(（][^()（）]*(?:\\leqq?|\\le|<|≦)[^()（）]*[)）]\s*$/, '').replace(/=\s*$/, '').trim(); // 「$x^2+5x+6=$ 空欄」の = は取る
    if (/\\begin\{cases\}/.test(tex)) return { ...c, tex, system: /[<>≦≧]|\\[lg]eq/.test(tex) ? '<' : '=' };
    if (!c.tex) c.tex = tex;
    try {
      const { sides, ops } = relation(tex.replace(/^y'?\s*=|^f\(x\)\s*=/, ''));
      const y = /^(?:y|f\(x\))\s*=/.test(tex);
      const ast = sides.length === 1 ? sides[0] : ['-', sides[0], sides[1]];
      Object.assign(c, { tex, ast, ops, y, p: polyOf(ast), letters: letters(ast) });
      if (!/^\\?(?:[a-zA-Z]|[a-zA-Z]=-?\d+)$/.test(tex)) return c; // x だけ、b=3 だけの式では決めない
    } catch { if (/\\(?:int|sum|lim|log|vec|sin|cos|tan|alpha)/.test(tex)) return { ...c, tex }; }
  }
  return c;
}
export function guess(text, say) {
  const c = clues(text, say);
  const list = [...TOPICS.filter((t) => t.first), ...TOPICS.filter((t) => !t.first)];
  // 文で決まる型は、式だけの型より先に見る
  const hit = [...list.filter((t) => !t.f), ...list.filter((t) => t.f)].find((t) => { try { return t.is(c); } catch { return false; } });
  return hit ? hit.id : null;
}

// ---- 原稿とのやりとり ----
// \daimon を使っていない原稿で、pos のところの enumerate の小問か段落を、大問とみて返す
function plainAt(code, body, pos) {
  if (pos < body.from || pos > body.to) return null;
  const open = [];
  let inner = null;
  for (const m of code.slice(0, body.to).matchAll(/\\(begin|end)\s*\{(?:enumerate|itemize|description|edaenumerate|tasks)\*?\}(?:\s*\[[^\]]*\])?|\\item(?![a-zA-Z@])(?:\s*\[[^\]]*\])?/g)) {
    if (m.index < body.from) continue;
    const env = open.at(-1);
    if (m[1] === 'begin') open.push({ from: m.index, item: null });
    else if (env) {
      if (env.item) { env.item.to = m.index; if (!inner && pos >= env.item.from && pos < m.index) inner = { item: env.item, from: open[0].from }; }
      if (m[1] === 'end') open.pop();
      else env.item = { from: m.index, textFrom: m.index + m[0].length, to: body.to, points: [], parts: 0 };
    }
  }
  const before = code.slice(body.from, inner ? inner.from : pos);
  const text = before.trimEnd();
  const gap = inner ? before.slice(text.length) : '';
  const from = body.from + (/\n[ \t]*\n[^]*\n[ \t]*\n/.test(gap) ? before.length : Math.max(0, ...[...text.matchAll(/\n[ \t]*\n|\\(?:sub)*section\*?\s*\{[^}]*\}/g)].map((m) => m.index + m[0].length)));
  const daimon = { number: null, from, textFrom: from, to: inner ? inner.item.to : body.to, items: inner ? [inner.item] : [], points: [] };
  return inner || code.slice(from, body.to).trim() ? daimon : null;
}
// pos のところの問題 → { text その問題, say 大問の文も含めた文, item 小問, daimon, id 型, form 入れるときに合わせる形 }
export function problemAt(src, caret) {
  const code = blank(src);
  const pos = caret + /^[ \t]*/.exec(/^[ \t]*$/.test(src.slice(src.lastIndexOf('\n', caret - 1) + 1, caret)) ? src.slice(caret) : '')[0].length; // 行頭の字下げは、その行の問題とみる
  const o = outline(src);
  const daimon = o.daimon.findLast((d) => pos >= d.from && pos <= d.to) || (o.daimon.length ? null : plainAt(code, o.body, pos));
  if (!daimon) return null;
  const item = daimon.items.findLast((i) => pos >= i.from && pos <= i.to && !i.parts) || null;
  const head = src.slice(daimon.textFrom, headEnd(code, daimon.textFrom, daimon.items.length ? daimon.items[0].from : daimon.to)).trim();
  const own = item ? src.slice(item.textFrom, headEnd(code, item.textFrom, item.to)).trim() : head;
  const node = item || daimon;
  const body = code.slice(node.textFrom, node.to);
  const kotae = /\\kotae(\[[^\]]*\])?\s*\{/.exec(body);
  const space = /\\kaitouran\s*\{([^}]*)\}/.exec(body);
  const strip = (t) => { // 配点や空欄の中身は、型を見分けるときには見ない
    let o = t.replace(/\\haiten\s*\{[^}]*\}/g, '');
    for (let m; (m = /\\kotae(?:\[[^\]]*\])?\s*(?=\{)/.exec(o));) { const e = groupEnd(o, m.index + m[0].length); if (e < 0) break; o = o.slice(0, m.index) + o.slice(e); }
    return o.trim();
  };
  const text = strip(own);
  return {
    text, say: item ? `${strip(head)} ${text}` : text, item, daimon, id: guess(text, item ? `${strip(head)} ${text}` : text),
    // 式だけの小問なら、同じ大問に続けて足せる
    follow: !!item && /^(?:\$[^$]+\$|\\\([^]+\\\))[。．\s]*$/.test(text),
    form: { points: node.points.length === 1 ? node.points[0].value : 0, space: space ? space[1].trim() : '', kotae: kotae ? kotae[1] || '' : null },
  };
}
// 空欄に入れる短い答え。式の答えが1つだけのときに使える
const short = (p) => { const m = /^\$([^$]+)\$$/.exec(p.a); return m && !/\\begin/.test(m[1]) ? m[1].split('=').at(-1) : null; };
function itemText(t, p, { points, space, kotae }) {
  const relationLike = /=|<|>|\\leqq|\\geqq|cases/.test(p.q.replace(/_\{[^}]*\}/g, ''));
  const q = t.f ? (relationLike ? `$${p.q}$` : `$${/^\\(?:d?frac|int|sum|lim)/.test(p.q) ? '\\displaystyle' : ''}${p.q}$`) : p.q;
  const value5 = points ? (/[\x21-\x7e]$/.test(q) ? ' ' : '') + `\\haiten{${points}}` : '';
  if (kotae !== null && kotae !== undefined && t.f && !relationLike && short(p)) return [`${q.slice(0, -1)}=$ \\kotae${kotae}{$${short(p)}$}${value5 ? ` ${value5.trim()}` : ''}`];
  return [`${q}${value5}`, ...(space ? [`\\kaitouran{${space}}`] : []), '\\begin{kaitou}', `  ${p.a}`, '\\end{kaitou}'];
}
const items = (t, list, form, pad) => list.flatMap((p) => { const [first, ...rest] = itemText(t, p, form); return [`${pad}\\item ${first}`, ...rest.map((l) => pad + l)]; });
// 新しい大問にするときの原稿
export function daimonText(id, list, form = {}) {
  const t = topic(id);
  if (list.length === 1) { const [first, ...rest] = itemText(t, list[0], { ...form, kotae: null }); return [`\\daimon ${t.f ? `${t.ask}\\quad ` : ''}${first}`, ...rest].join('\n'); }
  return [`\\daimon ${t.ask}`, '\\begin{shoumon}', ...items(t, list, { ...form, kotae: null }, '  '), '\\end{shoumon}'].join('\n');
}
// where: 'item'（いまの小問のうしろ）か 'daimon'（新しい大問）→ { changes, line, mondaitex }
export function planProblems(src, pos, id, list, where, form) {
  const at = problemAt(src, pos);
  if (where !== 'item' || !at || !at.follow) return planStock(src, pos, { body: daimonText(id, list, form), preamble: '' });
  const pad = /^[ \t]*/.exec(src.slice(src.lastIndexOf('\n', at.item.from - 1) + 1))[0];
  const to = at.item.from + src.slice(at.item.from, at.item.to).trimEnd().length;
  const body = items(topic(id), list, { ...form, kotae: at.form.kotae }, pad).join('\n');
  const { mondaitex, changes } = planStock(src, pos, { body, preamble: '' }); // 足りなければ mondaitex を読み込む
  const pre = mondaitex ? changes.slice(0, 1) : [];
  return { changes: [...pre, { from: to, to, insert: `\n${body}` }], line: src.slice(0, to).split('\n').length + 1 + pre.length, mondaitex, conflicts: [] };
}
// 見本。1ページに1問ずつ、答えつきで
export const problemsPage = (id, list) => `\\documentclass[uplatex,dvipdfmx,11pt,nomag*]{jsarticle}\n\\usepackage[dvipdfmx,papersize={150mm,200mm},margin=8mm]{geometry}\n\\usepackage{mondaitex}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0pt}\n\\begin{document}\n${list.map((p) => itemText(topic(id), p, {}).join('\n')).join('\n\\newpage\n')}\n\\end{document}\n`;
