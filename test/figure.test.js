'use strict';
const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/figure.mjs');

const graph = (x0, x1, items, more) => F.makeFigure({ k: 'graph', x0: String(x0), x1: String(x1), items, w: '8', ...more });
const f = (e, more) => ({ t: 'f', e, s: '実線', ...more });
// 太い線で引いた曲線の上の点を、ベジエ曲線を計算して求める
function curves(text, style = 'thick') {
  const out = [];
  for (const line of text.split('\n').filter((l) => l.includes(`\\draw[${style}]`) && !/circle|ellipse/.test(l))) {
    const nums = [...line.matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const pts = [];
    let i = 1;
    let at = nums[0];
    for (const op of line.match(/\.\. controls|--/g) || []) {
      if (op === '--') { const q = nums[i++]; for (let t = 0; t <= 1; t += 0.25) pts.push([at[0] + (q[0] - at[0]) * t, at[1] + (q[1] - at[1]) * t]); at = q; continue; }
      const [a, b, c] = nums.slice(i, i + 3);
      i += 3;
      for (let t = 0; t <= 1; t += 0.1) pts.push([0, 1].map((k) => (1 - t) ** 3 * at[k] + 3 * (1 - t) ** 2 * t * a[k] + 3 * (1 - t) * t * t * b[k] + t ** 3 * c[k]));
      at = c;
    }
    out.push(pts);
  }
  return out;
}
const scale = (text) => /x=([\d.]+)cm, y=([\d.]+)cm/.exec(text).slice(1).map(Number);

test('関数のグラフは、式の上を通る', () => {
  const list = {
    'y=x^2-4x+3': (x) => x * x - 4 * x + 3, 'y=x^3-3x': (x) => x ** 3 - 3 * x, 'y=2sin(x-π/3)': (x) => 2 * Math.sin(x - Math.PI / 3), 'y=1/x': (x) => 1 / x, 'y=tan x': Math.tan, 'y=2^x': (x) => 2 ** x,
    'y=log_2 x': (x) => Math.log2(x), 'y=|x^2-2x-3|': (x) => Math.abs(x * x - 2 * x - 3), 'y=√(x+1)': (x) => Math.sqrt(x + 1), 'x+2y=4': (x) => (4 - x) / 2, 'f(x)=e^(-x^2)': (x) => Math.exp(-x * x), 'x^2/2-1': (x) => x * x / 2 - 1, 'xy=2': (x) => 2 / x,
  };
  for (const [e, g] of Object.entries(list)) {
    const t = graph(-4, 4, [f(e)]);
    const [ux, uy] = scale(t);
    const cs = curves(t);
    assert.ok(cs.length, e);
    for (const [x, y] of cs.flat()) {
      // 曲線の上でいちばん近い点までの距離（cm）
      let best = Infinity;
      for (let k = -200; k <= 200; k++) { const z = x + k * 0.0002; const v = g(z); if (Number.isFinite(v)) best = Math.min(best, Math.hypot((z - x) * ux, (v - y) * uy)); }
      assert.ok(best < 0.03, `${e} (${x}, ${y}) が ${best}cm ずれている`);
    }
  }
  // 制御点も、グラフの外へ大きくはみ出さない（はみ出すと、図の上下に余白ができる）
  for (const e of ['y=x^3-3x^2+4', 'y=x^2-4x+3', 'x=y^2-2', 'y=1/x', 'y=x^4-4x^2']) {
    const t = F.makeFigure({ k: 'graph', x0: '-2', x1: '4', y0: '-2.5', y1: '6', items: [f(e)] });
    for (const [, x, y] of t.slice(t.indexOf('[thick]')).matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)) assert.ok(x >= -2.31 && x <= 4.31 && y >= -2.93 && y <= 6.43, `${e} (${x}, ${y})`);
  }
  assert.equal(curves(graph(-4, 4, [f('y=1/x')])).length, 2); // 切れ目をつながない
  assert.equal(curves(graph(-4, 4, [f('y=tan x')])).length, 3);
  assert.equal(curves(graph(-2, 2, [f('y=|x|/x')])).length, 2);
  assert.equal(curves(graph(-2, 3, [f('y=(x^2-1)/(x-1)')])).length, 1); // 1点だけ値がないところは、つなぐ
  assert.match(graph(-1, 5, [f('y=x^2-4x+3')]), /\\draw\[thick\] \S+(?: \.\. controls \S+ and \S+ \.\. \S+){1,2};/); // 放物線は1本で書ける
});

test('円・だ円・双曲線・縦の線', () => {
  assert.match(graph(-3, 3, [f('x^2+y^2=4')]), /\(0,0\) circle\[radius=2\.667cm\]/);
  assert.match(graph(-5, 5, [f('(x-1)^2/9+(y+1)^2/4=1')]), /\(1,-1\) ellipse\[x radius=2\.4cm, y radius=1\.6cm\]/);
  const h = curves(graph(-6, 6, [f('x^2/9-y^2/4=1')]));
  assert.equal(h.length, 2);
  for (const [x, y] of h.flat()) assert.ok(Math.abs(x * x / 9 - y * y / 4 - 1) < 0.05, `${x}, ${y}`);
  for (const [x, y] of curves(graph(-2, 5, [f('y^2=4x')])).flat()) assert.ok(Math.abs(y * y - 4 * x) < 0.05);
  assert.ok(curves(graph(-3, 3, [f('x=2')])).flat().every(([x]) => x === 2));
  // 円の一部だけが入るとき
  for (const [x, y] of curves(graph(0, 3, [f('x^2+y^2=4')], { y0: '0', y1: '3' })).flat()) assert.ok(Math.abs(Math.hypot(x, y) - 2) < 0.02, `${x}, ${y}`);
});

