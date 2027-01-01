'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pickEngine, extraChars, jobTex } = require('../app/engine.js');
const doc = (head, body = 'あ') => `${head}\n\\begin{document}\n${body}\n\\end{document}\n`;

test('アスキーのクラスは pLaTeX で組む', () => {
  for (const c of ['jarticle', 'jbook', 'jreport', 'tarticle', 'tbook', 'treport']) {
    assert.equal(pickEngine(doc(`\\documentclass{${c}}`)), 'platex', c);
    assert.equal(pickEngine(doc(`\\documentclass[a4j,\n  11pt]{${c}}`)), 'platex', c);
  }
  assert.equal(pickEngine(doc('\\documentstyle[12pt,a4j]{jarticle}')), 'platex');
});
test('ほかのクラスは upLaTeX のまま', () => {
  for (const h of ['{jsarticle}', '[uplatex,dvipdfmx]{jsarticle}', '{ujarticle}', '{utarticle}', '{jsbook}', '{article}', '[uplatex]{jlreq}']) {
    assert.equal(pickEngine(doc(`\\documentclass${h}`)), 'uplatex', h);
  }
  assert.equal(pickEngine(''), 'uplatex');
});
test('platex の指定と、pLaTeX 用のフォントの指定', () => {
  assert.equal(pickEngine(doc('\\documentclass[platex,dvipdfmx]{jlreq}')), 'platex');
  assert.equal(pickEngine(doc('\\documentclass{article}\n\\DeclareFontShape{JY1}{mc}{m}{n}{<->min10}{}')), 'platex');
  assert.equal(pickEngine(doc('\\documentclass[uplatex]{jsarticle}\n% {JY1}')), 'uplatex');
  assert.equal(pickEngine(doc('\\documentclass{jsarticle}', '{JY1}')), 'uplatex');
});
test('コメントの中のクラスは見ない。!TEX program の指定には従う', () => {
  assert.equal(pickEngine(doc('% \\documentclass{jarticle}\n\\documentclass{jsarticle}')), 'uplatex');
  assert.equal(pickEngine(doc('%\\documentclass{jsarticle}\n\\documentclass{jarticle}')), 'platex');
  assert.equal(pickEngine(doc('% !TEX program = uplatex\n\\documentclass{jarticle}')), 'uplatex');
  assert.equal(pickEngine(doc('%!TEX TS-program = pLaTeX\n\\documentclass{mycls}')), 'platex');
});
test('テンプレートはすべて upLaTeX、導入の見本は pLaTeX', () => {
  const dir = path.join(__dirname, '..', 'app', 'templates');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.tex'))) assert.equal(pickEngine(fs.readFileSync(path.join(dir, f), 'utf8')), 'uplatex', f);
  assert.equal(pickEngine(fs.readFileSync(path.join(__dirname, '..', 'app', 'setup', 'furui.tex'), 'utf8')), 'platex');
});
test('pLaTeX にない文字だけを取り出す', () => {
  assert.deepEqual(extraChars('①②①㈱髙﨑㎝𠮟'), ['2460', '2461', '3231', '9AD9', 'FA11', '339D', '20B9F']);
  assert.deepEqual(extraChars('次の関数、能力〜−‖―×÷±°→℃≦α“é”– ABC $x^2$　「」・ーヶ々〆煕'), []);
});
test('job.tex: 文字の一覧は pLaTeX のときだけ渡し、コメントの中は数えない', () => {
  assert.equal(jobTex({ variant: 'mondai', engine: 'platex', text: 'あ①% ②\n' }), '\\def\\MondaiVariant{mondai}\\input{mondaitex-pre.tex}\\MondaiMoji{2460}\\input{source.tex}\n');
  assert.equal(jobTex({ variant: 'kaitou', engine: 'uplatex', text: '①' }), '\\def\\MondaiVariant{kaitou}\\input{mondaitex-pre.tex}\\input{source.tex}\n');
});
