'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { StringStream } = require('@codemirror/language');

// 赤くなる文字を集める
function reds(mode, text) {
  const state = mode.startState(2);
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) { mode.blankLine(state, 2); continue; }
    const s = new StringStream(line, 2, 2);
    while (!s.eol()) {
      if (mode.token(s, state) === 'error') out.push(s.current());
      s.start = s.pos;
    }
  }
  return out;
}

test('数式の中の日本語やピリオドを赤くしない', async () => {
  const { latexMode } = await import('../src/latex.mjs');
  for (const s of ['$\\dfrac{分子}{分母}$', '$x=3、y=4$', '\\[ \\left. x \\right|_{x=1} \\]', '$\\text{（答）}$', '$a÷b$', '$x\n日本語\ny$']) {
    assert.deepEqual(reds(latexMode, s), [], s);
  }
});
test('相手のない } は赤いまま。ほかの色は変えない', async () => {
  const { latexMode } = await import('../src/latex.mjs');
  assert.deepEqual(reds(latexMode, 'あ } い'), ['}']);
  const styles = (text) => {
    const state = latexMode.startState(2);
    const s = new StringStream(text, 2, 2);
    const out = [];
    while (!s.eol()) { out.push(latexMode.token(s, state)); s.start = s.pos; }
    return out.filter(Boolean);
  };
  assert.deepEqual(styles('$x+1$ % メモ'), ['keyword', 'variableName.special', 'number', 'keyword', 'comment']);
});
test('入力ボタンと候補の仮の文字、テンプレートに赤が出ない', async () => {
  const { latexMode } = await import('../src/latex.mjs');
  const { SNIPPETS } = await import('../src/snippets.mjs');
  for (const s of SNIPPETS) {
    const body = s.body.replace(/[«»]/g, '');
    assert.deepEqual(reds(latexMode, s.kind === 'math' ? `$${body}$` : body), [], s.label);
  }
  const dir = path.join(__dirname, '../app/templates');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.tex'))) {
    assert.deepEqual(reds(latexMode, fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, '')), [], f);
  }
});
