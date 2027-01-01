'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { TOPICS, SIZES, makeProblems, guess, random, clues, problemAt, planProblems, daimonText, problemsPage } = require('../src/ruidai.mjs');
const { parse, value, relation } = require('../src/expr.mjs');
const { outline, apply } = require('../app/outline.mjs');

// 答えは、作るときとは別のやり方（代入・総当たり・数値での計算）で確かめる
const near = (a, b, tol = 1e-7) => Math.abs(a - b) <= tol * (1 + Math.abs(a) + Math.abs(b));
const N = (tex, vars = {}) => value(parse(tex.replace(/\\cdot/g, '*')), vars);
const sin = (d) => Math.sin(d * Math.PI / 180);
const cos = (d) => Math.cos(d * Math.PI / 180);
const maths = (s) => [...s.matchAll(/\$([^$]+)\$/g)].map((m) => m[1]);
const lastOf = (a) => maths(a).at(-1).split('=').at(-1); // 最後の式の、最後の = の右
const same = (p, s, vars = ['x']) => { for (const t of [0.37, -1.61, 2.9]) { const v = Object.fromEntries(vars.map((k, i) => [k, t * (i + 1) + i * 0.7])); if (!near(N(p, v), N(s, v))) return false; } return true; };
const ints = (s) => (s.match(/-?\d+/g) || []).map(Number);
const grad = (f, x) => (f(x + 1e-5) - f(x - 1e-5)) / 2e-5;
const roots = (a) => /x=(.+)$/.exec(maths(a).at(-1))[1].split(/,\\ /).flatMap((t) => (t.includes('\\pm') ? [t.replace('\\pm', '+'), t.replace('\\pm', '-')] : [t])).map((t) => N(t));
const holds = (tex, x) => { const { sides, ops } = relation(tex.replace(/\\leqq/g, '<=').replace(/\\geqq/g, '>=')); const v = sides.map((a) => value(a, { x })); return ops.every((op, i) => ({ '<': v[i] < v[i + 1], '>': v[i] > v[i + 1], '<=': v[i] <= v[i + 1], '>=': v[i] >= v[i + 1] })[op]); };
const solves = (q, xs) => { const [l, r] = q.split('='); return xs.length > 0 && xs.every((x) => near(N(l, { x }), N(r, { x }))); };
const factorsOf = (a) => (maths(a)[0].match(/\([^()]*\)/g) || []).length + (/\^2$/.test(maths(a)[0]) ? 1 : 0);
const integral = (f, a, b) => { const n = 2000; const h = (b - a) / n; let s = f(a) + f(b); for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2); return s * h / 3; };
const num = (s) => Number(s);
const expand = (p) => same(p.q, maths(p.a)[0]) && !/\(/.test(maths(p.a)[0]);
const factored = (p) => same(p.q, maths(p.a)[0]) && factorsOf(p.a) === 2;
const rational = (p) => near(N(p.q), N(maths(p.a)[0])) && !/\\dfrac\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\{[^{}]*\\sqrt/.test(maths(p.a)[0]);
const CHECK = {
  seifu: (p) => near(N(p.q), N(maths(p.a)[0])), moji: expand, shiki2: (p) => same(p.q, maths(p.a)[0], ['x', 'y']),
  houteishiki1: (p) => solves(p.q, roots(p.a)),
  hirei: (p) => { const [x, y] = ints(maths(p.q).filter((t) => /=/.test(t)).join()); return near(N(lastOf(p.a), { x }), y); },
  hanpirei: (p) => { const [x, y] = ints(maths(p.q).filter((t) => /=/.test(t)).join()); return near(N(lastOf(p.a), { x }), y); },
  renritsu: (p) => { const [x, y] = ints(p.a); return p.q.replace(/\\(?:begin|end)\{cases\}/g, '').split('\\\\').every((e) => { const [l, r] = e.split('='); return near(N(l, { x, y }), N(r)); }); },
  chokusen: (p) => { const [[a, b], [c, d]] = maths(p.q).map(ints); return near(N(lastOf(p.a), { x: a }), b) && near(N(lastOf(p.a), { x: c }), d); },
  tenkai1: expand, tenkai2: expand, tenkai3: expand, tenkai4: expand, tenkai5: expand, insu1: factored, insu2: factored, insu3: factored, insu4: factored,
  heihokon: (p) => near(N(p.q), N(lastOf(p.a))), yurika1: rational, yurika2: rational,
  niji1: (p) => solves(p.q, roots(p.a)), niji2: (p) => solves(p.q, roots(p.a)) && roots(p.a).length === 2,
  henka: (p) => { const m = maths(p.q); const f = (x) => N(m[0].split('=')[1], { x }); const [s, t] = [num(m[2]), num(m[3])]; return near((f(t) - f(s)) / (t - s), N(lastOf(p.a))); },
  sanheihou: (p) => { const [a, b] = maths(p.q).map(num); return near(/斜辺の長さが/.test(p.q) ? Math.sqrt(a * a - b * b) : Math.hypot(a, b), N(lastOf(p.a))); },
  futoushiki1: (p) => { const s = maths(p.a).at(-1); for (let x = -60; x <= 60; x += 0.25) if (holds(p.q, x) !== holds(s, x)) return false; return true; },
  futoushiki2: (p) => { const list = maths(p.a).at(-1).split(/,\\ /); for (let x = -20; x <= 20; x += 0.25) if (holds(p.q, x) !== list.some((s) => holds(s, x))) return false; return true; },
  chouten: (p) => { const [a, b] = ints(maths(p.a).at(-1)); const f = (x) => N(p.q.slice(2), { x }); return near(f(a), b) && near(f(a + 1), f(a - 1)) && same(p.q.slice(2), maths(p.a)[0].slice(2)); },
  saidai: (p) => {
    const [, e, s, t] = /^y=(.*)\\ \((-?\d+)\\leqq x\\leqq (-?\d+)\)$/.exec(p.q);
    const ys = []; for (let i = 0; i <= 1000; i++) ys.push([N(e, { x: num(s) + (t - s) * i / 1000 }), num(s) + (t - s) * i / 1000]);
    const [, x1, y1, x2, y2] = maths(p.a).map((m) => (/^-?\d+$/.test(m) ? num(m) : num(m.split('=').at(-1))));
    return near(Math.max(...ys.map((y) => y[0])), y1, 1e-5) && near(Math.min(...ys.map((y) => y[0])), y2, 1e-5) && near(N(e, { x: x1 }), y1) && near(N(e, { x: x2 }), y2);
  },
  sankakuhi: (p) => { const v = {}; for (const m of [...maths(p.q), ...maths(p.a)]) { const t = /^\\(sin|cos|tan)\\theta=(.*)$/.exec(m); if (t) v[t[1]] = N(t[2].split('=').at(-1)); } return near(v.sin ** 2 + v.cos ** 2, 1) && near(v.tan, v.sin / v.cos) && v.cos > 0; },
  yogen: (p) => { const [, b, c, A] = maths(p.q).map((m) => num((/=(\d+)/.exec(m) || [])[1])); return near(Math.sqrt(b * b + c * c - 2 * b * c * cos(A)), N(lastOf(p.a))); },
  seigen: (p) => { const [, a, A, B] = maths(p.q).map((m) => num((/=(\d+)/.exec(m) || [])[1])); return near(a * sin(B) / sin(A), N(lastOf(p.a))); },
  menseki: (p) => { const [, b, c, A] = maths(p.q).map((m) => num((/=(\d+)/.exec(m) || [])[1])); return near(b * c * sin(A) / 2, N(lastOf(p.a))); },
  bunsan: (p) => { const x = ints(maths(p.q)[0]); const a = x.reduce((s, v) => s + v) / 5; return near(a, num(maths(p.a)[0])) && near(x.reduce((s, v) => s + v * v, 0) / 5 - a * a, N(lastOf(p.a))); },
  junretsu: (p) => { const [n, k] = ints(maths(p.q).join()); const go = (used, d) => (d === k ? 1 : Array.from({ length: n }, (_, i) => i).filter((i) => !used.includes(i)).reduce((s, i) => s + go([...used, i], d + 1), 0)); return go([], 0) === num(lastOf(p.a)); },
  kumiawase: (p) => { const [n, k] = ints(maths(p.q).join()); let c = 0; for (let i = 0; i < 2 ** n; i++) if (i.toString(2).replace(/0/g, '').length === k) c++; return c === num(lastOf(p.a)); },
  pc: (p) => { const [n, k] = ints(p.q); const C = /C/.test(p.q); let v = 1; for (let i = 0; i < k; i++) v = C ? v * (n - i) / (i + 1) : v * (n - i); return near(v, num(lastOf(p.a))); },
  saikoro: (p) => {
    const k = num(maths(p.q)[0] ?? 0); const t = p.q; let n = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (/和が\$\d+\$にな/.test(t) ? a + b === k : /以下/.test(t) ? a + b <= k : /以上/.test(t) ? a + b >= k : /倍数/.test(t) ? (a + b) % k === 0 : /奇数/.test(t) ? a % 2 && b % 2 : /差/.test(t) ? a - b === 1 || b - a === 1 : /同じ目/.test(t) ? a === b : a * b === k) n++;
    return near(n / 36, N(lastOf(p.a)));
  },
  tama: (p) => { const [a, b] = ints(maths(p.q).join()); const balls = [...Array(a).fill(1), ...Array(b).fill(0)]; let [n, all] = [0, 0]; balls.forEach((u, i) => balls.forEach((v, j) => { if (j <= i) return; all++; if (/とも赤/.test(p.q) ? u && v : /1個ずつ/.test(p.q) ? u !== v : u === v) n++; })); return near(n / all, N(lastOf(p.a))); },
  yakusu: (p) => { const [a, b] = ints(maths(p.q).join()); let [g, l] = [Math.min(a, b), Math.max(a, b)]; while (a % g || b % g) g--; while (l % a || l % b) l++; const s = maths(p.a).map(num); return s[0] === g && s[1] === l; },
  hukuso: (p) => { const z = (t) => { const f = (i) => N(t.replace(/i/g, 'x'), { x: i }); return [f(0), f(1) - f(0)]; }; const [[a, b], [c, d]] = p.q.slice(1, -1).split(')(').map(z); const w = z(maths(p.a)[0]); return near(a * c - b * d, w[0]) && near(a * d + b * c, w[1]); },
  kaikeisu: (p) => { const f = (x) => N(maths(p.q)[0].split('=')[0], { x }); const c = f(0); const a = (f(1) + f(-1)) / 2 - c; const b = f(1) - a - c; return near((b * b - 2 * a * c) / (a * a), N(lastOf(p.a))); },
  joyo: (p) => { const [P, d] = maths(p.q); const x = -N(d, { x: 0 }); return near(N(P.replace('P(x)=', ''), { x }), N(lastOf(p.a))); },
  en: (p) => { const [l] = p.q.split('='); const [h, k] = ints(maths(p.a)[1]); const R = num(maths(p.a)[2]); return [0, 1, 2, 3].every((i) => near(N(l, { x: h + R * Math.cos(i + 0.3), y: k + R * Math.sin(i + 0.3) }), 0, 1e-6)); },
  sankakueq: (p) => { const [l, v] = p.q.split('='); const f = Math[/sin|cos|tan/.exec(l)[0]]; const list = maths(p.a)[0].slice(7).split(/,\\ /).map((t) => N(t)); let n = 0; for (let i = 0; i < 24; i++) if (Math.abs(f(i * Math.PI / 12) - N(v)) < 1e-9) n++; return list.length === n && n === 2 && list.every((t) => t >= 0 && t < 2 * Math.PI && near(f(t), N(v))); },
  shisueq: (p) => solves(p.q, [N(lastOf(p.a))]), taisu: (p) => near(N(p.q), N(lastOf(p.a))), taisueq: (p) => solves(p.q, [N(lastOf(p.a))]),
  bibun: (p) => [0.7, -1.3, 2.2].every((x) => near(grad((t) => N(p.q.slice(2), { x: t }), x), N(maths(p.a)[0].slice(3), { x }), 1e-5)),
  gousei: (p) => [0.7, -0.3, 1.2].every((x) => near(grad((t) => N(p.q.slice(2), { x: t }), x), N(lastOf(p.a), { x }), 1e-4)),
  sekibibun: (p) => [0.7, -0.3, 0.4].every((x) => near(grad((t) => N(p.q.slice(2), { x: t }), x), N(lastOf(p.a), { x }), 1e-4)),
  sessen: (p) => { const [e, at] = maths(p.q); const [a, b] = ints(at); const f = (x) => N(e.slice(2), { x }); const g = (x) => N(lastOf(p.a), { x }); return near(f(a), b) && near(g(a), b) && near(g(a + 1) - g(a), grad(f, a), 1e-5); },
  kyokuchi: (p) => { const f = (x) => N(p.q.slice(2), { x }); const m = maths(p.a).map((t) => (t.includes('y') ? null : N(t.split('=').at(-1)))); const [, x1, y1, x2, y2] = m; return near(f(x1), y1) && near(f(x2), y2) && f(x1 + 0.01) < y1 && f(x1 - 0.01) < y1 && f(x2 + 0.01) > y2 && f(x2 - 0.01) > y2; },
  teisekibun: (p) => { const [, s, t, e] = /^\\int_\{(-?\d+)\}\^\{(-?\d+)\}\((.*)\)\\,dx$/.exec(p.q); return near(integral((x) => N(e, { x }), num(s), num(t)), N(lastOf(p.a)), 1e-6); },
  menseki2: (p) => { const f = (x) => N(p.q.slice(2), { x }); const [u, v] = ints(maths(p.a)[1]); return near(f(u), 0) && near(f(v), 0) && near(Math.abs(integral(f, u, v)), N(lastOf(p.a)), 1e-6); },
  tousa: (p) => { const [i, x, j, y] = maths(p.q).slice(0, 4).map(num); const f = (n) => N(lastOf(p.a).replace(/n/g, 'x'), { x: n }); return near(f(i), x) && near(f(j), y); },
  tousawa: (p) => { const [a, d, n] = maths(p.q).map(num); let s = 0; for (let i = 0; i < n; i++) s += a + i * d; return s === num(lastOf(p.a)); },
  touhiwa: (p) => { const [a, q, n] = maths(p.q).map(num); let [s, t] = [0, a]; for (let i = 0; i < n; i++) { s += t; t *= q; } return s === num(lastOf(p.a)); },
  sigma: (p) => { const e = /\((.*)\)$/.exec(p.q)[1].replace(/k/g, 'x'); return [1, 4, 9].every((n) => { let s = 0; for (let k = 1; k <= n; k++) s += N(e, { x: k }); return near(s, N(lastOf(p.a).replace(/n/g, 'x'), { x: n })); }); },
  kyokugen: (p) => { const [, a, e] = /^\\lim_\{x\\to (-?\d+)\}(.*)$/.exec(p.q); return near(N(e, { x: num(a) + 1e-6 }), num(lastOf(p.a)), 1e-5); },
  naiseki: (p) => { const [a, b, c, d] = ints(p.q); return a * c + b * d === num(lastOf(p.a)); },
  nasukaku: (p) => { const [a, b, c, d] = ints(p.q); return near(Math.acos((a * c + b * d) / Math.hypot(a, b) / Math.hypot(c, d)) * 180 / Math.PI, ints(lastOf(p.a))[0]); },
  ookisa: (p) => { const [a, b, v] = maths(p.q); const [[a1, a2], [b1, b2]] = [ints(a), ints(b)]; const f = (x, y) => N(v.replace('\\vec{a}', 'x').replace('\\vec{b}', 'y'), { x, y }); return near(Math.hypot(f(a1, b1), f(a2, b2)), N(maths(p.a).at(-1))); },
};

test('どの型も、答えが正しい', () => {
  assert.deepEqual(TOPICS.filter((t) => !CHECK[t.id]).map((t) => t.id), []);
  for (const t of TOPICS) {
    for (const size of Object.keys(SIZES)) {
      for (let seed = 1; seed <= 5; seed++) {
        const list = makeProblems(t.id, 10, { seed, size });
        assert.ok(list.length >= (t.id === 'sankakuhi' ? 8 : 10), `${t.id} ${size}: ${list.length}問しか作れない`);
        for (const p of list) {
          let good = false;
          try { good = CHECK[t.id](p); } catch (e) { assert.fail(`${t.id}: ${e.message}\n${p.q}\n${p.a}`); }
          assert.ok(good, `${t.id}\n問題 ${p.q}\n答え ${p.a}`);
          // 見た目: 係数の1や +- が残っていない、$ の数が合っている
          for (const s of [p.q, p.a]) assert.ok(!/\+-|--|(?<![\d.}])1[a-z](?![a-z])|undefined|NaN|Infinity/.test(s.replace(/\\[a-zA-Z]+/g, ' ')) && (s.match(/\$/g) || []).length % 2 === 0, `${t.id}: ${s}`);
        }
      }
    }
  }
});

test('同じ種なら同じ問題になり、もとの問題とは重ならない', () => {
  assert.deepEqual(makeProblems('niji1', 5, { seed: 3 }), makeProblems('niji1', 5, { seed: 3 }));
  assert.notDeepEqual(makeProblems('niji1', 5, { seed: 3 }), makeProblems('niji1', 5, { seed: 4 }));
  const list = makeProblems('sankakueq', 16, { seed: 1, avoid: ['\\sin \\theta = \\dfrac{1}{2}'] });
  assert.equal(list.length, 15);
  assert.equal(new Set(list.map((p) => p.q)).size, 15);
  const r = random(5);
  for (let i = 0; i < 200; i++) assert.ok(r.nz(-2, 2) !== 0);
});

test('作った問題は、もとの型だと見分けられる', () => {
  for (const t of TOPICS) for (const p of makeProblems(t.id, 12, { seed: 2 })) { const text = t.f ? `$${p.q}$` : p.q; assert.equal(guess(text, `${t.ask}${text}`), t.id, `${t.ask} ${text}`); }
});

test('先生の書き方の問題でも、型を見分ける', () => {
  for (const [text, id] of [
    ['2次方程式 $x^2-5x+6=0$ を解け。', 'niji1'], ['$2x^2+3x-1=0$ を解きなさい。', 'niji2'], ['次の式を展開せよ。 $(2x-1)^2$', 'tenkai5'], ['$x^{2}+6x+8$ を因数分解しなさい。', 'insu1'],
    ['2次関数 $y=x^2-4x+3$ のグラフの頂点の座標を求めよ。', 'chouten'], ['関数 $y=x^2-4x+5\\ (0\\leqq x\\leqq 3)$ の最大値と最小値を求めよ。', 'saidai'], ['$\\displaystyle\\int_{0}^{2}(3x^2+1)\\,dx$', 'teisekibun'],
    ['$\\sin\\theta=\\dfrac{3}{5}$（$0^\\circ<\\theta<90^\\circ$）のとき、$\\cos\\theta$ と $\\tan\\theta$ の値を求めよ。', 'sankakuhi'], ['$\\triangle\\mathrm{ABC}$ で $b=3$、$c=4$、$A=60^\\circ$ のとき、$a$ を求めよ。', 'yogen'],
    ['次の計算をせよ。 $\\sqrt{12}+\\sqrt{3}$', 'heihokon'], ['$\\log_2 12-\\log_2 3$ を計算せよ。', 'taisu'], ['次の連立方程式を解け。$\\begin{cases} 2x+y=5 \\\\ x-y=1 \\end{cases}$', 'renritsu'], ['不等式 $2x-3<5$ を解け。', 'futoushiki1'], ['$x^2-x-6\\geqq0$ を解け', 'futoushiki2'],
    ['証明せよ。', null], ['次の図で、$x$ の値を求めよ。', null],
  ]) assert.equal(guess(text), id, text);
});

test('手がかりの取り出し', () => {
  assert.deepEqual(clues('関数 $y=x^2+1$ の').p, [1, 0, 1]);
  assert.equal(clues('$y=x^2+1$').y, true);
  assert.equal(clues('あ').tex, '');
});

const tpl = (id) => fs.readFileSync(path.join(__dirname, '..', 'app', 'templates', `${id}.tex`), 'utf8');
const caret = (src, t) => src.indexOf(t) + 1;
test('テンプレートの問題で、型と、入れるときの形を読み取る', () => {
  const exam = tpl('teikikousa');
  const a = problemAt(exam, caret(exam, '(x+3)(x-5)'));
  assert.deepEqual([a.id, a.follow, a.form], ['tenkai1', true, { points: 5, space: '', kotae: null }]);
  assert.deepEqual([problemAt(exam, caret(exam, '頂点の座標を')).id, problemAt(exam, caret(exam, '頂点の座標を')).follow], ['chouten', false]); // 式が大問の文にあるので、続けては足せない
  assert.equal(problemAt(exam, caret(exam, 'グラフをかけ')).id, null);
  assert.equal(problemAt(exam, caret(exam, '2次方程式')).id, 'niji1');
  assert.equal(problemAt(exam, 5), null);
  const mini = tpl('shoutest');
  const b = problemAt(mini, caret(mini, '2x^2+5x+2'));
  assert.deepEqual([b.id, b.follow, b.form.kotae], ['insu4', true, '[12zw]']);
});
test('いまの小問のうしろに、同じ形で足す', () => {
  const exam = tpl('teikikousa');
  const list = makeProblems('tenkai1', 2, { seed: 1 });
  const out = apply(exam, planProblems(exam, caret(exam, '(x+3)(x-5)'), 'tenkai1', list, 'item', { points: 5, space: '' }).changes);
  const d = outline(out).daimon[0];
  assert.equal(d.items.length, 4);
  assert.equal(d.total, 20);
  assert.ok(out.includes(`  \\end{kaitou}\n  \\item $${list[0].q}$ \\haiten{5}\n  \\begin{kaitou}\n    ${list[0].a}\n  \\end{kaitou}\n  \\item $${list[1].q}$`), out.slice(0, 1200));
  const mini = tpl('shoutest');
  const two = makeProblems('insu1', 1, { seed: 1 });
  const m = apply(mini, planProblems(mini, caret(mini, 'x^2+5x+6'), 'insu1', two, 'item', { points: 2 }).changes);
  assert.ok(m.includes(`\\item $${two[0].q}=$ \\kotae[12zw]{${two[0].a}} \\haiten{2}`), m); // 空欄の形に合わせる
});
test('新しい大問にする', () => {
  const exam = tpl('teikikousa');
  const list = makeProblems('niji1', 3, { seed: 1 });
  const plan = planProblems(exam, caret(exam, '2次方程式'), 'niji1', list, 'daimon', { points: 4, space: '2cm' });
  const out = apply(exam, plan.changes);
  const o = outline(out);
  assert.equal(o.daimon.length, 4);
  assert.equal(o.daimon[3].total, 12);
  assert.match(daimonText('niji1', list, { points: 4, space: '2cm' }), /^\\daimon 次の方程式を解け。\n\\begin\{shoumon\}\n {2}\\item \$[^$]+=0\$ \\haiten\{4\}\n {2}\\kaitouran\{2cm\}\n {2}\\begin\{kaitou\}/);
  assert.match(daimonText('yogen', makeProblems('yogen', 1)), /^\\daimon \$\\triangle/); // 文の問題が1つなら、そのまま大問に
  assert.match(problemsPage('niji1', list), /\\newpage/);
  assert.match(daimonText('sigma', makeProblems('sigma', 2)), /\\item \$\\displaystyle\\sum_/);
  const bare = '\\documentclass{jsarticle}\n\\begin{document}\nあ\n\\end{document}\n';
  assert.equal(planProblems(bare, 50, 'niji1', list, 'item', {}).mondaitex, true);
  // mondaitex を使っていない原稿の小問にも足せる
  const plain = '\\documentclass{jsarticle}\n\\begin{document}\n\\section*{1}\n\\begin{enumerate}\n\\item $x^2-5x+6=0$\n\\end{enumerate}\n\\end{document}\n';
  const p = planProblems(plain, caret(plain, 'x^2-5x'), 'niji1', list.slice(0, 1), 'item', {});
  const text = apply(plain, p.changes);
  assert.match(text, /\\usepackage\{mondaitex\}\n\\begin\{document\}/);
  assert.equal(text.split('\n')[p.line - 1], `\\item $${list[0].q}$`);
});
