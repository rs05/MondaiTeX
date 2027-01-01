// 「図」の窓で決めた内容（spec）から、TikZ の図を作る。画面に依存しない部分。
// 曲線は、ここで座標を求めて3次のベジエ曲線にする。TeX に関数を計算させないので、1/x や tan x でも桁あふれしない。
import { letters, normalize, parse, relation, splitList, tex, value } from './expr.mjs';

const bad = (message) => { throw new Error(message); };
const DEG = Math.PI / 180;
const CM = 0.012; // これより小さいずれ（cm）は見えない

// ---- 文字 ----
// 図に書く文字。「5cm」「60°」「x」「√3」などは数式にし、日本語や \ のあるものはそのまま使う
export function label(s) {
  const t = String(s).trim();
  if (!t || /[$\\]/.test(t)) return t;
  const plain = t.replace(/[^\u2460-\u24ff\u3251-\u32bf]+/g, (x) => x.normalize('NFKC')); // ①②は、そのまま残す
  if (/[^\x20-\x7e°′π√θαβγ²³]/.test(t.replace(/[０-９Ａ-Ｚａ-ｚ．＋－−×÷]/g, 'a'))) return plain.replace(/([%#&_])/g, '\\$1');
  const m = /^(.*?)\s*(°|cm|mm|km|m)?$/.exec(plain);
  const unit = m[2] === '°' ? '^{\\circ}' : m[2] ? `\\,\\mathrm{${m[2]}}` : '';
  if (/^(?:[A-Z]'*)+$/.test(m[1])) return `$\\mathrm{${m[1]}}${unit}$`;
  try { return `$${tex(parse(t.replace(/\s*(°|cm|mm|km|m|㎝)$/, '')))}${unit}$`; } catch { return plain.replace(/([%#&_])/g, '\\$1'); }
}
const pointName = (s) => (/^[A-Z]['′\d]*$/.test(s) ? `$\\mathrm{${s.replace(/′/g, "'").replace(/(\d+)/, '_{$1}')}}$` : label(s));
// 軸の名前。「x」「時間 (分)」「y (m)」
const axisName = (s) => {
  const m = /^([a-zA-Zθ])\s*[(（](.+)[)）]$/.exec(String(s).trim());
  return m ? `${label(m[1])} (${/^[\x21-\x7e]+$/.test(m[2]) && !/[$\\]/.test(m[2]) ? `$\\mathrm{${m[2]}}$` : m[2]})` : label(s);
};
const num = (v, digits = 3) => { const s = (Math.abs(v) < 10 ** -digits / 2 ? 0 : v).toFixed(digits); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };
function constant(s, what = '数') {
  const a = parse(s);
  const v = value(a);
  if (!Number.isFinite(v)) bad(`${what}「${String(s).trim()}」は、数の値になりません。`);
  return { v, tex: tex(a) };
}

// ---- 文字の置き場所 ----
// 組んだときのおよその大きさ（cm）
function extent(t) {
  const s = t.replace(/\$/g, '');
  let [w, h] = [0, /^[acemnorsuvwxz]$/.test(s) ? 0.16 : 0.3];
  const group = (i) => { let d = 0; for (let k = i; k < s.length; k++) { if (s[k] === '{') d++; if (s[k] === '}' && !--d) return [s.slice(i + 1, k), k + 1]; } return [s.slice(i + 1), s.length]; };
  for (let i = 0; i < s.length;) {
    const m = /^\\([a-zA-Z]+)\s*/.exec(s.slice(i));
    if (m) {
      i += m[0].length;
      if (/^d?frac$/.test(m[1])) { const [a, j] = group(i); const [b, k] = group(j); w += Math.max(extent(a)[0], extent(b)[0]) + 0.06; h = 0.78; i = k; } else if (m[1] === 'sqrt') w += 0.28;
      else if (!/^(?:left|right|mathrm|circ|small)$/.test(m[1])) w += /^(?:sin|cos|tan|log|exp)$/.test(m[1]) ? 0.6 : 0.24;
    } else {
      const c = s[i++];
      w += /[{}^_\\,' ]/.test(c) ? 0.02 : c.charCodeAt(0) > 0x2fff ? 0.39 : /[=+\-<>]/.test(c) ? 0.33 : 0.2;
    }
  }
  return [Math.max(w, 0.2), h];
}
// 引いた線と置いた文字を覚えておき、重ならない所を探す。座標はすべて cm
function paper() {
  const ink = [];
  const boxes = [];
  const line = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.06) || 1; for (let i = 0; i <= n; i++) ink.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); };
  const around = (c, a, b) => [c[0] - a - 0.04, c[0] + a + 0.04, c[1] - b - 0.04, c[1] + b + 0.04];
  // at から d の向き（単位ベクトル）に文字を出したときの四角。TikZ の anchor と同じく、四角のふちが at に来る。
  // corner は above right など。角が at に来る
  const box = ({ at, d, corner }, [w, h], sep) => {
    const [a, b] = [w / 2 + sep, h / 2 + sep];
    if (corner) { const c = [at[0] + Math.sign(d[0]) * a, at[1] + Math.sign(d[1]) * b]; return around(c, a - sep, b - sep); }
    const k = Math.min(Math.abs(d[0]) < 1e-9 ? Infinity : a / Math.abs(d[0]), Math.abs(d[1]) < 1e-9 ? Infinity : b / Math.abs(d[1]));
    const c = [at[0] + d[0] * k, at[1] + d[1] * k];
    return around(c, a - sep, b - sep);
  };
  const cost = (q) => ink.reduce((n, [x, y]) => n + (x > q[0] && x < q[1] && y > q[2] && y < q[3]), 0) + 12 * boxes.filter((o) => o[0] + 0.06 < q[1] && o[1] > q[0] + 0.06 && o[2] + 0.06 < q[3] && o[3] > q[2] + 0.06).length;
  return {
    line, path: (list) => list.forEach((p, i) => i && line(list[i - 1], p)),
    // choices: [{ at, d, bias（小さいほど先に選ぶ）, … }]。いちばん重ならないものを返す
    pick(text, choices, sep = 0.12) {
      const size = extent(text);
      let best = null;
      for (const c of choices) { const q = box(c, size, sep); const v = 2 * cost(q) + (c.bias || 0); if (!best || v < best.v - 1e-9) best = { v, c, q }; }
      boxes.push(best.q);
      return best.c;
    },
  };
}
const TO = { above: [0, 1], below: [0, -1], left: [-1, 0], right: [1, 0], 'above right': [Math.SQRT1_2, Math.SQRT1_2], 'above left': [-Math.SQRT1_2, Math.SQRT1_2], 'below right': [Math.SQRT1_2, -Math.SQRT1_2], 'below left': [-Math.SQRT1_2, -Math.SQRT1_2] };
const around8 = (at, list) => list.map((side, i) => ({ at, side, d: TO[side], corner: true, bias: i * 0.6 }));

// ---- 曲線 ----
// [a, b] で f がなめらかなとき、3次のベジエ曲線のつなぎにする。返り値は [[x,y], [c1, c2, [x,y]], …]
function bezier(f, a, b, ux, uy) {
  const h = (b - a) * 1e-4;
  const slope = (x, side) => {
    const c = (f(x + h) - f(x - h)) / (2 * h);
    return Number.isFinite(c) && x > a && x < b ? c : side * (-3 * f(x) + 4 * f(x + side * h) - f(x + 2 * side * h)) / (2 * h);
  };
  const path = [[a, f(a)]];
  (function go(p, q, depth) {
    const [fp, fq, w] = [f(p), f(q), (q - p) / 3];
    const [y1, y2] = [fp + slope(p, 1) * w, fq - slope(q, -1) * w];
    let off = Number.isFinite(y1 + y2) ? 0 : Infinity;
    for (let i = 1; i < 10; i++) {
      const t = i / 10;
      const s = 1 - t;
      off = Math.max(off, Math.abs(s ** 3 * fp + 3 * s * s * t * y1 + 3 * s * t * t * y2 + t ** 3 * fq - f(p + (q - p) * t)) * uy);
    }
    const straight = Math.max(Math.abs(y1 - fp - (fq - fp) / 3), Math.abs(y2 - fq + (fq - fp) / 3)) * uy < 0.002;
    if (off <= CM && straight) path.push([[q, fq]]);
    else if (off <= CM) path.push([[p + w, y1], [q - w, y2], [q, fq]]);
    else if (depth > 11 || (q - p) * ux < 0.004) path.push([[q, fq]]);
    else { go(p, (p + q) / 2, depth + 1); go((p + q) / 2, q, depth + 1); }
  }(a, b, 0));
  return path;
}
// 2分法。ok(good) が真、ok(other) が偽のとき、その境目（真の側）
function edge(ok, good, other) {
  for (let i = 0; i < 50; i++) { const m = (good + other) / 2; if (ok(m)) good = m; else other = m; }
  return good;
}
// f のグラフのうち、[a, b] かつ窓 [lo, hi] の中にある部分を、切れ目で分けて返す → [{ from, to, path }]
export function trace(f, [a, b], [lo, hi], ux, uy) {
  const N = Math.min(4000, Math.max(400, Math.ceil((b - a) * ux * 60)));
  const eps = (hi - lo) * 1e-9;
  const inside = (x) => { const y = f(x); return y >= lo - eps && y <= hi + eps; };
  const xs = Array.from({ length: N + 1 }, (_, i) => a + (b - a) * i / N);
  // とびがあるか: 間をつめても差が縮まらない
  const jump = (p, q) => {
    if (Math.abs(f(p) - f(q)) * uy < 0.05) return false;
    let [l, r] = [p, q];
    for (let i = 0; i < 40; i++) { const m = (l + r) / 2; if (!Number.isFinite(f(m))) return true; if (Math.abs(f(m) - f(l)) > Math.abs(f(r) - f(m))) r = m; else l = m; }
    return Math.abs(f(l) - f(r)) * uy > 0.02;
  };
  const runs = [];
  let start = null;
  for (let i = 0; i <= N; i++) {
    const now = inside(xs[i]);
    if (now && start === null) start = i && !inside(xs[i - 1]) ? edge(inside, xs[i], xs[i - 1]) : xs[i];
    if (start === null) continue;
    if (!now) { runs.push([start, edge(inside, xs[i - 1], xs[i])]); start = null; } else if (i < N && inside(xs[i + 1]) && jump(xs[i], xs[i + 1])) {
      let [l, r] = [xs[i], xs[i + 1]];
      for (let k = 0; k < 45; k++) { const m = (l + r) / 2; if (!Number.isFinite(f(m)) || Math.abs(f(m) - f(l)) > Math.abs(f(r) - f(m))) r = m; else l = m; }
      runs.push([start, l]);
      start = r;
      if (!Number.isFinite(f(start))) start = edge((x) => Number.isFinite(f(x)), xs[i + 1], r);
    } else if (i === N) runs.push([start, xs[N]]);
  }
  // 1点だけ値がないところ（(x^2-1)/(x-1) など）で切れた線は、つなぐ
  const joined = [];
  for (const r of runs) {
    const last = joined[joined.length - 1];
    if (last && (r[0] - last[1]) * ux < 0.004 && Math.abs(f(r[0]) - f(last[1])) * uy < 0.02) last[1] = r[1]; else joined.push(r);
  }
  // 折れるところ（|x| など）で分けてから、なめらかな線にする
  return joined.filter(([p, q]) => (q - p) * ux > 0.002).map(([p, q]) => {
    const inner = xs.filter((x) => x > p && x < q);
    const cuts = [p];
    const d = (b - a) / N;
    for (const x of inner) {
      if (x - d < p || x + d > q) continue;
      const bend = (k) => Math.abs(f(x + k) - 2 * f(x) + f(x - k)) / k * uy / ux;
      if (bend(d) > 0.02 && bend(d / 64) > bend(d) * 0.4) { // なめらかなら、間をつめると曲がりは 1/64 になる
        let c = x;
        let best = -1;
        for (let k = -64; k <= 64; k++) { const z = x + k * d / 64; const v = Math.abs(f(z + d / 64) - 2 * f(z) + f(z - d / 64)); if (v > best * 1.0001) { best = v; c = z; } }
        if (Math.abs(c - Math.round(c * 1e4) / 1e4) < d / 32) c = Math.round(c * 1e4) / 1e4;
        if ((c - cuts[cuts.length - 1]) * ux > 0.02 && (q - c) * ux > 0.02) cuts.push(c);
      }
    }
    const g = (x) => { const y = f(x); return Number.isFinite(y) ? y : (f(x - 1e-7) + f(x + 1e-7)) / 2; };
    const path = [];
    cuts.forEach((c, i) => { const part = bezier(g, c, cuts[i + 1] ?? q, ux, uy); path.push(...(i ? part.slice(1) : part)); });
    return { from: p, to: q, path };
  });
}

// 式を、かける形にする。{ kind: 'y', f } y=f(x) / { kind: 'x', f } x=f(y) / { kind: 'oval', … } だ円・円 / それらの並び
export function curvesOf(s) {
  const src = String(s).replace(/^\s*[a-zA-Z]\s*[（(]\s*x\s*[)）]\s*=/, 'y=');
  const { sides, ops } = relation(src);
  if (ops.length > 1 || (ops[0] && ops[0] !== '=')) bad(`「${s.trim()}」は式（y=… の形など）にしてください。範囲は「範囲」の欄に、不等式は「斜線」に書きます。`);
  for (const a of sides) for (const l of letters(a)) if (!['x', 'y', 'θ', 't'].includes(l)) bad(`「${l}」は使えません。x と y の式を、数で書いてください。`);
  const norm = (v) => ({ x: v.x, y: v.y, θ: v.x, t: v.x });
  if (sides.length === 1) {
    if (letters(sides[0]).includes('y')) bad(`「${s.trim()}」に = がありません。`);
    return [{ kind: 'y', f: (x) => value(sides[0], norm({ x })) }];
  }
  const F = (x, y) => value(sides[0], norm({ x, y })) - value(sides[1], norm({ x, y }));
  const isY = (a) => a[0] === 'v' && a[1] === 'y';
  const isX = (a) => a[0] === 'v' && a[1] === 'x';
  for (const [a, b] of [[sides[0], sides[1]], [sides[1], sides[0]]]) {
    if (isY(a) && !letters(b).includes('y')) return [{ kind: 'y', f: (x) => value(b, norm({ x })) }];
    if (isX(a) && !letters(b).some((l) => l !== 'y')) return [{ kind: 'x', f: (y) => value(b, { y }) }];
  }
  // 一般の式。y（または x）の2次以下の式として解く
  const near = (a, b, size) => Math.abs(a - b) <= 1e-7 * (1 + size);
  const solve = (G) => { // G(u, v) を v の A v² + B v + C とみる
    const coef = (u) => { const [m, z, p] = [G(u, -1), G(u, 0), G(u, 1)]; return [(p + m) / 2 - z, (p - m) / 2, z]; };
    let linear = true;
    for (const u of [-1.37, 0.41, 2.13, 3.7]) {
      const [A, B, C] = coef(u);
      if (!Number.isFinite(A + B + C)) continue;
      for (const v of [2.3, -3.1, 5.7]) if (!near(G(u, v), A * v * v + B * v + C, Math.abs(G(u, v)) + Math.abs(C))) return null;
      if (Math.abs(A) > 1e-9) linear = false;
    }
    return { coef, linear };
  };
  const byY = solve(F);
  const byX = solve((y, x) => F(x, y));
  const zero = (v) => Math.abs(v) < 1e-9;
  if (byY && byX) {
    const [A, B0, C] = byY.coef(0);
    const [D2, D1] = byX.coef(0);
    const cross = F(1, 1) - F(1, 0) - F(0, 1) + F(0, 0);
    if (zero(cross) && A * D2 > 1e-9) { // だ円・円
      const [h, k] = [-D1 / (2 * D2), -B0 / (2 * A)];
      const r = (D1 * D1) / (4 * D2) + (B0 * B0) / (4 * A) - C;
      if (r / A <= 0) bad(`「${s.trim()}」を満たす点がありません。`);
      return [{ kind: 'oval', h, k, rx: Math.sqrt(r / D2), ry: Math.sqrt(r / A) }];
    }
  }
  const branches = ({ coef, linear }, kind) => (linear ? [{ kind, f: (u) => { const [, B, C] = coef(u); return -C / B; } }]
    : [1, -1].map((sign) => ({ kind, f: (u) => { const [A, B, C] = coef(u); if (zero(A)) return sign * B < 0 || zero(B) ? NaN : -C / B; const d = B * B - 4 * A * C; return d < 0 && d > -1e-9 ? -B / (2 * A) : (-B + sign * Math.sqrt(d)) / (2 * A); } })));
  const flat = (p) => p && !p.linear && [-9, -5, -2, -1, 0, 1, 2, 5, 9].every((u) => { const [A, B, C] = p.coef(u); return B * B - 4 * A * C > 0; });
  const always = (p) => p && p.linear && [-3, 0, 1, 4].every((u) => !zero(p.coef(u)[1]));
  if (always(byY)) return branches(byY, 'y');
  if (always(byX)) return branches(byX, 'x');
  if (flat(byY)) return branches(byY, 'y');
  if (flat(byX)) return branches(byX, 'x');
  if (byY) return branches(byY, 'y');
  if (byX) return branches(byX, 'x');
  return bad(`「${s.trim()}」の形の式はかけません。y=… の形に直してください。`);
}

const inRange = (rel, name) => { // 「0≦x<3」を { lo, hi, loIn, hiIn } に
  const r = { lo: -Infinity, hi: Infinity, loIn: true, hiIn: true };
  const { sides, ops } = relation(rel);
  const at = sides.findIndex((a) => a[0] === 'v' && a[1] === name);
  if (at < 0 || !ops.length || ops.includes('=') || sides.length > 3) bad(`範囲は「0≦${name}≦3」や「${name}>1」のように書いてください。`);
  ops.forEach((op, i) => {
    if (i !== at && i + 1 !== at) bad(`範囲は「0≦${name}≦3」のように書いてください。`);
    const v = value(sides[i === at ? i + 1 : i]);
    if (!Number.isFinite(v)) bad(`範囲「${rel.trim()}」の端が、数になっていません。`);
    const greater = (i === at) === (op[0] === '>'); // 名前のほうが大きい
    if (greater) { r.lo = v; r.loIn = op.length === 2; } else { r.hi = v; r.hiIn = op.length === 2; }
  });
  if (!(r.lo < r.hi)) bad(`範囲「${rel.trim()}」に、あてはまる数がありません。`);
  return r;
};

// 条件を満たすところの斜線。端を2分法で決める。deg は向き
function hatch(ok, [x0, x1], [y0, y1], ux, uy, gap = 0.22, deg = 45) {
  const [W, H] = [(x1 - x0) * ux, (y1 - y0) * uy];
  const d = [Math.cos(deg * DEG), Math.sin(deg * DEG)];
  const n = [-d[1], d[0]];
  const out = [];
  const reach = [[0, 0], [W, 0], [0, H], [W, H]].map((p) => p[0] * n[0] + p[1] * n[1]);
  for (let c = Math.min(...reach) + gap / 2; c < Math.max(...reach); c += gap) { // c n を通る、向き d の線
    let [t0, t1] = [-Infinity, Infinity];
    for (const [o, v, size] of [[c * n[0], d[0], W], [c * n[1], d[1], H]]) {
      const [a, b] = [-o / v, (size - o) / v].sort((p, q) => p - q);
      [t0, t1] = [Math.max(t0, a), Math.min(t1, b)];
    }
    const at = (t) => [x0 + (c * n[0] + t * d[0]) / ux, y0 + (c * n[1] + t * d[1]) / uy];
    const on = (t) => ok(...at(t));
    const k = Math.ceil((t1 - t0) / 0.04);
    if (!(k >= 1)) continue;
    let start = null;
    for (let i = 0; i <= k; i++) {
      const t = t0 + (t1 - t0) * i / k;
      const before = t0 + (t1 - t0) * (i - 1) / k;
      const now = on(t);
      if (now && start === null) start = i ? edge(on, t, before) : t;
      if (start !== null && (!now || i === k)) {
        const end = now ? t : edge(on, before, t);
        if (end - start > 0.06) out.push([at(start), at(end)]);
        start = null;
      }
    }
  }
  return out;
}

const pointAt = (s) => {
  const m = /^\s*([^(（]*?)\s*[(（](.*)[)）]\s*$/.exec(s);
  const parts = m ? splitList(m[2]) : [];
  if (parts.length !== 2) bad(`点「${s.trim()}」は「A(2, -1)」のように書いてください。`);
  return { name: m[1], at: parts.map((p) => constant(p, '座標')) };
};
const STYLE = { 実線: 'thick', 破線: 'thick, dashed', 点線: 'densely dotted', 細線: '' };
export const STYLES = Object.keys(STYLE);
const draw = (...opts) => { const o = opts.filter(Boolean).join(', '); return `\\draw${o ? `[${o}]` : ''}`; };
const ANCHORS = { 上: 'above', 下: 'below', 左: 'left', 右: 'right', 右上: 'above right', 左上: 'above left', 右下: 'below right', 左下: 'below left' };
export const SIDES = Object.keys(ANCHORS);

// 目盛りの間隔。目盛りどうしが 0.45cm より近づかないもの
function stepOf(unit) {
  for (let k = 1; ; k *= 10) for (const m of [1, 2, 5]) if (k * m * unit >= 0.45) return k * m;
}
function graph(s) {
  const [x0, x1] = [constant(s.x0, 'x の範囲'), constant(s.x1, 'x の範囲')].map((c) => c.v);
  if (!(x0 < x1)) bad('x の範囲は、左に小さい数、右に大きい数を入れてください。');
  const w = sizeOf(s.w, '幅');
  const ux = w / (x1 - x0);
  const items = (s.items || []).filter((i) => String(i.e || '').trim());
  const fs = items.filter((i) => i.t === 'f').map((i) => ({ ...i, curves: curvesOf(i.e), range: String(i.d || '').trim() ? inRange(i.d, 'x') : null }));
  const borders = items.filter((i) => i.t === 'r').flatMap((i) => splitList(i.e).flatMap(bordersOf)).filter((b) => b.src);
  let [y0, y1] = autoY(s, [...fs, ...borders.map((b) => ({ curves: curvesOf(b.src), range: null }))], items, x0, x1);
  const sizeH = String(s.h || '').trim() ? sizeOf(s.h, '高さ') : null;
  let uy = sizeH ? sizeH / (y1 - y0) : ux;
  if (!sizeH && ((y1 - y0) * uy > 1.5 * w || (y1 - y0) * uy < 0.2 * w)) uy = Math.min(Math.max((y1 - y0) * uy, 0.5 * w), w) / (y1 - y0);
  // 座標は目盛りの数のまま書く。数が大きすぎて TeX が扱えないときだけ cm で書く
  const cm = Math.max(...[x0, x1, y0, y1].map(Math.abs)) > 9000 || Math.min(ux, uy) < 0.002;
  const digits = (u) => (cm ? 3 : Math.max(0, Math.min(6, Math.ceil(Math.log10(u / 0.001)))));
  const P = ([x, y]) => `(${num(cm ? x * ux : x, digits(ux))},${num(cm ? y * uy : y, digits(uy))})`;
  const out = [];
  const sheet = paper();
  const notes = []; // 文字を置くのは、線を全部引いてから
  const inCm = ([x, y]) => [x * ux, y * uy];
  const pathOf = (path) => path.map((p, i) => (i === 0 ? P(p) : p.length === 1 ? `-- ${P(p[0])}` : `.. controls ${P(p[0])} and ${P(p[1])} .. ${P(p[2])}`)).join(' ');
  // 制御点がグラフの外へ大きくはみ出す曲線は、2つに分ける。TeX は制御点まで図の大きさに数えるので、上下に余白ができてしまう
  const room = [0.05 * (x1 - x0), 0.05 * (y1 - y0)];
  const far = ([x, y]) => x < x0 - room[0] || x > x1 + room[0] || y < y0 - room[1] || y > y1 + room[1];
  const halve = (p, [a, b, q], depth) => {
    if (depth === 0 || !(far(a) || far(b))) return [[a, b, q]];
    const m = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
    const [pa, ab, bq] = [m(p, a), m(a, b), m(b, q)];
    const [l, r] = [m(pa, ab), m(ab, bq)];
    const c = m(l, r);
    return [...halve(p, [pa, l, c], depth - 1), ...halve(c, [r, bq, q], depth - 1)];
  };
  const tame = (path) => path.flatMap((p, i) => (i === 0 || p.length === 1 ? [p] : halve(i === 1 ? path[0] : path[i - 1].at(-1), p, 6)));
  const swap = (path) => path.map((p, i) => (i === 0 ? [p[1], p[0]] : p.map(([a, b]) => [b, a])));
  const win = { x: [x0, x1], y: [y0, y1] };
  const axis = { x: y0 <= 0 && 0 <= y1 ? 0 : y0 > 0 ? y0 : y1, y: x0 <= 0 && 0 <= x1 ? 0 : x0 > 0 ? x0 : x1 }; // 軸の位置

  // 斜線は、いちばん下に引く
  const extra = [];
  for (const i of items.filter((r) => r.t === 'r')) {
    const rels = splitList(i.e).map((r) => ({ ...relation(r), src: r }));
    for (const r of rels) if (!r.ops.length || r.ops.includes('=')) bad(`斜線のところは「y>x^2, y<x+2」のように、不等式で書いてください。`);
    const ok = (x, y) => rels.every(({ sides, ops }) => {
      const v = sides.map((a) => value(a, { x, y }));
      return ops.every((op, k) => (op[0] === '<' ? v[k] < v[k + 1] : v[k] > v[k + 1]));
    });
    // 境目の直線と平行にならない向きにする
    const slopes = rels.flatMap((q) => bordersOf(q.src)).filter((b) => b.src).flatMap((b) => curvesOf(b.src)).filter((c) => c.kind === 'y').map((c) => Math.atan((c.f(1.3) - c.f(0.4)) / 0.9 * uy / ux) / DEG);
    const deg = [45, 135, 30, 60].find((g) => slopes.every((v) => Math.abs(((g - v + 90) % 180 + 180) % 180 - 90) > 12)) || 45;
    const lines = hatch(ok, win.x, win.y, ux, uy, 0.22, deg);
    if (!lines.length) bad(`「${i.e.trim()}」にあてはまるところが、いまの範囲の中にありません。`);
    for (const [p, q] of lines) sheet.line(inCm(p), inCm(q));
    out.push(`${draw('very thin')} ${lines.map(([p, q]) => `${P(p)}--${P(q)}`).join(' ')};`);
    // 境目の線。「0≦x≦2」のようにはさんだときの縦線は、斜線に接するところだけ
    for (const r of rels) for (const b of bordersOf(r.src)) extra.push({ ...b, ok });
  }
  if (s.grid) {
    const [gx, gy] = [stepOf(ux), stepOf(uy)];
    const range = (a, b, g) => { const r = []; for (let k = Math.ceil(a / g - 1e-9); k * g <= b + 1e-9; k++) r.push(k * g); return r; };
    out.push(`${draw('gray!50', 'very thin')} ${[...range(x0, x1, gx).map((x) => `${P([x, y0])}--${P([x, y1])}`), ...range(y0, y1, gy).map((y) => `${P([x0, y])}--${P([x1, y])}`)].join(' ')};`);
  }
  out.push(`${draw('-stealth')} ${P([x0, axis.x])} -- ${P([x1, axis.x])} node[right] {${axisName(s.xn || 'x')}};`);
  out.push(`${draw('-stealth')} ${P([axis.y, y0])} -- ${P([axis.y, y1])} node[above] {${axisName(s.yn || 'y')}};`);
  sheet.line(inCm([x0, axis.x]), inCm([x1, axis.x]));
  sheet.line(inCm([axis.y, y0]), inCm([axis.y, y1]));
  const under = out.length; // 目盛りはここに入れる（曲線の下）

  // 点の、軸までの点線と座標
  const marked = { x: new Set(), y: new Set() };
  const near = (set, v, u) => [...set].some((q) => Math.abs(q - v) * u < 0.02);
  const number = { x: [], y: [] };
  const dots = [];
  for (const i of items.filter((p) => p.t === 'p')) {
    for (const one of splitList(i.e)) {
      const { name, at } = pointAt(one);
      const [px, py] = at.map((a) => a.v);
      if (px < x0 || px > x1 || py < y0 || py > y1) bad(`点「${one}」が、いまの範囲の外にあります。`);
      if (i.h) {
        if (Math.abs(py - axis.x) * uy > 0.02 && Math.abs(px - axis.y) * ux > 0.02) { out.push(`${draw('densely dotted')} ${P([px, axis.x])} -- ${P([px, py])} -- ${P([axis.y, py])};`); sheet.path([[px, axis.x], [px, py], [axis.y, py]].map(inCm)); }
        if (Math.abs(px - axis.y) * ux > 0.02 && !near(marked.x, px, ux)) { marked.x.add(px); number.x.push({ v: px, t: at[0].tex, away: py < axis.x }); }
        if (Math.abs(py - axis.x) * uy > 0.02 && !near(marked.y, py, uy)) { marked.y.add(py); number.y.push({ v: py, t: at[1].tex, away: px < axis.y }); }
      }
      dots.push({ p: [px, py], open: i.o, name, side: ANCHORS[i.a] });
    }
  }
  // 目盛り
  for (const [k, u, lo, hi, text] of [['x', ux, x0, x1, s.xt], ['y', uy, y0, y1, s.yt]]) {
    const list = [];
    if (s.ticks === '等間隔') {
      const g = stepOf(u);
      for (let n = Math.ceil(lo / g - 1e-9); n * g <= hi - 0.3 / u; n++) if (Math.abs(n * g - (k === 'x' ? axis.y : axis.x)) > 1e-9 && n * g > lo + 0.05 / u) list.push({ v: n * g, t: num(n * g, 6) });
    }
    for (const t of splitList(text || '')) {
      const c = constant(t, '目盛り');
      if (c.v < lo || c.v > hi) bad(`目盛り「${t}」が、いまの範囲の外にあります。`);
      const same = list.findIndex((q) => Math.abs(q.v - c.v) * u < 0.02);
      if (same >= 0) list.splice(same, 1);
      list.push({ v: c.v, t: c.tex });
    }
    const all = [...list.filter((t) => !near(marked[k], t.v, u)), ...number[k]];
    for (const t of all) {
      notes.push(() => {
      const where = k === 'x' ? [t.v, axis.x] : [axis.y, t.v];
      const at = P(where);
      const [a, b] = k === 'x' ? ['yshift=2pt', 'yshift=-2pt'] : ['xshift=2pt', 'xshift=-2pt'];
      const order = k === 'x' ? (t.away ? ['above', 'above right', 'above left', 'below', 'below right', 'below left'] : ['below', 'below right', 'below left', 'above', 'above right', 'above left'])
        : (t.away ? ['right', 'above right', 'below right', 'left', 'above left', 'below left'] : ['left', 'above left', 'below left', 'right', 'above right', 'below right']);
      const { side } = sheet.pick(t.t, around8(inCm(where), order));
      const [p, q] = (k === 'x' ? /above/ : /right/).test(side) ? [b, a] : [a, b];
      ticks.push(`${draw()} ([${p}]${at.slice(1)} -- ([${q}]${at.slice(1)} node[${side}, font=\\small${s.grid ? ', fill=white, inner sep=1pt' : ''}] {$${t.t}$};`);
      });
    }
  }

  const ticks = [];
  const atOrigin = items.filter((i) => i.t === 'p' || i.t === 's').some((i) => /[^\s,、()（）\-]\s*[(（]\s*0\s*[,，、]\s*0\s*[)）]/.test(i.e));
  if (axis.x === 0 && axis.y === 0 && !atOrigin) notes.push(() => ticks.push(`\\node[${sheet.pick('O', around8([0, 0], ['below left', 'below right', 'above left', 'above right'])).side}] at ${P([0, 0])} {O};`));

  // 曲線
  const ends = [];
  let oval = null;
  const ringOf = (c) => Array.from({ length: 121 }, (_, i) => [c.h + c.rx * Math.cos(i * 3 * DEG), c.k + c.ry * Math.sin(i * 3 * DEG)]);
  const put = (c, style, range, showLabel, only) => {
    if (c.kind === 'oval') {
      const full = c.h - c.rx >= x0 - 1e-9 && c.h + c.rx <= x1 + 1e-9 && c.k - c.ry >= y0 - 1e-9 && c.k + c.ry <= y1 + 1e-9;
      if (full && !range && !only) {
        const size = Math.abs(c.rx * ux - c.ry * uy) < 1e-6 ? `circle[radius=${num(c.rx * ux)}cm]` : `ellipse[x radius=${num(c.rx * ux)}cm, y radius=${num(c.ry * uy)}cm]`;
        out.push(`${draw(style)} ${P([c.h, c.k])} ${size};`);
        sheet.path(ringOf(c).map(inCm));
        oval = c;
        return true;
      }
      let any = false;
      for (const sign of [1, -1]) any = put({ kind: 'y', f: (x) => c.k + sign * c.ry * Math.sqrt(1 - ((x - c.h) / c.rx) ** 2), lo: c.h - c.rx, hi: c.h + c.rx }, style, range, showLabel, only) || any;
      return any;
    }
    const [u, v, uu, uv] = c.kind === 'y' ? [win.x, win.y, ux, uy] : [win.y, win.x, uy, ux];
    let lo = Math.max(u[0], c.lo ?? -Infinity);
    let hi = Math.min(u[1], c.hi ?? Infinity);
    let f = c.f;
    if (range && c.kind === 'y') { lo = Math.max(lo, range.lo); hi = Math.min(hi, range.hi); }
    if (range && c.kind === 'x') f = (y) => { const x = c.f(y); return x >= range.lo && x <= range.hi ? x : NaN; };
    if (only) { const g = f; f = (q) => { const r = g(q); const [x, y] = c.kind === 'y' ? [q, r] : [r, q]; const e = 1e-4; return [[e, 0], [-e, 0], [0, e], [0, -e]].some(([a, b]) => only(x + a * (x1 - x0), y + b * (y1 - y0))) ? r : NaN; }; }
    if (!(lo < hi)) return false;
    const runs = trace(f, [lo, hi], v, uu, uv);
    for (const r of runs) {
      out.push(`${draw(style)} ${pathOf(tame(c.kind === 'y' ? r.path : swap(r.path)))};`);
      const n = Math.ceil((r.to - r.from) * uu / 0.05);
      sheet.path(Array.from({ length: n + 1 }, (_, i) => r.from + (r.to - r.from) * i / n).map((q) => [q, c.f(q)]).filter((p) => Number.isFinite(p[1])).map((p) => inCm(c.kind === 'y' ? p : [p[1], p[0]])));
    }
    if (runs.length) { const r = runs[runs.length - 1]; const e = [r.to, c.f(r.to)]; ends.push(c.kind === 'y' ? e : [e[1], e[0]]); }
    return runs.length > 0;
  };
  const names = [];
  // 横軸・縦軸の名前
  sheet.pick(axisName(s.xn || 'x'), [{ at: inCm([x1, axis.x]), d: [1, 0] }]);
  sheet.pick(axisName(s.yn || 'y'), [{ at: inCm([axis.y, y1]), d: [0, 1] }]);
  const drawn = new Set();
  for (const i of fs) {
    drawn.add(i.e.replace(/\s/g, ''));
    ends.length = 0;
    oval = null;
    let any = false;
    for (const c of i.curves) any = put(c, STYLE[i.s] ?? STYLE.実線, i.range, i.l) || any;
    if (!any) bad(`「${i.e.trim()}」のグラフが、いまの範囲の中にありません。`);
    if (i.range && i.o2 === '点線') {
      for (const c of i.curves) {
        if (i.range.lo > x0) put(c, 'densely dashed', { lo: -Infinity, hi: i.range.lo });
        if (i.range.hi < x1) put(c, 'densely dashed', { lo: i.range.hi, hi: Infinity });
      }
    }
    if (i.range) {
      for (const c of i.curves.filter((q) => q.kind === 'y')) {
        for (const [e, on] of [[i.range.lo, i.range.loIn], [i.range.hi, i.range.hiIn]]) {
          const y = c.f(e);
          if (e >= x0 && e <= x1 && y >= y0 && y <= y1) dots.push({ p: [e, y], open: !on, name: '', end: true });
        }
      }
    }
    if (i.l && (ends.length || oval)) {
      const c = oval;
      const e = c ? null : ends.reduce((a, b) => (b[0] > a[0] + 1e-9 || (Math.abs(b[0] - a[0]) < 1e-9 && b[1] > a[1]) ? b : a));
      const { sides, ops } = relation(i.e.replace(/^\s*([a-zA-Z])\s*[（(]\s*x\s*[)）]\s*=/, 'y='));
      const t = (ops.length ? '' : 'y=') + sides.map((a) => tex(a)).join('=');
      notes.push(() => {
        // だ円は、まわりのあいた所。そのほかは、右の端の先
        const list = c ? [45, 135, -45, -135, 60, 30, 120, 150, -30, -60].map((g, n) => { const d = [Math.cos(g * DEG), Math.sin(g * DEG)]; return { p: [c.h + c.rx * d[0], c.k + c.ry * d[1]], side: `${d[1] > 0 ? 'above' : 'below'} ${d[0] > 0 ? 'right' : 'left'}`, bias: n * 0.6 }; }).map((q) => ({ ...q, at: inCm(q.p), d: TO[q.side], corner: true }))
          : around8(inCm(e), ['right', 'above right', 'below right', 'above left', 'below left']).map((q) => ({ ...q, p: e }));
        const q = sheet.pick(t, list);
        names.push(`\\node[${q.side}] at ${P(q.p)} {$${t}$};`);
      });
    }
  }
  for (const b of extra) {
    const key = b.src.replace(/\s/g, '');
    if (drawn.has(key)) continue;
    drawn.add(key);
    for (const c of curvesOf(b.src)) {
      const at0 = c.kind !== 'oval' && [0.3, 1.1, 2.7].every((q) => Math.abs(c.f(q)) < 1e-12);
      if (at0) continue; // 軸と重なる
      if (fs.some((i) => i.curves.some((q) => q.kind === c.kind && c.kind !== 'oval' && [x0, 0.3, 1.1, x1].every((z) => Object.is(q.f(z), c.f(z)) || Math.abs(q.f(z) - c.f(z)) < 1e-9)))) continue;
      put(c, c.kind === 'x' && b.short ? '' : STYLE.実線, null, false, b.short && c.kind === 'x' ? b.ok : null);
    }
  }
  function naming(p, name, side) {
    notes.push(() => {
      const text = pointName(name);
      const first = p[1] >= 0 ? ['above right', 'above left', 'above', 'below right', 'below left', 'right', 'left', 'below'] : ['below right', 'below left', 'below', 'above right', 'above left', 'right', 'left', 'above'];
      names.push(`\\node[${sheet.pick(text, around8(inCm(p), side ? [side] : first)).side}] at ${P(p)} {${text}};`);
    });
  }
  for (const i of items.filter((q) => q.t === 's')) {
    const ends2 = i.e.split(/\)\s*[-−ー―–→~〜]+>?\s*(?=[^()]*\()/).map((p, k, a) => pointAt(k < a.length - 1 ? `${p})` : p));
    if (ends2.length < 2) bad(`線分「${i.e.trim()}」は「(0,0)-(2,3)」のように書いてください。`);
    out.push(`${draw(STYLE[i.s] ?? STYLE.実線, i.a && '-stealth')} ${ends2.map((p) => P(p.at.map((a) => a.v))).join(' -- ')};`);
    sheet.path(ends2.map((p) => inCm(p.at.map((a) => a.v))));
    for (const p of ends2) if (p.name) naming(p.at.map((a) => a.v), p.name);
  }
  for (const d of dots) {
    out.push(d.open ? `\\draw[fill=white] ${P(d.p)} circle[radius=1.8pt];` : `\\fill ${P(d.p)} circle[radius=1.8pt];`);
    if (d.name) naming(d.p, d.name, d.side);
  }
  notes.forEach((put2) => put2());
  out.splice(under, 0, ...ticks);
  return { options: cm ? '' : `x=${num(ux, 5)}cm, y=${num(uy, 5)}cm`, lines: [...out, ...names] };
}
function sizeOf(s, what) {
  const { v } = constant(String(s).replace(/\s*(?:cm|㎝|ｃｍ)\s*$/, ''), what);
  if (!(v >= 1 && v <= 30)) bad(`${what}は、1〜30（cm）で入れてください。`);
  return v;
}
// y の範囲。空なら、頂点などの見どころが入るように決める
// 不等式の境目の式。「0≦x≦2」のようにはさんだものは short
function bordersOf(rel) {
  const parts = normalize(rel).split(/<=|>=|<|>|=/);
  return parts.slice(1).map((p, k) => ({ src: parts[k].trim() && p.trim() ? `${parts[k]}=${p}` : '', short: parts.length > 2 }));
}
function autoY(s, fs, items, x0, x1) {
  const given = [s.y0, s.y1].map((v) => (String(v ?? '').trim() ? constant(v, 'y の範囲').v : null));
  if (given[0] !== null && given[1] !== null) {
    if (!(given[0] < given[1])) bad('y の範囲は、左に小さい数、右に大きい数を入れてください。');
    return given;
  }
  const W = x1 - x0;
  let keys = [0]; // 必ず入れる高さ
  let [lo, hi] = [0, 0];
  for (const i of fs) {
    for (const c of i.curves) {
      if (c.kind === 'oval') { keys.push(c.k - c.ry, c.k + c.ry); continue; }
      if (c.kind === 'x') { lo = Math.min(lo, -W * 0.4); hi = Math.max(hi, W * 0.4); continue; }
      const [a, b] = i.range ? [Math.max(x0, i.range.lo), Math.min(x1, i.range.hi)] : [x0, x1];
      const ys = Array.from({ length: 801 }, (_, k) => c.f(a + (b - a) * k / 800));
      ys.forEach((y, k) => {
        if (!Number.isFinite(y)) return;
        if (Math.abs(y) < 1.5 * W) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
        if (k && k < 800 && Number.isFinite(ys[k - 1] + ys[k + 1]) && (y - ys[k - 1]) * (ys[k + 1] - y) <= 0 && Math.abs(y - ys[k - 1]) + Math.abs(ys[k + 1] - y) < 0.1 * W) keys.push(y);
      });
      if (i.range) keys.push(...[a, b].map(c.f).filter(Number.isFinite));
    }
  }
  for (const t of splitList(s.yt)) { try { keys.push(constant(t).v); } catch { /* 下で伝える */ } }
  for (const i of items.filter((q) => q.t === 'p' || q.t === 's')) for (const m of i.e.matchAll(/[(（]([^()]*),([^()]*)[)）]/g)) { try { keys.push(constant(m[2]).v); } catch { /* 下で伝える */ } }
  keys = [Math.min(...keys), Math.max(...keys)];
  const pad = Math.max(0.1 * W, (keys[1] - keys[0]) * 0.12);
  const room = Math.max(W * 0.95, (keys[1] - keys[0]) + 2 * pad);
  let y0 = Math.min(keys[0], Math.max(lo, keys[1] + pad - room)) - pad;
  let y1 = Math.max(keys[1], Math.min(hi, keys[0] - pad + room)) + pad;
  const snap = W > 4 ? 0.5 : 0.1;
  const r = 10 ** Math.floor(Math.log10(Math.max(y1 - y0, 1e-9)) - 1);
  const g = y1 - y0 > 20 || y1 - y0 < 1 ? r : snap;
  y0 = Math.floor(y0 / g) * g;
  y1 = Math.ceil(y1 / g) * g;
  if (given[0] !== null) y0 = given[0];
  if (given[1] !== null) y1 = given[1];
  if (!(y0 < y1)) bad('y の範囲を、下と上の両方に入れてください。');
  return [y0, y1];
}

// ---- 図形（三角形・多角形・円） ----
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const unit = (v) => { const l = len(v); return l < 1e-9 ? [0, 0] : [v[0] / l, v[1] / l]; };
const angleOf = (v) => Math.atan2(v[1], v[0]) / DEG;
function cross(a, b, c, d) { // 直線 ab と cd の交点
  const [p, q] = [sub(b, a), sub(d, c)];
  const k = p[0] * q[1] - p[1] * q[0];
  if (Math.abs(k) < 1e-9 * len(p) * len(q)) return null;
  const r = sub(c, a);
  return add(a, p, (r[0] * q[1] - r[1] * q[0]) / k);
}
const foot = (p, a, b) => { const d = sub(b, a); return add(a, d, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)); };
const NAME = "[A-Zα-ω](?:['′]|\\d)*";
const namesIn = (s) => s.match(new RegExp(NAME, 'g')) || [];

// 「AB=5, AC=4, A=60°」から三角形を決める
function triangle(s) {
  const side = {};
  const angle = {};
  const shown = [];
  for (const one of splitList(s.cond)) {
    const m = new RegExp(`^(?:∠|角|\\\\angle)?\\s*((?:${NAME}){1,3})\\s*=\\s*(.+)$`).exec(one.normalize('NFKC'));
    if (!m) bad(`「${one}」は「AB=5」や「A=60°」のように書いてください。`);
    const n = namesIn(m[1]);
    const isAngle = n.length !== 2;
    const { v } = constant(m[2].replace(/\s*(?:°|度|cm|mm|km|m|\^\{?\\circ\}?)\s*$/, ''), '値');
    if (!(v > 0)) bad(`「${one}」は、0より大きい数にしてください。`);
    if (isAngle) angle[n.length === 3 ? n[1] : n[0]] = v * DEG; else side[[...n].sort().join()] = v;
    shown.push(one);
    for (const k of n) names(k);
  }
  function names(k) { if (!(triangle.seen ||= []).includes(k)) triangle.seen.push(k); }
  const list = (triangle.seen || []).sort((a, b) => a.localeCompare(b));
  triangle.seen = null;
  const base = namesIn(String(s.base || ''));
  for (const k of base) if (!list.includes(k)) list.push(k);
  if (list.length === 2) list.push([...'ABCDEFGH'].find((k) => !list.includes(k)));
  list.sort((a, b) => a.localeCompare(b));
  if (list.length !== 3) bad('三角形の頂点が3つになるように書いてください（例: AB=5, AC=4, A=60°）。');
  const key = (a, b) => [a, b].sort().join();
  const opposite = (k) => key(...list.filter((q) => q !== k));
  const count = Object.keys(side).length + Object.keys(angle).length;
  const S = () => list.map((k) => side[opposite(k)]); // 各頂点の向かいの辺
  const A = () => list.map((k) => angle[k]);
  for (let turn = 0; turn < 6; turn++) {
    const a = A();
    const known = a.filter((v) => v !== undefined);
    if (known.length === 2) { const k = a.indexOf(undefined); angle[list[k]] = Math.PI - known[0] - known[1]; if (angle[list[k]] <= 1e-6) bad('2つの角の和が180°以上になっています。'); continue; }
    const d = S();
    for (let i = 0; i < 3; i++) {
      const [j, k] = [(i + 1) % 3, (i + 2) % 3];
      if (d[0] && d[1] && d[2]) {
        if (a[i] === undefined) { const c = (d[j] ** 2 + d[k] ** 2 - d[i] ** 2) / (2 * d[j] * d[k]); if (Math.abs(c) >= 1) bad('この3辺では、三角形になりません（2辺の和が、残りの1辺より長くなるようにします）。'); angle[list[i]] = Math.acos(c); }
      } else if (a[i] !== undefined && d[j] && d[k] && !d[i]) side[opposite(list[i])] = Math.sqrt(d[j] ** 2 + d[k] ** 2 - 2 * d[j] * d[k] * Math.cos(a[i]));
      else if (known.length === 3 && d[i]) { for (const q of [j, k]) if (!d[q]) side[opposite(list[q])] = d[i] * Math.sin(a[q]) / Math.sin(a[i]); }
    }
    const e = S();
    const at = A();
    // 2辺と、その間でない角。短いほうの辺の向かいなら2通りあるので、鋭角のほうにする
    if (at.filter((v) => v !== undefined).length === 1 && e.filter(Boolean).length === 2) {
      const i = at.findIndex((v) => v !== undefined);
      const j = [0, 1, 2].find((q) => q !== i && e[q]);
      if (!e[i]) continue;
      const q = e[j] * Math.sin(at[i]) / e[i];
      if (q > 1 + 1e-9) bad('この辺と角では、三角形になりません。');
      angle[list[j]] = Math.asin(Math.min(1, q));
    }
  }
  if (S().some((v) => !(v > 0)) || A().some((v) => !(v > 0))) bad(count < 3 ? '三角形が1つに決まりません。辺や角を、あわせて3つ書いてください（例: AB=5, AC=4, A=60°）。' : '三角形が1つに決まりません。少なくとも1つは辺の長さにしてください。');
  const sum = A().reduce((a, b) => a + b, 0);
  const ratio = list.map((k) => side[opposite(k)] / Math.sin(angle[k]));
  if (Math.abs(sum - Math.PI) > 2e-3 || Math.max(...ratio) / Math.min(...ratio) > 1.01) bad('書いた辺と角が、互いに合っていません。3つだけにすると確実です。');
  const [l, r] = base.length === 2 ? base : [list[1], list[2]];
  const t = list.find((k) => k !== l && k !== r);
  const c = side[key(l, t)];
  const pts = new Map([[t, [c * Math.cos(angle[l]), c * Math.sin(angle[l])]], [l, [0, 0]], [r, [side[key(l, r)], 0]]]);
  return { pts, order: [t, l, r], marks: s.same === false ? [] : shown };
}
const ORDER = { 正多角形: 'ABCDEFGHIJKL', 長方形: 'ABCD', 平行四辺形: 'ABCD', ひし形: 'ABCD', 台形: 'ABCD' };
export const POLYGONS = [...Object.keys(ORDER), '座標で決める'];
function polygon(s) {
  const pts = new Map();
  if (s.shape === '座標で決める') {
    for (const one of splitList(s.pts)) { const { name, at } = pointAt(one); if (!name) bad(`点「${one}」に、名前（A など）を付けてください。`); pts.set(name.normalize('NFKC'), at.map((a) => a.v)); }
    if (pts.size < 3) bad('点を3つ以上書いてください（例: A(0,3), B(0,0), C(4,0)）。');
    return { pts, order: [...pts.keys()], marks: [] };
  }
  const size = (v, what) => { const c = constant(String(v ?? '').replace(/\s*(?:cm|°|度)\s*$/, ''), what).v; if (!(c > 0)) bad(`${what}は、0より大きい数にしてください。`); return c; };
  let list;
  if (s.shape === '正多角形') {
    const n = size(s.n, '角の数');
    if (!Number.isInteger(n) || n < 3 || n > 12) bad('角の数は、3〜12の整数にしてください。');
    const start = n % 2 ? 90 : 90 + 180 / n; // 底辺を水平にする
    list = Array.from({ length: n }, (_, i) => [Math.cos((start + 360 * i / n) * DEG), Math.sin((start + 360 * i / n) * DEG)]);
  } else if (s.shape === '長方形') { const [w, h] = [size(s.a, '横'), size(s.b, '縦')]; list = [[0, h], [0, 0], [w, 0], [w, h]]; } else if (s.shape === '台形') {
    const [t, b, h] = [size(s.a, '上底'), size(s.b, '下底'), size(s.c, '高さ')];
    const x = s.iso === false ? 0 : (b - t) / 2;
    list = [[x, h], [0, 0], [b, 0], [x + t, h]];
  } else {
    const a = size(s.a, '横');
    const b = s.shape === 'ひし形' ? a : size(s.b, '斜めの辺');
    const g = size(s.c, '角');
    if (g >= 180) bad('角は、180°より小さくしてください。');
    const d = [b * Math.cos(g * DEG), b * Math.sin(g * DEG)];
    list = [d, [0, 0], [a, 0], add(d, [a, 0])];
  }
  const names = namesIn(String(s.names || '').normalize('NFKC'));
  for (const k of ORDER.正多角形 + 'MNPQRSTUVW') if (names.length < list.length && !names.includes(k)) names.push(k);
  list.forEach((p, i) => pts.set(names[i], p));
  if (pts.size < list.length) bad('頂点の名前は、ひとつずつ違うものにしてください。');
  return { pts, order: [...pts.keys()], marks: [] };
}
export const ROUNDS = ['円', 'おうぎ形'];
const HIDDEN = '中心'; // 中心の欄が空なら、点も名前もかかない
function round(s) {
  const o = namesIn(String(s.o ?? 'O').normalize('NFKC'))[0] || HIDDEN;
  const pts = new Map([[o, [0, 0]]]);
  if (s.shape === 'おうぎ形') {
    const g = constant(String(s.angle).replace(/\s*(?:°|度)\s*$/, ''), '中心角').v;
    if (!(g > 0 && g < 360)) bad('中心角は、0°より大きく360°より小さくしてください。');
    const [a, b] = namesIn(String(s.names || 'AB').normalize('NFKC'));
    if (!a || !b) bad('弧の両端の名前を2つ書いてください（例: AB）。');
    const start = g <= 180 ? 90 - g / 2 : 0;
    pts.set(a, [Math.cos((start + g) * DEG), Math.sin((start + g) * DEG)]);
    pts.set(b, [Math.cos(start * DEG), Math.sin(start * DEG)]);
    return { pts, order: [], marks: [], center: o, arc: [start, start + g], radius: 1, around: [a, b] };
  }
  const around = [];
  for (const one of splitList(s.on)) {
    const m = new RegExp(`^(${NAME})\\s*=\\s*(.+?)\\s*(?:°|度)?$`).exec(one.normalize('NFKC'));
    if (!m) bad(`円周上の点「${one}」は「A=90°」のように、右を0°として左回りの角で書いてください。`);
    const g = constant(m[2], '角').v;
    pts.set(m[1], [Math.cos(g * DEG), Math.sin(g * DEG)]);
    around.push(m[1]);
  }
  return { pts, order: [], marks: [], center: o, arc: [0, 360], radius: 1, around };
}

const MARKS = ['$\\bullet$', '$\\times$', '$\\circ$', '$\\triangle$'];
function shape(s, made) {
  const { pts, order, marks, center, arc, radius, around = [] } = made;
  const get = (k) => pts.get(k) || bad(`点「${k}」がありません。先に「点を加える」で決めてください。`);
  const pair = (t) => { const n = namesIn(t); if (n.length !== 2) bad(`「${t.trim()}」は、点の名前を2つ（AB など）で書いてください。`); return n; };
  const lines = [];
  const rights = []; // 直角の印 [頂点, 腕1, 腕2]
  const circles = [];
  const seg = (a, b) => [a, b].sort().join();
  // 点を加える
  const N = `(${NAME})`;
  const two = `((?:${NAME}){2})`;
  const RULES = [
    [new RegExp(`^${N}=${N}から${two}(?:への|に)垂線(?:の足)?$`), (m) => { const [a, b] = pair(m[3]); const p = foot(get(m[2]), get(a), get(b)); lines.push([m[2], m[1]]); rights.push([m[1], m[2], len(sub(p, get(a))) > len(sub(p, get(b))) ? a : b]); return p; }],
    [new RegExp(`^${N}=${two}の中点$`), (m) => { const [a, b] = pair(m[2]); return add(get(a), sub(get(b), get(a)), 0.5); }],
    [new RegExp(`^${N}=${two}を(.+?):(.+?)に(内分|外分)(?:する点)?$`), (m) => { const [a, b] = pair(m[2]); const [p, q] = [constant(m[3]).v, constant(m[4]).v * (m[5] === '外分' ? -1 : 1)]; if (Math.abs(p + q) < 1e-9) bad('同じ比では、外分できません。'); return add(get(a), sub(get(b), get(a)), p / (p + q)); }],
    [new RegExp(`^${N}=${two}と${two}の交点$`), (m) => { const [a, b] = pair(m[2]); const [c, d] = pair(m[3]); return cross(get(a), get(b), get(c), get(d)) || bad(`${m[2]} と ${m[3]} は平行なので、交わりません。`); }],
    [new RegExp(`^${N}=(?:∠|角)?((?:${NAME}){1,3})の二等分線と${two}の交点$`), (m) => {
      const n = namesIn(m[2]);
      const [a, b] = pair(m[3]);
      const v = n.length === 3 ? n[1] : n[0];
      const [p, q] = n.length === 3 ? [n[0], n[2]] : [a, b];
      const dir = add(unit(sub(get(p), get(v))), unit(sub(get(q), get(v))));
      lines.push([v, m[1]]);
      return cross(get(v), add(get(v), dir), get(a), get(b)) || bad(`「${m[0]}」は、交わりません。`);
    }],
    [new RegExp(`^${N}=\\((.+)\\)$`), (m) => { const c = splitList(m[2]).map((t) => constant(t, '座標').v); if (c.length !== 2) bad(`「${m[0]}」は「P=(5,0)」のように書いてください。`); return center && s.r ? [c[0] / rad(), c[1] / rad()] : c; }],
    [new RegExp(`^${N}=(外心|内心|重心|垂心)$`), (m) => {
      if (order.length !== 3) bad(`${m[2]}は、三角形で使えます。`);
      const [A, B, C] = order.map(get);
      const [a, b, c] = [len(sub(B, C)), len(sub(C, A)), len(sub(A, B))];
      if (m[2] === '重心') return [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
      if (m[2] === '内心') return [(a * A[0] + b * B[0] + c * C[0]) / (a + b + c), (a * A[1] + b * B[1] + c * C[1]) / (a + b + c)];
      const turn = (v) => [-v[1], v[0]];
      if (m[2] === '垂心') return cross(A, add(A, turn(sub(C, B))), B, add(B, turn(sub(A, C))));
      const [p, q] = [add(A, sub(B, A), 0.5), add(B, sub(C, B), 0.5)];
      return cross(p, add(p, turn(sub(B, A))), q, add(q, turn(sub(C, B))));
    }],
  ];
  const rad = () => { const r = constant(String(s.r).replace(/\s*(?:cm|㎝)\s*$/, ''), '半径').v; if (!(r > 0)) bad('半径は、0より大きい数にしてください。'); return r; };
  for (const raw of splitList(s.add)) {
    const one = raw.normalize('NFKC').replace(/\s/g, '');
    const hit = RULES.map(([re, f]) => [re.exec(one), f]).find(([m]) => m);
    if (!hit) bad(`「${raw}」の書き方がわかりません。「M=BCの中点」「H=AからBCへの垂線」「P=ACとBDの交点」のように書いてください。`);
    if (pts.has(hit[0][1])) bad(`点「${hit[0][1]}」は、もうあります。別の名前にしてください。`);
    pts.set(hit[0][1], hit[1](hit[0]));
  }
  // 線を加える
  const styled = [];
  const tangents = [];
  for (const raw of splitList(s.lines)) {
    const one = raw.normalize('NFKC').replace(/\s/g, '');
    let m;
    if ((m = new RegExp(`^(?:点)?${N}(?:における|での|の)接線$`).exec(one))) { if (!center) bad('接線は、円で使えます。'); if (Math.abs(len(get(m[1])) - 1) > 1e-6) bad(`点${m[1]}は、円周上にありません。`); tangents.push(m[1]); } else if (/^(?:外接円|内接円)$/.test(one)) {
      if (order.length < 3) bad(`${one}は、三角形などで使えます。`);
      const [A, B, C] = order.map(get);
      if (one === '外接円' || order.length > 3) {
        const turn = (v) => [-v[1], v[0]];
        const [p, q] = [add(A, sub(B, A), 0.5), add(B, sub(C, B), 0.5)];
        const c = cross(p, add(p, turn(sub(B, A))), q, add(q, turn(sub(C, B))));
        if (one === '内接円') { const r = Math.min(...order.map((k, i) => { const [a, b] = [get(k), get(order[(i + 1) % order.length])]; return len(sub(foot(c, a, b), c)); })); circles.push([c, r]); } else { if (order.some((k) => Math.abs(len(sub(get(k), c)) - len(sub(A, c))) > 1e-6)) bad('この多角形には、外接円がありません。'); circles.push([c, len(sub(A, c))]); }
      } else {
        const [a, b, c] = [len(sub(B, C)), len(sub(C, A)), len(sub(A, B))];
        const i = [(a * A[0] + b * B[0] + c * C[0]) / (a + b + c), (a * A[1] + b * B[1] + c * C[1]) / (a + b + c)];
        circles.push([i, len(sub(foot(i, B, C), i))]);
      }
    } else {
      m = new RegExp(`^(直線|線分|矢印|点線|破線)?${two}(?:の?(点線|破線|延長|矢印))?$`).exec(one);
      if (!m) bad(`線「${raw}」は「AC」「BD 点線」「直線AB」「Aの接線」「外接円」のように書いてください。`);
      const [a, b] = pair(m[2]);
      get(a); get(b);
      const how = m[1] === '直線' ? '延長' : m[3] || m[1];
      styled.push([a, b, { 点線: 'densely dotted', 破線: 'dashed', 矢印: '-stealth' }[how] || '', how === '延長']);
    }
  }

  // 大きさを合わせる
  const all = [...pts.values()];
  const box = [[], []];
  for (const p of all) { box[0].push(p[0]); box[1].push(p[1]); }
  if (center && arc[1] - arc[0] === 360) { box[0].push(-1, 1); box[1].push(-1, 1); }
  if (center && arc[1] - arc[0] < 360) for (let g = arc[0]; g <= arc[1]; g += 5) { box[0].push(Math.cos(g * DEG)); box[1].push(Math.sin(g * DEG)); }
  for (const [c, r] of circles) { box[0].push(c[0] - r, c[0] + r); box[1].push(c[1] - r, c[1] + r); }
  const [x0, x1, y0, y1] = [Math.min(...box[0]), Math.max(...box[0]), Math.min(...box[1]), Math.max(...box[1])];
  const w = sizeOf(s.w, '幅');
  const k = Math.min(w / (x1 - x0 || 1), 1.3 * w / (y1 - y0 || 1));
  const at = new Map([...pts].map(([n, p]) => [n, [(p[0] - x0) * k, (p[1] - y0) * k]]));
  const Q = (p) => `(${num(p[0], 3)},${num(p[1], 3)})`;
  const C = (n) => at.get(n);
  const mid = center ? C(center) : order.map(C).reduce((a, p) => add(a, p, 1 / order.length), [0, 0]);
  const scale = (p) => [(p[0] - x0) * k, (p[1] - y0) * k];

  const out = [];
  const sheet = paper();
  const names = [];
  const rule = (a, b) => sheet.line(a, b);
  const ring = (c, rr, from = 0, to = 360) => sheet.path(Array.from({ length: 73 }, (_, i) => { const g = (from + (to - from) * i / 72) * DEG; return [c[0] + rr * Math.cos(g), c[1] + rr * Math.sin(g)]; }));
  if (order.length) out.push(`\\draw[thick] ${order.map((n) => Q(C(n))).join(' -- ')} -- cycle;`);
  if (center) {
    const r = k * radius;
    if (arc[1] - arc[0] === 360) out.push(`\\draw[thick] ${Q(C(center))} circle[radius=${num(r)}];`);
    ring(C(center), r, arc[0], arc[1]);
    if (arc[1] - arc[0] === 360) { /* 円 */ } else out.push(`\\draw[thick] ${Q(C(center))} -- ${Q(C(around[1]))} arc[start angle=${num(arc[0])}, end angle=${num(arc[1])}, radius=${num(r)}] -- cycle;`);
  }
  for (const [c, r] of circles) { out.push(`\\draw ${Q(scale(c))} circle[radius=${num(r * k)}];`); ring(scale(c), r * k); }
  const edges = new Set(order.map((n, i) => seg(n, order[(i + 1) % order.length])));
  const neighbors = new Map([...at.keys()].map((n) => [n, []])); // 点から出ている線の向き（文字をさけるため）
  const join = (a, b) => { rule(C(a), C(b)); neighbors.get(a).push(unit(sub(C(b), C(a)))); neighbors.get(b).push(unit(sub(C(a), C(b)))); };
  order.forEach((n, i) => join(n, order[(i + 1) % order.length]));
  if (center && arc[1] - arc[0] < 360) for (const n of around) join(center, n);
  for (const [a, b] of lines) if (!edges.has(seg(a, b)) && a !== b) { out.push(`\\draw ${Q(C(a))} -- ${Q(C(b))};`); join(a, b); edges.add(seg(a, b)); }
  for (const [a, b, style, long] of styled) {
    const d = long ? unit(sub(C(b), C(a))).map((v) => v * 0.6) : [0, 0];
    out.push(`\\draw${style ? `[${style}]` : ''} ${Q(add(C(a), d, -1))} -- ${Q(add(C(b), d))};`);
    rule(add(C(a), d, -1), add(C(b), d));
    join(a, b);
    if (long) { neighbors.get(a).push(unit(sub(C(a), C(b)))); neighbors.get(b).push(unit(sub(C(b), C(a)))); }
  }
  for (const n of tangents) { const d = sub(C(n), mid); const t = unit([-d[1], d[0]]); const l = k * 0.9; out.push(`\\draw ${Q(add(C(n), t, -l))} -- ${Q(add(C(n), t, l))};`); rule(add(C(n), t, -l), add(C(n), t, l)); neighbors.get(n).push(t, t.map((v) => -v)); }
  // 点の上に乗っている線（垂線の足など）
  for (const n of at.keys()) for (const e of [...order.map((q, i) => [q, order[(i + 1) % order.length]]), ...lines, ...styled]) {
    const [a, b] = [C(e[0]), C(e[1])];
    if (n === e[0] || n === e[1] || len(sub(b, a)) < 1e-6) continue;
    const f = foot(C(n), a, b);
    if (len(sub(f, C(n))) < 1e-4 && len(sub(a, b)) + 1e-4 > len(sub(f, a)) + len(sub(f, b))) neighbors.get(n).push(unit(sub(a, f)), unit(sub(b, f)));
  }

  // 角の印と文字
  const angle = (n) => { // 名前1つなら、その点から出る辺の間。3つなら ∠ABC
    if (n.length === 3) return [n[1], n[0], n[2]];
    const i = order.indexOf(n[0]);
    if (i >= 0) return [n[0], order[(i + 1) % order.length], order[(i + order.length - 1) % order.length]];
    if (n[0] === center && around.length >= 2 && arc[1] - arc[0] < 360) return [center, around[0], around[1]];
    return bad(`角「${n[0]}」は、どの角か決まりません。「∠ABC」のように3文字で書いてください。`);
  };
  const size = ([v, p, q]) => { const a = angleOf(sub(C(p), C(v))); let d = ((angleOf(sub(C(q), C(v))) - a) % 360 + 360) % 360; let from = a; if (d > 180) { from = a + d; d = 360 - d; } if (center === v && arc[1] - arc[0] > 180 && arc[1] - arc[0] < 360) return [arc[0], arc[1] - arc[0]]; return [from, d]; };
  const notes = []; // 文字を置くのは、線を全部引いてから
  const right = ([v, p, q]) => { const [a, b] = [unit(sub(C(p), C(v))), unit(sub(C(q), C(v)))]; const d = 0.24; out.push(`\\draw ${Q(add(C(v), a, d))} -- ${Q(add(add(C(v), a, d), b, d))} -- ${Q(add(C(v), b, d))};`); sheet.path([add(C(v), a, d), add(add(C(v), a, d), b, d), add(C(v), b, d)]); };
  const used = new Map(); // 同じ角に2つ書くときは外側へ
  const mark = (ang, text, arcMark = true) => {
    const [from, d] = size(ang);
    if (d < 0.5) bad(`角「${ang[1]}${ang[0]}${ang[2]}」は、大きさがありません。`);
    const key = ang[0];
    const r = (d < 35 ? 0.75 : d < 60 ? 0.55 : 0.42) + 0.16 * (used.get(key) || 0);
    used.set(key, (used.get(key) || 0) + 1);
    if (arcMark) out.push(`\\draw ${Q(add(C(ang[0]), [Math.cos(from * DEG), Math.sin(from * DEG)], r))} arc[start angle=${num(from)}, end angle=${num(from + d)}, radius=${num(r)}];`);
    if (arcMark) ring(C(ang[0]), r, from, from + d);
    if (!text) return;
    notes.push(() => {
      const list = [];
      for (const [i, part] of [0.5, 0.35, 0.65, 0.22, 0.78].entries()) {
        for (let more = 0; more < 8; more++) {
          const g = (from + d * part) * DEG;
          const dir = [Math.cos(g), Math.sin(g)];
          list.push({ at: add(C(ang[0]), dir, (arcMark ? r : r * 0.9) + more * 0.06), d: dir, g: from + d * part, bias: more * 0.5 + i * 1.5 });
        }
      }
      const q = sheet.pick(text, list, 0.053);
      names.push(`\\node[anchor=${num((((q.g + 180) % 360) + 360) % 360, 0)}, inner sep=1.5pt, font=\\small] at ${Q(q.at)} {${text}};`);
    });
  };
  for (const r of rights) right(r);
  const rightDone = new Set(rights.map((r) => r[0]));
  const sideText = (a, b, text) => {
    const [p, q] = [C(a), C(b)];
    const m = add(p, sub(q, p), 0.5);
    let n = unit([-(q[1] - p[1]), q[0] - p[0]]);
    const away = sub(m, mid);
    const d = n[0] * away[0] + n[1] * away[1];
    if (d < -1e-6 || (Math.abs(d) <= 1e-6 && (n[1] < -1e-6 || (Math.abs(n[1]) <= 1e-6 && n[0] < 0)))) n = [-n[0], -n[1]];
    // 途中に点があるときは、どこからどこまでの長さかがわかるように、点線の弧にそえる
    const between = [...at.keys()].some((k2) => { if (k2 === a || k2 === b) return false; const t = C(k2); return len(sub(t, p)) + len(sub(t, q)) - len(sub(p, q)) < 1e-4; });
    if (between) {
      const L = len(sub(q, p));
      const bend = Math.min(60, 2 * Math.atan(1.3 / L) / DEG);
      const turn = (q[0] - p[0]) * n[1] - (q[1] - p[1]) * n[0] > 0 ? 'left' : 'right';
      out.push(`\\draw[densely dotted] ${Q(p)} to[bend ${turn}=${num(bend, 0)}] node[fill=white, inner sep=1.5pt] {${text}} ${Q(q)};`);
      const curve = Array.from({ length: 21 }, (_, i) => { const t = i / 20; const c = add(add(p, sub(q, p), t), n, 4 * t * (1 - t) * 0.6); return c; });
      sheet.path(curve);
      return;
    }
    notes.push(() => {
      const list = [];
      for (const [i, t] of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74].entries()) for (const side of [1, -1]) list.push({ at: add(p, sub(q, p), t), d: n.map((v) => v * side), bias: i * 1.5 + (side < 0 ? 4 : 0) });
      const c = sheet.pick(text, list, 0.088);
      names.push(`\\node[anchor=${num((angleOf(c.d) + 540) % 360, 0)}, inner sep=2.5pt] at ${Q(c.at)} {${text}};`);
    });
  };
  let ticks = 0;
  let same = 0;
  const texts = [...splitList(s.text)];
  const keyOf = (t) => { const n = namesIn(t.split('=')[0].normalize('NFKC')); return n.length === 2 ? seg(...n) : n.length === 3 ? n[1] : n[0]; };
  const own = new Set(texts.map(keyOf));
  for (const raw of [...marks.filter((t) => !own.has(keyOf(t))), ...texts]) {
    const one = raw.normalize('NFKC').replace(/\\angle/g, '∠').replace(/^角/, '∠');
    const eq = one.indexOf('=');
    const left = (eq < 0 ? one : one.slice(0, eq)).trim();
    const text = eq < 0 ? '' : raw.slice(raw.search(/[=＝]/) + 1).trim();
    const body = left.replace(/^∠/, '');
    const n = namesIn(body);
    if (!n.length || n.join('') !== body || n.length > 3) bad(`「${raw}」の書き方がわかりません。「AB=5」「∠ABC=60°」「AB=CD」のように書いてください。`);
    n.forEach(get);
    const others = text.normalize('NFKC').split('=').map((t) => t.trim().replace(/^∠/, ''));
    const allNames = others.every((t) => { const m = namesIn(t); return m.length && m.join('') === t && m.every((q) => pts.has(q)); });
    if (n.length === 2) {
      if (allNames && others.every((t) => namesIn(t).length === 2)) { // AB=CD: 等しい印
        ticks++;
        for (const [a, b] of [n, ...others.map(namesIn)]) {
          const m = add(C(a), sub(C(b), C(a)), 0.5);
          const d = unit(sub(C(b), C(a)));
          const v = [-d[1], d[0]];
          for (let i = 0; i < ticks; i++) { const c = add(m, d, (i - (ticks - 1) / 2) * 0.08); out.push(`\\draw ${Q(add(c, v, 0.11))} -- ${Q(add(c, v, -0.11))};`); }
        }
      } else if (text) sideText(n[0], n[1], label(text)); else bad(`「${raw}」に、書く文字がありません（例: ${body}=5）。線を引くだけなら「線を加える」に書きます。`);
      continue;
    }
    const ang = angle(n);
    if (allNames && left.startsWith('∠') && text) { // ∠ABC=∠ACB: 同じ印
      const sign = MARKS[same++ % MARKS.length];
      for (const a of [ang, ...others.map((t) => angle(namesIn(t)))]) mark(a, sign, false);
      continue;
    }
    const isRight = /^(?:90\s*(?:°|度|\^\{?\\circ\}?)|直角)$/.test(text.normalize('NFKC'));
    if (isRight && Math.abs(size(ang)[1] - 90) < 0.6) { if (!rightDone.has(ang[0]) || n.length === 3) right(ang); } else mark(ang, text ? label(/^[\d.]+$/.test(text) ? `${text}°` : text) : '');
  }

  // 点の名前。線のないほうへ出す
  for (const [n, p] of at) {
    if (n === HIDDEN) continue;
    const dirs = neighbors.get(n);
    if (center && (n !== center || arc[1] - arc[0] === 360) && around.includes(n)) { const t = sub(p, mid); dirs.push(unit([-t[1], t[0]]), unit([t[1], -t[0]])); }
    const list = [];
    for (let g = 0; g < 360; g += 15) {
      const d = [Math.cos(g * DEG), Math.sin(g * DEG)];
      const clear = dirs.length ? Math.min(...dirs.map((q) => Math.acos(Math.max(-1, Math.min(1, q[0] * d[0] + q[1] * d[1]))) / DEG)) : 180;
      const o = unit(sub(p, mid));
      const outward = len(sub(p, mid)) < 1e-3 ? (d[1] < 0 ? 0.3 : 0) + (d[0] < 0 ? 0.1 : 0) : (o[0] * d[0] + o[1] * d[1]);
      list.push({ at: p, d, g, bias: 6 - Math.min(clear, 75) / 15 - outward * 2.4 });
    }
    if (dirs.length === 0 || (center === n && arc[1] - arc[0] === 360)) out.push(`\\fill ${Q(p)} circle[radius=1.3pt];`);
    const text = pointName(n);
    names.push(`\\node[anchor=${(sheet.pick(text, list, 0.088).g + 180) % 360}, inner sep=2.5pt] at ${Q(p)} {${text}};`);
  }
  notes.forEach((put) => put());
  return { options: '', lines: [...out, ...names] };
}

// ---- 数直線 ----
function line(s) {
  const rels = splitList(s.rel).map((r) => ({ ...inRange(r, (/[a-z]/.exec(r.normalize('NFKC')) || ['x'])[0]), src: r }));
  const points = splitList(s.pts).map((t) => {
    const m = /^\s*([^(（=]+?)\s*(?:[(（](.+)[)）]|=(.+))\s*$/.exec(t);
    if (!m) bad(`点「${t}」は「A(-2)」のように書いてください。`);
    return { name: m[1], ...constant(m[2] || m[3], '点') };
  });
  const own = splitList(s.ticks).map((t) => constant(t, '目盛り'));
  const vs = [...rels.flatMap((r) => [r.lo, r.hi]).filter(Number.isFinite), ...points.map((p) => p.v), ...own.map((t) => t.v)];
  let lo;
  let hi;
  if (String(s.x0 ?? '').trim() && String(s.x1 ?? '').trim()) [lo, hi] = [constant(s.x0, '範囲').v, constant(s.x1, '範囲').v];
  else {
    if (!vs.length) vs.push(-5, 5);
    const spread = Math.max(...vs) - Math.min(...vs) || 2;
    [lo, hi] = [Math.min(...vs) - Math.max(spread * 0.35, 0.8), Math.max(...vs) + Math.max(spread * 0.35, 0.8)];
    if (s.every) [lo, hi] = [Math.floor(lo), Math.ceil(hi)];
  }
  if (!(lo < hi)) bad('範囲は、左に小さい数、右に大きい数を入れてください。');
  const w = sizeOf(s.w, '幅');
  const u = w / (hi - lo);
  const X = (v) => num((Math.min(Math.max(v, lo), hi) - lo) * u);
  const out = [];
  const H = 0.55;
  const levels = rels.map((_, i) => 0.45 + H * i);
  if (s.common && rels.length > 1) { // 共通範囲の斜線
    const [a, b] = [Math.max(lo, ...rels.map((r) => r.lo)), Math.min(hi, ...rels.map((r) => r.hi))];
    if (a < b) {
      const top = Math.min(...levels);
      const lines = hatch(() => true, [(a - lo) * u, (b - lo) * u], [0, top], 1, 1, 0.14);
      out.push(`\\draw[very thin] ${lines.map(([p, q]) => `(${num(p[0])},${num(p[1])})--(${num(q[0])},${num(q[1])})`).join(' ')};`);
    }
  }
  out.push(`\\draw[-stealth] (0,0) -- (${num(w + 0.3)},0) node[right] {${axisName(s.xn || 'x')}};`);
  const shown = [];
  const tick = (v, t) => { if (v < lo - 1e-9 || v > hi + 1e-9) bad(`「${t}」が、いまの範囲の外にあります。`); if (shown.some((q) => Math.abs(q - v) * u < 0.02)) return; shown.push(v); out.push(`\\draw (${X(v)},2pt) -- (${X(v)},-2pt) node[below] {$${t}$};`); };
  for (const r of rels) {
    const sides = relation(r.src).sides;
    for (const a of sides) { const v = value(a); if (Number.isFinite(v)) tick(v, tex(a)); }
  }
  for (const t of own) tick(t.v, t.tex);
  if (s.every) { const g = stepOf(u); for (let n = Math.ceil(lo / g + 1e-9); n * g < hi - 1e-9; n++) tick(n * g, num(n * g, 6)); }
  rels.forEach((r, i) => {
    const y = num(levels[i]);
    const [a, b] = [r.lo, r.hi].map(Number.isFinite);
    const path = [...(a ? [`(${X(r.lo)},0)`, `(${X(r.lo)},${y})`] : [`(0,${y})`]), ...(b ? [`(${X(r.hi)},${y})`, `(${X(r.hi)},0)`] : [`(${num(w)},${y})`])];
    out.push(`\\draw[thick] ${path.join(' -- ')};`);
  });
  for (const r of rels) for (const [v, on] of [[r.lo, r.loIn], [r.hi, r.hiIn]]) if (Number.isFinite(v)) out.push(on ? `\\fill (${X(v)},0) circle[radius=2pt];` : `\\draw[fill=white] (${X(v)},0) circle[radius=2pt];`);
  for (const p of points) { if (p.v < lo || p.v > hi) bad(`点「${p.name}」が、いまの範囲の外にあります。`); out.push(`\\fill (${X(p.v)},0) circle[radius=2pt] node[above=2pt] {${pointName(p.name)}};`); }
  return { options: '', lines: out };
}

// ---- 全体 ----
export const KINDS = { graph: '座標平面のグラフ', tri: '三角形', poly: '多角形', circle: '円・おうぎ形', line: '数直線' };
const MAKE = { graph, tri: (s) => shape(s, triangle(s)), poly: (s) => shape(s, polygon(s)), circle: (s) => shape(s, round(s)), line };
export const DEFAULTS = {
  graph: { x0: '-1', x1: '5', y0: '', y1: '', w: '6', h: '', ticks: 'なし', xt: '', yt: '', grid: false, xn: 'x', yn: 'y', items: [{ t: 'f', e: 'y=x^2-4x+3', d: '', o2: 'かかない', s: '実線', l: false }, { t: 'p', e: '(2,-1)', h: true, o: false, a: '' }] },
  tri: { cond: 'AB=5, BC=6, CA=4', same: true, base: 'BC', add: '', lines: '', text: '', w: '5' },
  poly: { shape: '平行四辺形', n: '5', a: '6', b: '4', c: '60', iso: true, names: 'ABCD', pts: 'A(1,4), B(0,0), C(5,1), D(4,3)', add: 'O=ACとBDの交点', lines: 'AC, BD', text: '', w: '6' },
  circle: { shape: '円', r: '1', o: 'O', on: 'A=110°, B=210°, C=330°', angle: '120', names: 'AB', add: '', lines: 'AB, AC, OB, OC', text: '∠BAC=x, ∠BOC', w: '4.5' },
  line: { rel: 'x≧-1, x<3', common: true, pts: '', ticks: '', every: false, x0: '', x1: '', xn: 'x', w: '7' },
};
export function makeFigure(spec) {
  const s = { ...DEFAULTS[spec.k], ...spec };
  if (!MAKE[s.k]) bad('この図の種類は、この版では扱えません。');
  const { options, lines } = MAKE[s.k](s);
  return `\\begin{tikzpicture}${options ? `[${options}]` : ''}\n${lines.map((l) => `  ${l}\n`).join('')}\\end{tikzpicture}`;
}

// ---- 原稿に入れる・入っている図を見つける ----
const HEAD = '% 図（「図・グラフ」ボタンで直せます）: ';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const packed = (spec) => ({ k: spec.k, ...Object.fromEntries(Object.entries(spec).filter(([k, v]) => k !== 'k' && k in DEFAULTS[spec.k] && !same(v, DEFAULTS[spec.k][k]))) });
const indented = (text, pad) => text.split('\n').map((l) => pad + l).join('\n');
const PLACE = { 中央: 'center', 右: 'flushright', 左: '' };
export const PLACES = Object.keys(PLACE);
export function figureText(spec, place = '') {
  const inner = `${HEAD}${JSON.stringify(packed(spec))}\n${makeFigure(spec)}`;
  return PLACE[place] ? `\\begin{${PLACE[place]}}\n${indented(inner, '  ')}\n\\end{${PLACE[place]}}` : inner;
}
// pos のところにある図 → { from, to, pad, spec, touched（手で直してあるか） }
export function figureAt(src, pos) {
  const re = /^([ \t]*)% 図（[^）\n]*）: (\{.*\})[ \t]*\n/gm;
  for (const m of src.matchAll(re)) {
    const end = src.indexOf('\\end{tikzpicture}', m.index + m[0].length);
    if (end < 0) continue;
    const to = end + '\\end{tikzpicture}'.length;
    if (!/^\s*\\begin\{tikzpicture\}/.test(src.slice(m.index + m[0].length, to)) || pos < m.index || pos > to) continue;
    let spec;
    try { spec = JSON.parse(m[2]); } catch { continue; }
    if (!spec || !MAKE[spec.k]) continue;
    spec = { ...DEFAULTS[spec.k], ...spec };
    const squeeze = (t) => t.replace(/\s+/g, '');
    let made = '';
    try { made = makeFigure(spec); } catch { /* 前の版で作ったもの */ }
    return { from: m.index, to, pad: m[1], spec, touched: squeeze(made) !== squeeze(src.slice(m.index + m[0].length, to)) };
  }
  return null;
}
export const replaceFigure = (found, spec) => ({ from: found.from, to: found.to, insert: indented(figureText(spec), found.pad) });
// 窓の中の見本
export const figurePage = (spec, preamble = '') => `\\documentclass[uplatex,dvipdfmx,11pt,nomag*]{jsarticle}\n\\usepackage[dvipdfmx,papersize={340mm,420mm},margin=15mm]{geometry}\n\\usepackage{amsmath,amssymb}\n\\usepackage{tikz}\n${preamble}\\pagestyle{empty}\n\\begin{document}\n\\noindent\n${makeFigure(spec)}\n\\end{document}\n`;