test('範囲・点・目盛り・斜線', () => {
  const t = graph(-1, 5, [f('y=x^2-4x+5', { d: '0≦x<3', o2: '点線', l: true }), { t: 'p', e: 'P(2,1)', h: true }]);
  const xs = curves(t).flat().map((p) => Number(p[0].toFixed(6)));
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [0, 3]);
  assert.match(t, /\\draw\[densely dashed\]/);
  assert.match(t, /\\fill \(0,5\) circle/); // 含む端は黒丸、含まない端は白丸
  assert.match(t, /\\draw\[fill=white\] \(3,2\) circle/);
  assert.match(t, /\{\$y=x\^\{2\}-4x\+5\$\}/);
  assert.match(t, /\{\$\\mathrm\{P\}\$\}/);
  const s = graph(-1, 7, [f('y=sin x')], { xt: 'π/2, 3π/2', yt: '1' });
  assert.match(s, /\{\$\\dfrac\{\\pi\}\{2\}\$\}/);
  assert.match(s, /\{\$\\dfrac\{3\\pi\}\{2\}\$\}/);
  // 斜線は、条件を満たすところにだけ引く
  const r = graph(-3, 3, [{ t: 'r', e: 'x^2+y^2≦4, y>x+1' }]);
  const line = r.split('\n').find((l) => l.includes('very thin'));
  const p = [...line.matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(p.length > 20);
  for (const [x, y] of p) assert.ok(x * x + y * y < 4.02 && y > x + 0.99, `${x}, ${y}`);
  assert.match(r, /circle\[radius/); // 境目の線も引く
  const area = graph(-1, 4, [f('y=x^2/2+1'), { t: 'r', e: '1≦x≦2, 0≦y≦x^2/2+1' }]);
  const side = area.split('\n').filter((l) => /^ {2}\\draw \(/.test(l)).map((l) => [...l.matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((m) => m.slice(1).map(Number)));
  assert.ok(side.some(([a, b]) => a[0] === 1 && Math.abs(a[1]) < 0.01 && Math.abs(b[1] - 1.5) < 0.01), '左の縦線は、斜線に接するところだけ');
});

test('三角形は、書いた条件どおりの形になる', () => {
  const corners = (spec) => {
    const t = F.makeFigure({ k: 'tri', ...spec });
    return [...t.split('\n')[1].matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((m) => m.slice(1).map(Number));
  };
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const ang = (v, p, q) => { const [a, b] = [Math.atan2(p[1] - v[1], p[0] - v[0]), Math.atan2(q[1] - v[1], q[0] - v[0])]; const g = Math.abs(a - b) * 180 / Math.PI; return g > 180 ? 360 - g : g; };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02 * Math.abs(b), `${a} ≠ ${b}`);
  let [A, B, C] = corners({ cond: 'AB=5, BC=6, CA=4' });
  near(d(A, B) / d(B, C), 5 / 6); near(d(C, A) / d(B, C), 4 / 6);
  [A, B, C] = corners({ cond: 'AB=5, AC=4, A=60°' });
  near(d(A, B) / d(A, C), 5 / 4); near(ang(A, B, C), 60);
  [A, B, C] = corners({ cond: 'BC=6, B=45°, C=60°' });
  near(ang(B, A, C), 45); near(ang(C, A, B), 60);
  [A, B, C] = corners({ cond: '∠C=90°、AB=13、BC=5' });
  near(d(A, C) / d(B, C), 12 / 5); near(ang(C, A, B), 90);
  [A, B, C] = corners({ cond: 'AB=√3, AC=1, ∠BAC=150°' });
  near(ang(A, B, C), 150); near(d(A, B) / d(A, C), Math.sqrt(3));
  for (const [cond, re] of [['AB=1, BC=2, CA=5', /三角形になりません/], ['AB=5, BC=6', /3つ/], ['A=60°, B=60°, C=60°', /1つは辺/], ['AB=5, A=100°, B=90°', /180°/], ['AB', /のように書いて/], ['AB=5, BC=6, CA=4, A=20°', /合っていません/]]) assert.throws(() => F.makeFigure({ k: 'tri', cond }), re, cond);
});

test('加えた点と線、書く文字', () => {
  const t = F.makeFigure({ k: 'tri', cond: 'AB=13, BC=14, CA=15', add: 'H=AからBCへの垂線, M=BCの中点, G=重心', lines: 'AM 点線, 外接円', text: 'AH=h, ∠B=∠C, AB=AC', w: '7' });
  assert.match(t, /\$h\$/);
  assert.match(t, /\\bullet/);
  assert.match(t, /\\draw\[densely dotted\]/);
  assert.match(t, /to\[bend/); // 途中に点がある BC の長さは、弧にそえる
  assert.match(t, /\\draw \S+ circle\[radius=3\.5\];/); // 外接円が幅いっぱい
  for (const [spec, re] of [[{ add: 'H=あ' }, /わかりません/], [{ add: 'A=BCの中点' }, /もうあります/], [{ lines: 'AZ' }, /「Z」がありません/], [{ text: 'AB' }, /書く文字/], [{ lines: 'Aの接線' }, /円で/], [{ w: '100' }, /1〜30/]]) assert.throws(() => F.makeFigure({ k: 'tri', ...spec }), re);
  assert.match(F.makeFigure({ k: 'poly', shape: '正多角形', n: '6', names: '', add: '', lines: '' }), /cycle;/);
  for (const shape of F.POLYGONS) assert.match(F.makeFigure({ k: 'poly', shape, n: '5' }), /cycle;/, shape);
  assert.match(F.makeFigure({ k: 'circle', text: '', lines: '' }), /mathrm\{O\}/);
  const bare = F.makeFigure({ k: 'circle', o: '', text: '', lines: '' }); // 中心の欄が空なら、中心をかかない
  assert.ok(!/mathrm\{O\}|中心|circle\[radius=1\.3pt\]/.test(bare), bare);
  assert.match(F.makeFigure({ k: 'graph', x0: '-1', x1: '3', items: [f('y=x'), { t: 'p', e: '①(1,1)', h: false, o: false, a: '右' }] }), /\{①\}/);
  for (const shape of F.ROUNDS) assert.match(F.makeFigure({ k: 'circle', shape, text: '', lines: '' }), /thick/, shape);
  assert.throws(() => F.makeFigure({ k: 'circle', on: 'A' }), /左回り/);
});

test('数直線は、含む端を黒丸、含まない端を白丸にする', () => {
  const t = F.makeFigure({ k: 'line', rel: 'x≧-1, x<3', w: '7' });
  assert.equal((t.match(/\\fill \(/g) || []).length, 1);
  assert.equal((t.match(/fill=white/g) || []).length, 1);
  assert.match(t, /very thin/); // 共通範囲
  assert.match(F.makeFigure({ k: 'line', rel: '', pts: 'A(-3), B(1.5)', every: true }), /\\mathrm\{B\}/);
  assert.throws(() => F.makeFigure({ k: 'line', rel: '3<x<1' }), /あてはまる数/);
});

test('文字の書き方', () => {
  for (const [a, b] of [['5cm', '$5\\,\\mathrm{cm}$'], ['60°', '$60^{\\circ}$'], ['x', '$x$'], ['√3', '$\\sqrt{3}$'], ['$a_1$', '$a_1$'], ['高さ', '高さ'], ['2x', '$2x$'], ['a+1', '$a+1$'], ['50%', '50\\%'], ['AB', '$\\mathrm{AB}$'], ['', '']]) assert.equal(F.label(a), b, a);
  assert.match(graph(0, 5, [f('y=x')], { xn: '時間 (分)', yn: 'y (m)' }), /\{時間 \(分\)\}[^]*\{\$y\$ \(\$\\mathrm\{m\}\$\)\}/);
});

test('原稿に入れた図を、あとから見つけて直せる', () => {
  const spec = { ...F.DEFAULTS.tri, k: 'tri', cond: 'AB=5, AC=4, A=60°' };
  const block = F.figureText(spec, '中央');
  const src = `あ\n${block}\nい\n`;
  assert.match(block, /^\\begin\{center\}\n {2}% 図（「図・グラフ」ボタンで直せます）: \{"k":"tri","cond":"AB=5, AC=4, A=60°"\}\n {2}\\begin\{tikzpicture\}/); // 既定と同じものは書かない
  const hit = F.figureAt(src, src.indexOf('\\draw') + 3);
  assert.deepEqual(hit.spec, spec);
  assert.equal(hit.touched, false);
  assert.equal(F.figureAt(src, 0), null);
  assert.equal(F.figureAt(src, src.length), null);
  const c = F.replaceFigure(hit, { ...spec, cond: 'AB=5, AC=5, A=60°' });
  const next = src.slice(0, c.from) + c.insert + src.slice(c.to);
  assert.equal((next.match(/tikzpicture/g) || []).length, 2);
  assert.match(next, /^あ\n\\begin\{center\}\n {2}% 図/);
  assert.match(next, /\n\\end\{center\}\nい\n$/);
  assert.equal(F.figureAt(next, next.indexOf('\\draw')).spec.cond, 'AB=5, AC=5, A=60°');
  assert.equal(F.figureAt(src.replace('thick', 'very thick'), src.indexOf('\\draw')).touched, true); // 手で直したもの
  assert.equal(F.figureAt(src.replace('"tri"', '"zzz"'), src.indexOf('\\draw')), null);
  for (const k of Object.keys(F.KINDS)) { const t = F.figureText({ k }); assert.equal(F.figureAt(t, 5).touched, false, k); }
});
