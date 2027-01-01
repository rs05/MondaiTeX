'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parse, value, tex, relation, splitList, letters } = require('../src/expr.mjs');

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m}: ${a} ≠ ${b}`);

test('先生の書き方の式を読み、値を求める', () => {
  const at2 = {
    'x^2-4x+3': -1, '(x-1)(x+3)': 5, '-x^2': -4, '2^-x': 0.25, '2^(-x)': 0.25, '1/2x': 1, '1/(2x)': 0.25, 'x²+2x³': 20, '２ｘ＋１': 5, '−3x': -6,
    '√(x+2)': 2, '√2x': 2 * Math.SQRT2, '2√x': 2 * Math.SQRT2, 'sin x': Math.sin(2), '2sin(x+1)': 2 * Math.sin(3), 'sin 2x': Math.sin(4), 'sin x cos x': Math.sin(2) * Math.cos(2),
    'sin^2 x': Math.sin(2) ** 2, 'sin(x)^2': Math.sin(2) ** 2, 'log_2 x': 1, 'log_{2}(4x)': 3, 'log x': Math.log(2), 'ln x': Math.log(2), 'e^x': Math.exp(2), 'e^(2x)': Math.exp(4), 'e^{-x}': Math.exp(-2),
    '|x-5|': 3, '|x|-|x-3|': 1, '2|x|': 4, '|x||x-3|': 2, '\\frac{1}{2}x^{2}': 2, '\\sqrt{x+7}': 3, '\\sqrt[3]{4x}': 2, 'x^3/4': 2, '\\left( x+1 \\right)^2': 9, 'πx': 2 * Math.PI, '2\\pi': 2 * Math.PI,
    'x*3': 6, 'x×3÷2': 3, '3・x': 6, 'xe^x': 2 * Math.exp(2), '$x+1$': 3, 'tan(πx/8)': 1, '2^x^2': 16, '-2(x-1)^2+4': 2, 'sin x/2': Math.sin(2) / 2, 'cos(x)(x+1)': Math.cos(2) * 3,
  };
  for (const [s, v] of Object.entries(at2)) near(value(parse(s), { x: 2 }), v, s);
  near(value(parse('\\sqrt[3]{x}'), { x: -8 }), -2, '負の数の3乗根');
  assert.ok(Number.isNaN(value(parse('√x'), { x: -1 })));
  assert.deepEqual(letters(parse('ax^2+by')), ['a', 'x', 'b', 'y']);
});

test('書きまちがいは、日本語で伝える', () => {
  for (const [s, re] of [['', /空/], ['x+', /途中/], ['(x+1', /閉じて/], ['x+1)', /多すぎ/], ['|x', /閉じて/], ['x+あ', /「あ」/], ['sin', /うしろ/], ['\\foo x', /\\foo/], ['x^', /途中/]]) assert.throws(() => parse(s), re, s);
  assert.throws(() => relation('y='), /片側/);
});

test('LaTeX に直す', () => {
  for (const [s, t] of [
    ['x^2-4x+3', 'x^{2}-4x+3'], ['-(x-1)^2+4', '-(x-1)^{2}+4'], ['1/2x', '\\dfrac{1}{2}x'], ['x/2', '\\dfrac{x}{2}'], ['√2x', '\\sqrt{2}x'], ['3*4', '3\\times 4'], ['2sin(x+1)', '2\\sin(x+1)'], ['sin 2x', '\\sin 2x'],
    ['sin^2 x', '\\sin^{2} x'], ['sin x cos x', '\\sin x\\cos x'], ['log_2 x', '\\log_{2} x'], ['3π/2', '\\dfrac{3\\pi}{2}'], ['π', '\\pi'], ['2^(-x)', '2^{-x}'], ['|x-1|', '\\left|x-1\\right|'],
    ['x(x-1)', 'x(x-1)'], ['(x+1)/(x-1)', '\\dfrac{x+1}{x-1}'], ['πx', '\\pi x'], ['x-(y-1)', 'x-(y-1)'], ['x^(1/2)', 'x^{\\frac{1}{2}}'], ['(1/2)^x', '\\left(\\dfrac{1}{2}\\right)^{x}'], ['e^(2x)', 'e^{2x}'], ['0.5x', '0.5x'], ['2(x+1)(x-3)', '2(x+1)(x-3)'],
  ]) assert.equal(tex(parse(s)), t, s);
  // 直した LaTeX を読み直しても、同じ値になる
  for (const s of ['-2(x-1)^2+4', '(x+1)/(x^2+1)', 'sin^2 x+cos 2x', '2^(x-1)', '(x/3)^2', 'x-(2-3x)', '-(-x)', 'x*(-3)', '√(x^2+1)/2', '(2^x)^3', 'log_2(x+1)*3', '(sin x)x', '(-x)^2', '3*(1/2)']) near(value(parse(tex(parse(s))), { x: 1.7 }), value(parse(s), { x: 1.7 }), s);
});

test('等式・不等式と、コンマで区切った並び', () => {
  assert.deepEqual(relation('0≦x<3').ops, ['<=', '<']);
  assert.deepEqual(relation('x^2+y^2=4').ops, ['=']);
  assert.deepEqual(relation('y \\geqq x').ops, ['>=']);
  assert.deepEqual(splitList('A(2,-1)、B(0, 3)，（1,2）'), ['A(2,-1)', 'B(0, 3)', '(1,2)']);
});
