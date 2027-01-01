'use strict';
const test = require('node:test');
const assert = require('node:assert');
const run = async (marked, pre = '\\usepackage{mondaitex}\n') => {
  const { planInsert } = await import('../src/insert.mjs');
  const src = `\\documentclass{jsarticle}\n${pre}${marked}`;
  const pos = src.indexOf('|');
  const clean = src.replace('|', '');
  const p = planInsert(clean, pos, 'IMG');
  let out = clean;
  for (const c of [...p.changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.from);
  assert.equal(out.slice(0, p.cursor).endsWith('IMG') || out.slice(0, p.cursor).endsWith('IMG\n'), true);
  return { out: out.slice(out.indexOf('\\begin{document}')), all: out, moved: p.moved };
};
const B = '\\begin{document}\n';
const E = '\\end{document}\n';

test('空行ではその行に、文の途中なら次の行に入れる', async () => {
  assert.equal((await run(`${B}あ\n|\nい\n${E}`)).out, `${B}あ\nIMG\nい\n${E}`);
  assert.equal((await run(`${B}あ|い\nう\n${E}`)).out, `${B}あい\nIMG\nう\n${E}`);
});
test('本文の外なら本文の最後に入れる', async () => {
  const r = await run(`${B}あ\n${E}|`);
  assert.equal(r.out, `${B}あ\nIMG\n${E}`);
  assert.equal(r.moved, true);
  const { planInsert } = await import('../src/insert.mjs');
  assert.equal(planInsert(`x\n${B}あ\n${E}`, 0, 'IMG').moved, true);
});
test('graphicx がなければ足す。コメントは数えない', async () => {
  assert.match((await run(`${B}|\n${E}`, '')).all, /\\usepackage\{graphicx\}\n\\begin\{document\}/);
  assert.match((await run(`${B}|\n${E}`, '%\\usepackage{graphicx}\n')).all, /\n\\usepackage\{graphicx\}\n\\begin/);
  assert.doesNotMatch((await run(`${B}|\n${E}`, '\\usepackage[dvipdfmx]{amsmath,graphicx}\n')).all, /\\usepackage\{graphicx\}/);
});
