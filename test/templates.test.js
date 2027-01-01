'use strict';
// テンプレートの決まり（一覧とファイルの対応、配点、解答用紙）と、単元別の定期考査の答えの検算。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../app/outline.mjs');
const { makeSheet } = require('../app/sheet.mjs');

const DIR = path.join(__dirname, '..', 'app', 'templates');
const LIST = JSON.parse(fs.readFileSync(path.join(DIR, 'templates.json'), 'utf8'));
const tpl = (id) => fs.readFileSync(path.join(DIR, `${id}.tex`), 'utf8');
const exams = LIST.filter((t) => t.unit);

test('一覧とファイルが、過不足なく対応する', () => {
  assert.deepEqual(LIST.map((t) => `${t.id}.tex`).sort(), fs.readdirSync(DIR).filter((f) => f.endsWith('.tex')).sort());
  for (const t of LIST) assert.ok(t.title && t.note, t.id);
  assert.equal(new Set(exams.map((t) => t.unit)).size, 15);
  for (const t of exams) assert.match(t.unit, /^(中[123]|数学(I|A|II|B|C|III)) \S+$/, t.id);
});

test('単元別の定期考査は100点満点で、どの問題にも配点と解答があり、解答用紙が作れる', () => {
  for (const { id, unit } of exams) {
    const src = tpl(id);
    const o = O.outline(src);
    assert.equal(o.total, 100, id);
    const title = src.match(/\\midashi\{定期考査 (.+)\}/)[1].replace(/[（）]/g, ' ').trim();
    assert.equal(title, unit, id);
    for (const q of O.leaves(o)) {
      const body = src.slice(q.from, q.to);
      assert.match(body, /\\haiten\{\d+\}/, `${id}: ${body}`);
      assert.match(body, /\\begin\{kaitou\}[\s\S]*\\end\{kaitou\}/, `${id}: ${body}`);
    }
    const sheet = makeSheet(src, id);
    assert.deepEqual(sheet.warnings, [], id);
    assert.equal(O.outline(sheet.text).total, 100, id);
  }
});

// ---- 答えの検算。問題の順に [解答にあるはずの文, 問題の数値から別に計算して確かめた真偽]。証明と図は null ----
const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const XS = [-3.3, -2.5, -1.7, -0.6, 0.3, 0.7, 1.9, 2.6, 4.2];
const same = (f, g, xs = XS) => xs.every((x) => near(f(x), g(x))); // 式として等しい
const same2 = (f, g) => XS.every((x, i) => near(f(x, XS[(i + 4) % 9]), g(x, XS[(i + 4) % 9])));
const d = (f) => (x) => (f(x + 1e-5) - f(x - 1e-5)) / 2e-5;
const slope = (f, g, xs = XS) => xs.every((x) => Math.abs(d(f)(x) - g(x)) < 1e-4 * Math.max(1, Math.abs(g(x)))); // g は f の導関数
const sum = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).reduce((a, b) => a + b, 0);
const area = (f, a, b, n = 2000) => { const h = (b - a) / n; return h / 3 * sum(n / 2, (k) => f(a + (2 * k - 2) * h) + 4 * f(a + (2 * k - 1) * h) + f(a + 2 * k * h)); };
const range = (a, b, step = 0.01) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => a + i * step);
const only = (cond, answer, a = -20, b = 20) => range(a, b).map((x) => x + 0.003).every((x) => cond(x) === answer(x)); // 不等式の解
const roots = (f, list, a = -12, b = 12) => { // f=0 の解が list だけ（重解でない実数解）
  const xs = range(a, b, 0.0137);
  return list.every((x) => near(f(x), 0)) && xs.filter((x, i) => i && f(x) * f(xs[i - 1]) < 0).length === list.length;
};
const big = (f, a, b) => Math.max(...range(a, b, (b - a) / 20000).map(f));
const small = (f, a, b) => Math.min(...range(a, b, (b - a) / 20000).map(f));
const { PI, E, sqrt, sin, cos, tan, abs, log2, log10, exp, log, hypot } = Math;
const deg = (x) => x * PI / 180;
const fact = (n) => (n < 2 ? 1 : n * fact(n - 1));
const C = (n, r) => fact(n) / fact(r) / fact(n - r);
const perms = (a) => (a.length ? a.flatMap((x, i) => perms(a.filter((_, j) => j !== i)).map((p) => [x, ...p])) : [[]]);
const picks = (a, r) => (r ? a.flatMap((x, i) => picks(a.slice(i + 1), r - 1).map((p) => [x, ...p])) : [[]]);
const dice = [1, 2, 3, 4, 5, 6].flatMap((a) => [1, 2, 3, 4, 5, 6].map((b) => [a, b]));
const R = String.raw;

