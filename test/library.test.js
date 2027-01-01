'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startServer } = require('./helper.js');
const { findIn, wordsOf } = require('../app/search.js');

test('教材をゴミ箱に入れて、履歴と並べ方ごと戻せる', async (t) => {
  const s = await startServer(t);
  s.put('考査.tex', 'いまの版');
  s.put('.history/考査/20270101-120000-000-0123456789abcdef.tex', '前の版');
  await s.call('PUT', `documents/${s.doc('考査')}/layout`, { mode: 'stack', stack: 0.3 });
  assert.equal((await s.call('DELETE', `documents/${s.doc('考査')}`)).status, 200);
  assert.ok(!s.has('考査.tex') && !s.has('.history/考査'));
  assert.equal((await s.call('DELETE', `documents/${s.doc('考査')}`)).status, 404);

  const [item] = (await s.call('GET', 'trash')).body;
  assert.equal(item.name, '考査');
  assert.deepEqual((await s.call('POST', `trash/${item.id}`)).body, { name: '考査' });
  assert.equal(s.read('考査.tex'), 'いまの版');
  const d = (await s.call('GET', `documents/${s.doc('考査')}`)).body;
  assert.deepEqual(d.layout, { mode: 'stack', stack: 0.3 });
  assert.equal((await s.call('GET', `documents/${s.doc('考査')}/history`)).body.length, 1);
  assert.deepEqual((await s.call('GET', 'trash')).body, []);
});

test('同じ名前の教材があるときは、別の名前で戻し、上書きしない', async (t) => {
  const s = await startServer(t);
  s.put('考査.tex', '古い');
  await s.call('DELETE', `documents/${s.doc('考査')}`);
  s.put('考査.tex', '新しい');
  const [item] = (await s.call('GET', 'trash')).body;
  assert.equal((await s.call('POST', `trash/${item.id}`)).body.name, '考査 (2)');
  assert.equal(s.read('考査.tex'), '新しい');
  assert.equal(s.read('考査 (2).tex'), '古い');
});

test('完全に消すのは、指定したものだけ。ゴミ箱の外は消せない', async (t) => {
  const s = await startServer(t);
  for (const n of ['a', 'b']) { s.put(`${n}.tex`, n); await s.call('DELETE', `documents/${n}`); }
  const [x, y] = (await s.call('GET', 'trash')).body;
  assert.equal((await s.call('DELETE', `trash/${x.id}`)).status, 200);
  assert.deepEqual((await s.call('GET', 'trash')).body.map((i) => i.id), [y.id]);
  s.put('大事.tex', 'x');
  for (const id of ['..', '..%2F..', 'x', '20270101-000000-zzzzzz']) assert.equal((await s.call('DELETE', `trash/${id}`)).status, 404, id);
  assert.ok(s.has('大事.tex'));
  // 書きかえられた info.json でも、外のファイルは動かさない
  s.put(`.trash/${y.id}/info.json`, JSON.stringify({ kind: 'doc', name: 'b', file: '../../大事.tex' }));
  assert.equal((await s.call('POST', `trash/${y.id}`)).status, 404);
  assert.ok(s.has('大事.tex'));
});

test('名前を変えると、履歴と並べ方を引き継ぐ', async (t) => {
  const s = await startServer(t);
  s.put('1学期.tex', '中身');
  s.put('2学期.tex', '別の教材');
  s.put('.history/1学期/20270101-120000-000-0123456789abcdef.tex', '前');
  await s.call('PUT', `documents/${s.doc('1学期')}/layout`, { mode: 'pdf' });
  const rename = (from, name) => s.call('PUT', `documents/${s.doc(from)}/name`, { name });
  assert.equal((await rename('1学期', '2学期')).status, 409);
  assert.equal(s.read('2学期.tex'), '別の教材');
  for (const bad of ['../x', '', 'a/b', undefined, 'CON']) assert.equal((await rename('1学期', bad)).status, 400, String(bad));
  assert.equal((await rename('ない', 'x')).status, 404);
  assert.deepEqual((await rename('1学期', '1学期 中間')).body, { name: '1学期 中間' });
  const d = (await s.call('GET', `documents/${s.doc('1学期 中間')}`)).body;
  assert.deepEqual([d.source, d.layout], ['中身', { mode: 'pdf' }]);
  assert.equal((await s.call('GET', `documents/${s.doc('1学期 中間')}/history`)).body.length, 1);
  assert.ok(!s.has('1学期.tex') && !s.has('.history/1学期'));
  // 大文字と小文字だけの変更
  s.put('abc.tex', 'x');
  assert.deepEqual((await rename('abc', 'ABC')).body, { name: 'ABC' });
  assert.ok((await s.call('GET', 'documents')).body.some((e) => e.name === 'ABC'));
});

test('名前と本文から探す', async (t) => {
  assert.deepEqual(wordsOf('　Ｓｉｎ  二次 '), ['sin', '二次']);
  assert.deepEqual(findIn('考査', ['あ', '2次関数のグラフ', '２次関数'], ['2次関数']), { name: '考査', hits: [{ line: 2, text: '2次関数のグラフ' }, { line: 3, text: '２次関数' }] });
  assert.equal(findIn('考査', ['あ'], ['考査', 'い']), null);
  assert.equal(findIn('考査', ['あ'], []), null);
  const long = findIn('x', [`${'前'.repeat(80)}目印${'後'.repeat(80)}`], ['目印']).hits[0].text;
  assert.ok(long.includes('目印') && long.length < 70 && long.startsWith('…') && long.endsWith('…'));

  const s = await startServer(t);
  s.put('三角比.tex', '余弦定理を使う');
  s.put('数列.tex', '等差数列');
  const find = async (q) => (await s.call('GET', `search?q=${encodeURIComponent(q)}`)).body.map((d) => d.name);
  assert.deepEqual(await find('余弦'), ['三角比']);
  assert.deepEqual(await find('三角比 余弦'), ['三角比']);
  assert.deepEqual(await find(''), []);
  s.put('数列.tex', '余弦に書きかえた');
  assert.deepEqual((await find('余弦')).sort(), ['三角比', '数列'].sort());
});

test('新しい操作にも、トークンと正しい接続先が要る', async (t) => {
  const s = await startServer(t);
  s.put('a.tex', 'x');
  for (const [m, r] of [['DELETE', 'documents/a'], ['PUT', 'documents/a/name'], ['GET', 'trash'], ['GET', 'search?q=x']]) {
    assert.equal((await s.call(m, r, undefined, {})).status, 403, r);
    assert.equal((await s.call(m, r, undefined, { 'X-MondaiTeX-Token': 'x'.repeat(48) })).status, 403, r);
  }
  assert.ok(s.has('a.tex'));
});