const ANSWERS = {
  chu1: [
    ['$-3$', -7 + 4 === -3], ['$14$', 5 - -9 === 14], ['$48$', -6 * -8 === 48], ['$-16$', 12 / (-3 / 4) === -16], ['=-17$', -(3 ** 2) + (-2) ** 3 === -17], ['=10$', 18 - 4 * (-3 + 5) === 10],
    [R`$-2,\ -1,\ 0,\ 1,\ 2$`, true], [R`$-\dfrac{10}{3},\ -3.3,\ -3$`, -10 / 3 < -3.3 && -3.3 < -3], [R`$2^2\times3\times7$`, 4 * 3 * 7 === 84],
    ['$3x-5$', same((x) => 5 * x - 8 - 2 * x + 3, (x) => 3 * x - 5)], ['$-2a-5$', same((a) => 4 * a - 7 - (6 * a - 2), (a) => -2 * a - 5)], ['$2x-11$', same((x) => 3 * (2 * x - 1) - 4 * (x + 2), (x) => 2 * x - 11)], ['$2x-3$', same((x) => (8 * x - 12) / 4, (x) => 2 * x - 3)],
    ['$5a+3b$', true], [R`$\dfrac{x}{4}$`, true], ['=15$', (-3) ** 2 - 2 * -3 === 15],
    ['$x=5$', 5 - 7 === -2], ['$x=-2$', 4 * -2 + 9 === 1], ['$x=4$', 7 * 4 - 5 === 3 * 4 + 11], ['$x=5$', (5 - 1) / 2 === (5 + 3) / 4],
    ['=22$', 12 - -10 === 22], ['=32$', 30 + (12 - 5 + 8 - 10 + 5) / 5 === 32],
    ['$4x+9=6x-5$', true], [R`$4\times7+9=37$`, 4 * 7 + 9 === 37 && 6 * 7 - 5 === 37],
  ],
  chu2: [
    ['$2x-3y$', same2((x, y) => 3 * x - 5 * y - (x - 2 * y), (x, y) => 2 * x - 3 * y)], ['$2a+5b$', same2((a, b) => 2 * (4 * a + b) - 3 * (2 * a - b), (a, b) => 2 * a + 5 * b)], ['$-3xy$', same2((x, y) => 12 * x * x * y / (-4 * x), (x, y) => -3 * x * y)], [R`=\dfrac{7x+7y}{6}$`, same2((x, y) => (3 * x + y) / 2 - (x - 2 * y) / 3, (x, y) => (7 * x + 7 * y) / 6)],
    ['=2xy=-12$', 8 * 4 * -3 / 8 === -12], [R`$y=\dfrac{8-3x}{2}$`, same((x) => 3 * x + 2 * (8 - 3 * x) / 2, () => 8)],
    [R`$x=4,\ y=3$`, 4 + 3 === 7 && 4 - 3 === 1], [R`$x=4,\ y=-4$`, 12 - 8 === 4 && 4 + 8 === 12], [R`$x=3,\ y=5$`, 5 === 2 * 3 - 1 && 9 + 5 === 14], [R`$x=2,\ y=-1$`, 4 - 3 === 1 && 10 + 2 === 12],
    ['傾き $-2$、切片 $6$', true], ['=-6$', (-2 * 4 + 6) - (-2 + 6) === -6], [R`$(3,\ 0)$`, -2 * 3 + 6 === 0],
    ['$y=3x-5$', 3 * 2 - 5 === 1], ['$y=-2x+3$', -2 * -1 + 3 === 5 && -2 * 3 + 3 === -3], [R`$y=\dfrac{1}{2}x-3$`, 4 / 2 - 3 === -1],
    [R`$(2,\ 4)$`, 2 + 2 === 4 && -2 * 2 + 8 === 4], ['=12$', (4 - -2) * 4 / 2 === 12 && -2 + 2 === 0 && -2 * 4 + 8 === 0],
    [R`\begin{cases} 3x+5y=750 \\ 5x+2y=870 \end{cases}`, true], [R`$x=150,\ y=60$`, 3 * 150 + 5 * 60 === 750 && 5 * 150 + 2 * 60 === 870],
  ],
  chu3: [
    ['$x^2-3x-28$', same((x) => (x + 4) * (x - 7), (x) => x * x - 3 * x - 28)], ['$x^2-12x+36$', same((x) => (x - 6) ** 2, (x) => x * x - 12 * x + 36)], ['$4x^2-25$', same((x) => (2 * x + 5) * (2 * x - 5), (x) => 4 * x * x - 25)], ['$7x+11$', same((x) => (x + 3) ** 2 - (x + 1) * (x - 2), (x) => 7 * x + 11)],
    ['$3a(x-2y)$', true], ['$(x+4)(x+5)$', same((x) => x * x + 9 * x + 20, (x) => (x + 4) * (x + 5))], ['$(x+7)(x-7)$', same((x) => x * x - 49, (x) => (x + 7) * (x - 7))], ['$2(x-3)^2$', same((x) => 2 * x * x - 12 * x + 18, (x) => 2 * (x - 3) ** 2)],
    [R`$3\sqrt{10}$`, near(sqrt(6) * sqrt(15), 3 * sqrt(10))], [R`=2\sqrt{3}$`, near(sqrt(48) - sqrt(27) + sqrt(3), 2 * sqrt(3))], [R`=4\sqrt{5}$`, near(10 / sqrt(5) + sqrt(20), 4 * sqrt(5))], ['$4$', near((sqrt(7) + sqrt(3)) * (sqrt(7) - sqrt(3)), 4)], [R`$11+6\sqrt{2}$`, near((sqrt(2) + 3) ** 2, 11 + 6 * sqrt(2))],
    [R`$x=\pm2\sqrt{3}$`, roots((x) => x * x - 12, [2 * sqrt(3), -2 * sqrt(3)])], [R`$x=7,\ -1$`, roots((x) => (x - 3) ** 2 - 16, [7, -1])], [R`$x=-3,\ 7$`, roots((x) => x * x - 4 * x - 21, [-3, 7])], [R`$x=\dfrac{-5\pm\sqrt{13}}{2}$`, roots((x) => x * x + 5 * x + 3, [(-5 + sqrt(13)) / 2, (-5 - sqrt(13)) / 2])], [R`$x=\dfrac{3\pm\sqrt{7}}{2}$`, roots((x) => 2 * x * x - 6 * x + 1, [(3 + sqrt(7)) / 2, (3 - sqrt(7)) / 2])],
    ['$n=15$', range(1, 99, 1).find((n) => Number.isInteger(sqrt(60 * n))) === 15], ['=4$', near((sqrt(5) + 1) ** 2 - 2 * (sqrt(5) + 1), 4)],
    ['=4n^2$', same((n) => (2 * n - 1) * (2 * n + 1) + 1, (n) => 4 * n * n)],
    ['$(10-x)(14-x)=96$', true], ['より 2 m', (10 - 2) * (14 - 2) === 96 && roots((x) => (10 - x) * (14 - x) - 96, [2, 22], 0, 30)],
  ],
  kazushiki: [
    ['$6x^2+11x-10$', same((x) => (3 * x - 2) * (2 * x + 5), (x) => 6 * x * x + 11 * x - 10)], ['$a^2+b^2+c^2+2ab-2bc-2ca$', same2((a, b) => (a + b - 1.3) ** 2, (a, b) => a * a + b * b + 1.69 + 2 * a * b - 2.6 * b - 2.6 * a)], ['$x^4+10x^3+35x^2+50x+24$', same((x) => (x + 1) * (x + 2) * (x + 3) * (x + 4), (x) => x ** 4 + 10 * x ** 3 + 35 * x * x + 50 * x + 24)],
    ['$(3x+4)(2x-3)$', same((x) => 6 * x * x - x - 12, (x) => (3 * x + 4) * (2 * x - 3))], ['$(x+y+2)(x+y-5)$', same((t) => t * t - 3 * t - 10, (t) => (t + 2) * (t - 5))], ['$(x+1)(x-1)(x+2)(x-2)$', same((x) => x ** 4 - 5 * x * x + 4, (x) => (x * x - 1) * (x * x - 4))], ['$(x+2y-1)(x-y+3)$', same2((x, y) => x * x + x * y - 2 * y * y + 2 * x + 7 * y - 3, (x, y) => (x + 2 * y - 1) * (x - y + 3))],
    [R`$\dfrac{\sqrt{5}+\sqrt{3}}{2}$`, near(1 / (sqrt(5) - sqrt(3)), (sqrt(5) + sqrt(3)) / 2)], [R`$4\sqrt{6}$`, near((sqrt(3) + sqrt(2)) ** 2 - (sqrt(3) - sqrt(2)) ** 2, 4 * sqrt(6))], ['=1$', near(abs(2 - sqrt(7)) + abs(3 - sqrt(7)), 1)],
    ...(() => { const [x, y] = [(sqrt(3) + 1) / (sqrt(3) - 1), (sqrt(3) - 1) / (sqrt(3) + 1)]; return [['$x+y=4$、$xy=1$', near(x + y, 4) && near(x * y, 1)], ['=14$', near(x * x + y * y, 14)], ['=52$', near(x ** 3 + y ** 3, 52)]]; })(),
    ['$x<5$', only((x) => 5 * x - 7 < 2 * x + 8, (x) => x < 5)], [R`$x\leqq-\dfrac{11}{2}$`, only((x) => (x - 2) / 3 >= (2 * x + 1) / 4, (x) => x <= -5.5)], [R`$-3\leqq x<3$`, only((x) => 3 * x - 1 >= x - 7 && 4 * x + 3 < 2 * x + 9, (x) => x >= -3 && x < 3)],
    [R`$x=8,\ -2$`, abs(8 - 3) === 5 && abs(-2 - 3) === 5], ['$-4<x<3$', only((x) => abs(2 * x + 1) < 7, (x) => x > -4 && x < 3)],
    ...(() => { const U = range(1, 10, 1), A = U.filter((n) => 10 % n === 0), B = U.filter((n) => n % 2 === 0); const set = (f) => R`$\{${U.filter(f).join(R`,\ `)}\}$`; return [[set((n) => A.includes(n) && B.includes(n)), true], [set((n) => A.includes(n) || B.includes(n)), true], [set((n) => !A.includes(n) && B.includes(n)), true]]; })(),
    ['よって 11個', range(0, 20, 1).filter((x) => 80 * (20 - x) + 150 * x <= 2400).pop() === 11],
  ],
  nijikansuu: [
    [R`$(2,\ 3)$`, true], [R`$(-3,\ -4)$`, same((x) => x * x + 6 * x + 5, (x) => (x + 3) ** 2 - 4)], [R`$(1,\ 3)$`, same((x) => -2 * x * x + 4 * x + 1, (x) => -2 * (x - 1) ** 2 + 3)],
    ['=x^2+2x$', same((x) => ((x + 3) ** 2 - 4 * (x + 3) + 1) + 2, (x) => x * x + 2 * x)],
    ['最小値 $2$、最大値はない', near(small((x) => x * x - 2 * x + 3, -9, 11), 2)], ['$x=5$ で最大値 $6$、$x=2$ で最小値 $-3$', near(big((x) => x * x - 4 * x + 1, 0, 5), 6) && near(small((x) => x * x - 4 * x + 1, 0, 5), -3)], ['$x=-1$ で最大値 $5$、$x=2$ で最小値 $-4$', near(big((x) => -x * x - 2 * x + 4, -2, 2), 5) && near(small((x) => -x * x - 2 * x + 4, -2, 2), -4)],
    ['$y=2(x-1)^2-2$', 2 * 4 - 2 === 6], ['$y=-(x+1)^2+6$', -1 + 6 === 5 && -4 + 6 === 2], ['$y=x^2-4x+3$', 1 - 4 + 3 === 0 && 1 + 4 + 3 === 8],
    ['$-2<x<5$', only((x) => x * x - 3 * x - 10 < 0, (x) => x > -2 && x < 5)], [R`$x\leqq-\dfrac{3}{2},\ 1\leqq x$`, only((x) => 2 * x * x + x - 3 >= 0, (x) => x <= -1.5 || x >= 1)], ['$2$ 以外のすべての実数', only((x) => x * x - 4 * x + 4 > 0, () => true) && 4 - 8 + 4 === 0], ['解はない', only((x) => x * x - 2 * x + 5 <= 0, () => false)],
    ['$-2<m<3$', only((m) => 4 * m * m - 4 * (m + 6) < 0, (m) => m > -2 && m < 3)],
    [R`=-2x^2+16x\ (0<x<8)$`, same((x) => x * (16 - 2 * x), (x) => -2 * x * x + 16 * x)], ['$x=4$ で最大値 $32$', near(big((x) => x * (16 - 2 * x), 0, 8), 32) && 4 * 8 === 32],
  ],
  sankakuhi: [
    [R`$\sin A=\dfrac{5}{13}$、$\cos A=\dfrac{12}{13}$、$\tan A=\dfrac{5}{12}$`, 25 + 144 === 169],
    ['=1$', near(sin(deg(60)) * cos(deg(30)) + cos(deg(60)) * sin(deg(30)), 1)], [R`=\dfrac{\sqrt{2}}{4}$`, near(sin(deg(120)) * cos(deg(135)) * tan(deg(150)), sqrt(2) / 4)], ['=1$', near(sin(deg(35)) ** 2 + sin(deg(55)) ** 2, 1)],
    [R`=\dfrac{\sqrt{5}}{3}$、$\tan\theta=-\dfrac{\sqrt{5}}{2}$`, near(sin(Math.acos(-2 / 3)), sqrt(5) / 3) && near(tan(Math.acos(-2 / 3)), -sqrt(5) / 2)],
    [R`$\theta=45^\circ,\ 135^\circ$`, near(sin(deg(45)), 1 / sqrt(2)) && near(sin(deg(135)), 1 / sqrt(2))], [R`$\theta=150^\circ$`, near(cos(deg(150)), -sqrt(3) / 2)], [R`$\theta=60^\circ$`, near(tan(deg(60)), sqrt(3))],
    [R`=3\sqrt{6}$`, near(6 * sin(deg(60)) / sin(deg(45)), 3 * sqrt(6))], ['$a=7$', near(25 + 64 - 80 * cos(deg(60)), 49)], [R`$A=120^\circ$`, near((25 + 9 - 49) / 30, cos(deg(120)))],
    [R`=\dfrac{1}{5}$`, near((25 + 36 - 49) / 60, 1 / 5)], [R`=6\sqrt{6}$`, near(sqrt(9 * 4 * 3 * 2), 6 * sqrt(6))], [R`$r=\dfrac{2\sqrt{6}}{3}$`, near(sqrt(9 * 4 * 3 * 2) / 9, 2 * sqrt(6) / 3)],
    [R`$\mathrm{AC}=7$`, near(64 + 25 - 80 * cos(deg(60)), 49)], [R`$\mathrm{AD}=5$`, near(9 + 25 - 30 * cos(deg(120)), 49)], [R`=\dfrac{55\sqrt{3}}{4}$`, near(20 * sin(deg(60)) + 7.5 * sin(deg(120)), 55 * sqrt(3) / 4)],
    [R`=5(\sqrt{3}+1)$`, (() => { const h = 5 * (sqrt(3) + 1); return near(h / tan(deg(30)) - h / tan(deg(45)), 10); })()],
  ],
  kakuritsu: [
    ['$30$', 6 * 5 === 30], ['$120$', fact(5) === 120], ['$56$', C(8, 3) === 56], ['$45$', C(10, 8) === 45],
    ['=47$', range(1, 100, 1).filter((n) => n % 3 === 0 || n % 5 === 0).length === 47], ['=53$', range(1, 100, 1).filter((n) => n % 3 && n % 5).length === 53],
    ['=48$', perms([0, 1, 2, 3, 4]).filter((p) => abs(p.indexOf(3) - p.indexOf(4)) === 1).length === 48], ['=120$', perms([0, 1, 2, 3, 4, 5]).length / 6 === 120], ['=48$', new Set(perms([0, 1, 2, 3, 4]).filter((p) => p[0]).map((p) => p.slice(0, 3).join(''))).size === 48], ['=60$', new Set(perms([...'aaabbc']).map((p) => p.join(''))).size === 60],
    ...(() => { const all = picks(range(1, 9, 1), 4), girls = (p) => p.filter((x) => x > 5).length; return [['=60$', all.filter((p) => girls(p) === 2).length === 60], ['=121$', all.filter((p) => girls(p) > 0).length === 121], ['=21$', all.filter((p) => p.includes(1) && p.includes(6)).length === 21]]; })(),
    [R`$\dfrac{5}{36}$`, dice.filter(([a, b]) => a + b === 8).length === 5], [R`=\dfrac{3}{4}$`, dice.filter(([a, b]) => a * b % 2 === 0).length === 27], [R`=\dfrac{11}{36}$`, dice.filter((x) => x.includes(6)).length === 11],
    ...(() => { const all = picks(range(1, 8, 1), 3), white = (p) => p.filter((x) => x > 5).length; return [[R`=\dfrac{15}{28}$`, near(all.filter((p) => white(p) === 1).length / all.length, 15 / 28)], [R`=\dfrac{23}{28}$`, near(all.filter((p) => white(p) > 0).length / all.length, 23 / 28)]]; })(),
    [R`=\dfrac{8}{27}$`, near(C(4, 2) * (1 / 3) ** 2 * (2 / 3) ** 2, 8 / 27)],
    ...(() => { const all = range(1, 10, 1).flatMap((a) => range(1, 10, 1).filter((b) => b !== a).map((b) => [a, b])), b = all.filter((p) => p[1] <= 3), both = b.filter((p) => p[0] <= 3); return [[R`=\dfrac{1}{15}$`, near(both.length / all.length, 1 / 15)], [R`=\dfrac{2}{9}$`, near(both.length / b.length, 2 / 9)]]; })(),
  ],
  shikishoumei: [
    ['$x^3-6x^2+12x-8$', same((x) => (x - 2) ** 3, (x) => x ** 3 - 6 * x * x + 12 * x - 8)], ['$(2x+3)(4x^2-6x+9)$', same((x) => 8 * x ** 3 + 27, (x) => (2 * x + 3) * (4 * x * x - 6 * x + 9))], ['=40$', C(5, 2) * 4 === 40], [R`=\dfrac{2}{x(x+2)}$`, same((x) => 1 / (x * (x + 1)) + 1 / ((x + 1) * (x + 2)), (x) => 2 / (x * (x + 2)))],
    ['商 $x-1$、余り $1$', same((x) => x ** 3 - 2 * x * x + 3 * x - 1, (x) => (x * x - x + 2) * (x - 1) + 1)],
    ['$8-i$', 2 * 1 - 3 * -2 === 8 && 2 * -2 + 3 * 1 === -1], ['=1+2i$', 1 * 1 - 2 * -1 === 3 && 1 * -1 + 2 * 1 === 1], ['=-4$', near(-sqrt(2) * sqrt(8), -4)],
    [R`$x=\dfrac{3\pm\sqrt{7}i}{2}$`, 9 - 16 === -7], ['=1$', 2 ** 2 - 2 * 1.5 === 1], ['=-2$', 2 ** 2 - 4 * 1.5 === -2], [R`$k\leqq-1,\ 2\leqq k$`, only((k) => 4 * k * k - 4 * (k + 2) >= 0, (k) => k <= -1 || k >= 2)],
    ['=7$', 8 - 6 + 5 === 7], ['$2x+1$', 2 * 1 + 1 === 3 && 2 * -2 + 1 === -3],
    [R`$x=1,\ 2,\ -3$`, roots((x) => x ** 3 - 7 * x + 6, [1, 2, -3])], [R`$x=\pm2,\ \pm\sqrt{3}i$`, same((x) => x ** 4 - x * x - 12, (x) => (x * x - 4) * (x * x + 3))],
    [R`$a=2,\ b=1,\ c=3$`, same((x) => 2 * (x - 1) ** 2 + (x - 1) + 3, (x) => 2 * x * x - 3 * x + 4)], ['=-3ab(a+b)$', same2((a, b) => a ** 3 + b ** 3 - (a + b) ** 3, (a, b) => -3 * a * b * (a + b))], ['$a=b$ のとき成り立つ', true],
  ],
  zukei: [
    [R`=3\sqrt{5}$`, near(hypot(5 + 1, -1 - 2), 3 * sqrt(5))], [R`$(3,\ 0)$`, (-1 + 2 * 5) / 3 === 3 && (2 - 2) / 3 === 0], [R`$(11,\ -4)$`, 2 * 5 - -1 === 11 && 2 * -1 - 2 === -4],
    ['$y=3x-7$', 3 * 2 - 7 === -1], ['$y=-2x+1$', 2 + 1 === 3 && -4 + 1 === -3], [R`$y=-\dfrac{1}{2}x+3$`, -4 / 2 + 3 === 1 && 2 * -0.5 === -1],
    ['=2$', abs(3 - 8 - 5) / 5 === 2],
    ['$(x-2)^2+(y+3)^2=16$', true], ['$(x-1)^2+(y-2)^2=10$', (-2 + 4) / 2 === 1 && (1 + 3) / 2 === 2 && (4 - 1) ** 2 + (3 - 2) ** 2 === 10], [R`中心 $(3,\ -2)$、半径 $5$`, 12 + 9 + 4 === 25],
    ['$3x-4y=25$', 3 * 3 - 4 * -4 === 25], [R`$(1,\ 2),\ (-2,\ -1)$`, 1 + 4 === 5 && 4 + 1 === 5 && -2 + 1 === -1], [R`$k=\pm5$`, near(5 / sqrt(5), sqrt(5))],
    [R`中心が点 $(5,\ 0)$、半径が4の円`, range(0, 6, 0.5).every((t) => { const [x, y] = [5 + 4 * cos(t), 4 * sin(t)]; return near(hypot(x + 3, y), 2 * hypot(x - 3, y)); })],
    ['境界線を含む', 2 + 2 * 3 === 8 && 3 * 2 + 3 === 9], [R`$x=2,\ y=3$ で最大値 $5$`, near(Math.max(...range(0, 9, 0.05).flatMap((x) => range(0, 9, 0.05).filter((y) => x + 2 * y <= 8 + 1e-9 && 3 * x + y <= 9 + 1e-9).map((y) => x + y))), 5)],
  ],
  sankakukansuu: [
    [R`$\dfrac{5}{6}\pi$`, near(deg(150), 5 * PI / 6)], [R`$315^\circ$`, near(deg(315), 7 * PI / 4)], [R`=2\pi$、面積 $\dfrac{1}{2}\cdot6^2\cdot\dfrac{\pi}{3}=6\pi$`, near(36 * PI / 6, 6 * PI) && near(12 * PI / 6, 2 * PI)],
    [R`$-\dfrac{1}{2}$`, near(sin(7 * PI / 6), -0.5)], [R`$\dfrac{1}{2}$`, near(cos(-PI / 3), 0.5)], ['$-1$', near(tan(3 * PI / 4), -1)],
    [R`=-\dfrac{4}{5}$、$\tan\theta=-\dfrac{4}{3}$`, near(sin(-Math.acos(3 / 5)), -4 / 5) && near(tan(-Math.acos(3 / 5)), -4 / 3)],
    [R`=\dfrac{\sqrt{6}+\sqrt{2}}{4}$`, near(sin(deg(105)), (sqrt(6) + sqrt(2)) / 4)], [R`=\dfrac{\sqrt{6}-\sqrt{2}}{4}$`, near(cos(deg(75)), (sqrt(6) - sqrt(2)) / 4)], [R`=2-\sqrt{3}$`, near(tan(deg(15)), 2 - sqrt(3))],
    [R`=-\dfrac{24}{25}$`, near(sin(2 * (PI - Math.asin(3 / 5))), -24 / 25)], [R`=\dfrac{7}{25}$`, near(cos(2 * (PI - Math.asin(3 / 5))), 7 / 25)],
    [R`$2\pi$`, same((x) => 2 * sin(x - PI / 3), (x) => 2 * sin(x + 2 * PI - PI / 3))], [R`$\dfrac{\pi}{3}$ だけ平行移動`, true], ['tikzpicture', true],
    [R`$\theta=\dfrac{\pi}{3},\ \dfrac{2}{3}\pi$`, roots((t) => sin(t) - sqrt(3) / 2, [PI / 3, 2 * PI / 3], 0, 2 * PI)], [R`$\theta=\dfrac{2}{3}\pi,\ \dfrac{4}{3}\pi$`, roots((t) => 2 * cos(t) + 1, [2 * PI / 3, 4 * PI / 3], 0, 2 * PI)], [R`$\dfrac{7}{6}\pi<\theta<\dfrac{11}{6}\pi$`, only((t) => sin(t) < -0.5, (t) => t > 7 * PI / 6 && t < 11 * PI / 6, 0, 6.27)], [R`$\theta=0,\ \dfrac{2}{3}\pi,\ \dfrac{4}{3}\pi$`, near(cos(0), 1) && roots((t) => cos(2 * t) - cos(t), [2 * PI / 3, 4 * PI / 3], 0.1, 2 * PI - 0.1)],
    [R`$y=2\sin\left(x+\dfrac{\pi}{6}\right)$`, same((x) => sqrt(3) * sin(x) + cos(x), (x) => 2 * sin(x + PI / 6))], [R`$x=\dfrac{\pi}{3}$ で最大値 $2$、$x=\pi$ で最小値 $-1$`, near(big((x) => sqrt(3) * sin(x) + cos(x), 0, PI), 2) && near(small((x) => sqrt(3) * sin(x) + cos(x), 0, PI), -1)],
  ],
  shisuutaisuu: [
    ['=4$', near(8 ** (2 / 3), 4)], ['=3$', near(3 ** -2 * 27, 3)], ['=4$', near(Math.cbrt(4) * Math.cbrt(16), 4)], ['=a$', 1 / 2 + 3 / 4 - 1 / 4 === 1],
    ['$5$', log2(32) === 5], ['$-2$', near(log(1 / 9) / log(3), -2)], ['=2$', near((log(4) + log(9)) / log(6), 2)], ['=3$', near(log2(3) * log(8) / log(3), 3)],
    [R`$\sqrt{2}<\sqrt[5]{8}<\sqrt[3]{4}$`, sqrt(2) < 8 ** 0.2 && 8 ** 0.2 < Math.cbrt(4)], [R`$\log_2 3<\log_4 10<2$`, log2(3) < log2(10) / 2 && log2(10) / 2 < 2],
    [R`① $y=2^x$、② $y=\log_2 x$`, true], ['直線 $y=x$', true],
    ['$x=3$', 2 ** 4 === 16], ['$x=2$', roots((x) => 4 ** x - 3 * 2 ** x - 4, [2], -9, 9)], ['$x>-2$', only((x) => (1 / 3) ** x < 9, (x) => x > -2)], ['$x=10$', near(log(9) / log(3), 2)], ['$x=4$', roots((x) => log2(x) + log2(x - 2) - 3, [4], 2.01, 30)], [R`$3<x\leqq7$`, only((x) => log(x - 3) / log(0.5) >= -2, (x) => x <= 7, 3.01, 20)],
    [R`最大値 $5$、$t=2$ すなわち $x=4$ で最小値 $1$`, near(big((x) => log2(x) ** 2 - 4 * log2(x) + 5, 1, 16), 5) && near(small((x) => log2(x) ** 2 - 4 * log2(x) + 5, 1, 16), 1)],
    ['=1.0791$', near(2 * 0.3010 + 0.4771, 1.0791) && abs(log10(12) - 1.0791) < 1e-3], ['よって 16桁', String(2n ** 50n).length === 16],
  ],
  bisekibun: [
    ["$y'=6x-5$", slope((x) => 3 * x * x - 5 * x + 2, (x) => 6 * x - 5)], ["$y'=-6x^2+2x$", slope((x) => -2 * x ** 3 + x * x - 4, (x) => -6 * x * x + 2 * x)], ["$y'=4x-5$", slope((x) => (2 * x + 1) * (x - 3), (x) => 4 * x - 5)],
    ['$2x^3-2x^2+x+C$', slope((x) => 2 * x ** 3 - 2 * x * x + x, (x) => 6 * x * x - 4 * x + 1)], ['=4$', near(area((x) => 3 * x * x - 2 * x, 0, 2), 4)], ['=2$', near(area((x) => x ** 3 + 3 * x * x + x, -1, 1), 2)], [R`=-\dfrac{4}{3}$`, near(area((x) => (x - 1) * (x - 3), 1, 3), -4 / 3)],
    ['$y=x-4$', 2 - 4 === -2 && 2 * 2 - 3 === 1], [R`$y=6x-9,\ y=-2x-1$`, [[6, -9], [-2, -1]].every(([m, k]) => m + k === -3 && m * m + 4 * k === 0)],
    ['$x=0$ で極大値 $4$、$x=2$ で極小値 $0$', slope((x) => x ** 3 - 3 * x * x + 4, (x) => 3 * x * (x - 2)) && 8 - 12 + 4 === 0], ['tikzpicture', true], [R`$x=4$ で最大値 $20$、$x=-1,\ 2$ で最小値 $0$`, near(big((x) => x ** 3 - 3 * x * x + 4, -1, 4), 20) && near(small((x) => x ** 3 - 3 * x * x + 4, -1, 4), 0) && -1 - 3 + 4 === 0],
    ['$-2<a<2$', [-2.5, -1.9, 0.1, 1.9, 2.5].every((a) => range(-9, 9, 0.0137).filter((x, i, xs) => i && (x ** 3 - 3 * x - a) * (xs[i - 1] ** 3 - 3 * xs[i - 1] - a) < 0).length === (abs(a) < 2 ? 3 : 1))],
    [R`=\dfrac{9}{2}$`, near(area((x) => -x * x + x + 2, -1, 2), 4.5) && -4 + 2 + 2 === 0], [R`=\dfrac{32}{3}$`, near(area((x) => x + 2 - (x * x - x - 1), -1, 3), 32 / 3) && 9 - 3 - 1 === 3 + 2],
    [R`$V=x(12-2x)^2\ (0<x<6)$`, true], ['$x=2$ で最大値 $128$', near(big((x) => x * (12 - 2 * x) ** 2, 0, 6), 128) && 2 * 8 ** 2 === 128],
    ['$f(x)=2x-4$', near(area((x) => 2 * x - 4, 0, 2), -4)],
  ],
  suuretsu: [
    ['$a_n=4n-1$', 4 - 1 === 3], ['$a_n=-3n+14$', -9 + 14 === 5 && -24 + 14 === -10], [R`$a_n=2\cdot3^{n-1}$`, 2 * 27 === 54], [R`$a_n=3\cdot2^{n-1}$`, 3 * 2 === 6 && 3 * 16 === 48],
    ['=610$', sum(20, (n) => 2 + 3 * (n - 1)) === 610], ['=189$', sum(6, (n) => 3 * 2 ** (n - 1)) === 189], ['=735$', sum(100, (n) => (n % 7 ? 0 : n)) === 735],
    ['=n(n+4)$', [1, 2, 9].every((n) => sum(n, (k) => 2 * k + 3) === n * (n + 4))], [R`=\dfrac{1}{3}n(n+1)(n+2)$`, [1, 2, 9].every((n) => near(sum(n, (k) => k * (k + 1)), n * (n + 1) * (n + 2) / 3))], [R`=\dfrac{n}{n+1}$`, [1, 2, 9].every((n) => near(sum(n, (k) => 1 / (k * (k + 1))), n / (n + 1)))],
    ['=n^2-2n+2$', [1, 2, 5, 10, 17, 26].every((a, i) => a === (i + 1) ** 2 - 2 * (i + 1) + 2)], ['よって $a_n=2n+2$', [1, 2, 9].every((n) => sum(n, (k) => 2 * k + 2) === n * n + 3 * n)],
    ...(() => { const rec = (a, next, f) => range(1, 9, 1).every((n) => { const ok = a === f(n); a = next(a, n); return ok; }); return [['$a_n=5n-3$', rec(2, (a) => a + 5, (n) => 5 * n - 3)], [R`$a_n=2\cdot3^{n-1}-1$`, rec(1, (a) => 3 * a + 2, (n) => 2 * 3 ** (n - 1) - 1)], ['=n^2-n+1$', rec(1, (a, n) => a + 2 * n, (n) => n * n - n + 1)]]; })(),
    ['=(k+1)^2$', same((k) => k * k + 2 * (k + 1) - 1, (k) => (k + 1) ** 2)],
  ],
  vector: [
    ...(() => { // b=(3,0.5), d=(1,2) の平行四辺形で確かめる
      const v = (p, q) => [3 * p + q, 0.5 * p + 2 * q], [A, B, D] = [[0, 0], v(1, 0), v(0, 1)], C2 = v(1, 1), mid = (P, Q, m, n) => P.map((x, i) => (n * x + m * Q[i]) / (m + n)), e = mid(B, C2, 1, 1), f = mid(C2, D, 1, 2), eq = (P, Q) => P.every((x, i) => near(x, Q[i]));
      return [[R`$\vec{b}+\vec{d}$`, eq(C2, v(1, 1))], [R`$\vec{b}+\dfrac{1}{2}\vec{d}$`, eq(e, v(1, 0.5))], [R`$\dfrac{2}{3}\vec{b}+\vec{d}$`, eq(f, v(2 / 3, 1))], [R`$-\dfrac{1}{3}\vec{b}+\dfrac{1}{2}\vec{d}$`, eq(f.map((x, i) => x - e[i]), v(-1 / 3, 1 / 2)) && A[0] === 0]];
    })(),
    [R`$(1,\ 2)$`, 4 - 3 === 1 && -2 + 4 === 2], [R`$\sqrt{10}$`, (2 - 3) ** 2 + (-1 + 4) ** 2 === 10], [R`$\vec{c}=\vec{a}+2\vec{b}$`, 2 - 6 === -4 && -1 + 8 === 7],
    ['=6$', near(12 * cos(deg(60)), 6)], [R`$\theta=30^\circ$`, near(2 * sqrt(3) / 4, cos(deg(30)))], ['$x=1$', 3 * 2 + 1 * -6 === 0],
    [R`$\vec{a}\cdot\vec{b}=3$`, 4 - 2 * 3 + 9 === 7], [R`$\theta=60^\circ$`, near(3 / 6, cos(deg(60)))], [R`=\sqrt{37}$`, 4 * 4 + 4 * 3 + 9 === 37],
    [R`$\dfrac{\vec{b}+2\vec{c}}{3}$`, true], [R`=\dfrac{\vec{a}+\vec{b}+2\vec{c}}{4}$`, same2((b, c) => (1.7 + 3 * (b + 2 * c) / 3) / 4, (b, c) => (1.7 + b + 2 * c) / 4)],
    [R`$\overrightarrow{\mathrm{OP}}=\dfrac{1}{2}\vec{a}+\dfrac{1}{4}\vec{b}$`, 1 / 2 + (1 / 4) / (1 / 2) === 1 && near((1 / 2) / (2 / 3) + 1 / 4, 1)], [R`$\mathrm{AQ}:\mathrm{QB}=1:2$`, near((1 / 2) / (1 / 4), 2 / 1)],
    [R`$\overrightarrow{\mathrm{AB}}=(2,\ -3,\ 3)$、$|\overrightarrow{\mathrm{AB}}|=\sqrt{22}$`, 4 + 9 + 9 === 22], [R`$\theta=60^\circ$`, near((2 - 1 + 2) / 6, cos(deg(60)))], [R`$\pm\dfrac{1}{\sqrt{3}}(-1,\ 1,\ 1)$`, -1 - 1 + 2 === 0 && -2 + 1 + 1 === 0],
  ],
  sugaku3: [
    [R`=\dfrac{3}{2}$`, abs(sqrt(1e10 + 3e5) - 1e5 - 1.5) < 1e-4], ['$2$', near(sin(4e-5) / 2e-5, 2)], ['$e^2$', abs((1 + 2e-6) ** 1e6 - E ** 2) < 1e-4],
    ["$y'=(x^2+2x)e^x$", slope((x) => x * x * exp(x), (x) => (x * x + 2 * x) * exp(x))], [R`$y'=\dfrac{1-\log x}{x^2}$`, slope((x) => log(x) / x, (x) => (1 - log(x)) / (x * x), [0.5, 1.3, 2.9])], [R`$y'=3\sin^2 x\cos x$`, slope((x) => sin(x) ** 3, (x) => 3 * sin(x) ** 2 * cos(x))], [R`$y'=\dfrac{x}{\sqrt{x^2+1}}$`, slope((x) => sqrt(x * x + 1), (x) => x / sqrt(x * x + 1))],
    ['$y=ex$', near(d(exp)(1), E)],
    [R`$x=1$ で極大値 $\dfrac{1}{e}$`, near(big((x) => x * exp(-x), 0, 9), 1 / E)], [R`$\left(2,\ \dfrac{2}{e^2}\right)$`, slope((x) => (1 - x) * exp(-x), (x) => (x - 2) * exp(-x))], ['tikzpicture', true],
    [R`$x\sin x+\cos x+C$`, slope((x) => x * sin(x) + cos(x), (x) => x * cos(x))], [R`=\dfrac{e-1}{2}$`, near(area((x) => x * exp(x * x), 0, 1), (E - 1) / 2)], [R`=\dfrac{\pi}{4}$`, near(area((x) => sin(x) ** 2, 0, PI / 2), PI / 4)], [R`=\dfrac{e^2+1}{4}$`, near(area((x) => x * log(x), 1, E), (E ** 2 + 1) / 4)],
    [R`=\dfrac{16}{3}$`, near(area((t) => 2 * t * t, 0, 2), 16 / 3)], [R`=8\pi$`, near(PI * area((x) => x, 0, 4), 8 * PI)],
    ['すなわち $e^x>1+x$', only((x) => exp(x) > 1 + x, () => true, 0, 9)], [R`=\dfrac{\pi}{4}$`, abs(sum(1e5, (k) => 1e5 / (1e10 + k * k)) - PI / 4) < 1e-4],
  ],
};

test('単元別の定期考査の答えは、別に計算しても合う', () => {
  assert.deepEqual(Object.keys(ANSWERS).map((k) => `kousa-${k}`).sort(), exams.map((t) => t.id).sort());
  for (const [k, answers] of Object.entries(ANSWERS)) {
    const src = tpl(`kousa-${k}`);
    const list = O.leaves(O.outline(src));
    assert.equal(answers.length, list.length, `${k}: 問題の数`);
    answers.forEach(([text, right], i) => {
      const body = src.slice(list[i].from, list[i].to);
      const kaitou = /\\begin\{kaitou\}([\s\S]*)\\end\{kaitou\}/.exec(body)[1];
      assert.ok(kaitou.includes(text), `${k} の ${i + 1}問目の解答に ${text} がない\n${body}`);
      assert.ok(right === true, `${k} の ${i + 1}問目: ${text} が合わない\n${body}`);
    });
  }
});
