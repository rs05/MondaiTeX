'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pageMarks } = require('../app/pages.js');

// 確かめるための小さな DVI を作る
const int = (n, size) => { const b = Buffer.alloc(size); b.writeIntBE(n, 0, size); return b; };
const op = (code, ...rest) => Buffer.concat([Buffer.from([code]), ...rest]);
const special = (s) => { const t = Buffer.from(s); return op(239, Buffer.from([t.length]), t); };
const font = (k, name) => op(243, Buffer.from([k]), int(0, 4), int(655360, 4), int(655360, 4), Buffer.from([0, name.length]), Buffer.from(name));
const use = (k) => op(171 + k);
const text = (s) => Buffer.from(s);
const right = (n) => op(145, int(n, 3));
const wide = (c) => op(129, int(c, 2));
let count = 0;
const page = (...body) => Buffer.concat([op(139, int(++count, 4), Buffer.alloc(40)), op(141), ...body, op(142), op(140)]);
const dvi = (...pages) => Buffer.concat([op(247, Buffer.from([2]), int(25400000, 4), int(473628672, 4), int(1000, 4), Buffer.from([3]), Buffer.from('now')), ...pages, op(248), Buffer.alloc(60, 223)]);
const marks = (...pages) => pageMarks(dvi(...pages), async (f) => ({ 'images/a.png': '1', '図.png': '2' })[f] || null);

const A = [font(1, 'cmr10'), use(1), text('a')];
test('直したページだけ、印が変わる。ページがずれても、中身が同じなら同じ', async () => {
  const one = await marks(page(...A), page(use(1), text('b')), page(use(1), text('c'), right(-300)));
  assert.equal(one.length, 3);
  assert.equal(new Set(one).size, 3);
  const two = await marks(page(...A), page(use(1), text('B')), page(use(1), text('c'), right(-300)));
  assert.deepEqual([one[0] === two[0], one[1] === two[1], one[2] === two[2]], [true, false, true]);
  const more = await marks(page(...A), page(use(1), text('new')), page(use(1), text('b')), page(use(1), text('c'), right(-300)));
  assert.deepEqual([more[0], more[2], more[3]], one);
  assert.notEqual((await marks(page(...A), page(use(1), text('b')), page(use(1), text('c'), right(-301))))[2], one[2], '位置');
});
test('フォントは、番号でなく名前で比べる。和文の文字も見る', async () => {
  const [a] = await marks(page(font(1, 'cmr10'), use(1), text('a')));
  const [b] = await marks(page(font(7, 'cmr10'), use(7), text('a')));
  const [c] = await marks(page(font(1, 'cmb10'), use(1), text('a')));
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual((await marks(page(wide(0x3042))))[0], (await marks(page(wide(0x3044))))[0]);
});
test('色の指定は、次のページまで続くときだけ、次のページにも効く', async () => {
  const last = () => page(...A);
  const plain = await marks(page(special('color push rgb 1 0 0'), special('color pop')), last());
  const other = await marks(page(special('color push rgb 0 0 1'), special('color pop')), last());
  assert.notEqual(plain[0], other[0]);
  assert.equal(plain[1], other[1]);
  const red = await marks(page(special('color push rgb 1 0 0')), last());
  const blue = await marks(page(special('color push rgb 0 0 1')), last());
  assert.notEqual(red[1], blue[1]);
  assert.notEqual(red[1], plain[1]);
});
test('文書全体に効く指定が変わったら、全部のページが変わる', async () => {
  for (const s of ['papersize=%mm,100mm', 'background gray 0.%', 'pdf:obj @x <<%>>', 'なにか知らない指定 %']) {
    const [a, b] = await Promise.all([1, 2].map((n) => marks(page(...A), page(special(s.replace('%', n))))));
    assert.ok(a[0] && a[0] !== b[0], s);
  }
  const [a, b] = await Promise.all([1, 2].map((n) => marks(page(...A), page(special(`pdf:literal ${n} w`)))));
  assert.equal(a[0], b[0], 'そのページだけのもの');
});
test('同じ指定がページごとに繰り返されても、ページを足しただけなら変わらない。途中で変わる指定は、その先のページに効く', async () => {
  const size = (n) => special(`papersize=${n}mm,100mm`);
  const plain = (s) => page(use(1), text(s), special('pdf:bcontent 0 0'), special('pdf:econtent'));
  const one = await marks(page(size(1), ...A), page(size(1), use(1), text('b')));
  const two = await marks(page(size(1), ...A), page(size(1), use(1), text('new'), special('pdf:bcontent 0 0'), special('pdf:econtent')), page(size(1), use(1), text('b')));
  assert.deepEqual([two[0], two[2]], one);
  const wide = await marks(page(size(1), ...A), page(size(2)), page(size(1)), plain('c'), page(size(1)));
  const now = await marks(page(size(1), ...A), page(size(2)), page(), plain('c'), page(size(1)));
  assert.notEqual(wide[3], now[3]);
});
test('画像は、ファイルが変わったかも見る。場所のわからない画像のページは、いつも描き直す', async () => {
  const of = (stamp, s) => pageMarks(dvi(page(special(s)), page(...A)), async () => stamp);
  const png = 'pdf:image width 10.0pt height 5.0pt (images/a.png)';
  assert.ok((await marks(page(special(png))))[0]);
  assert.ok((await marks(page(special('pdf:image width 10.0pt (図.png)'))))[0]);
  const [a, b] = [await of('1', png), await of('2', png)];
  assert.notEqual(a[0], b[0]);
  assert.equal(a[1], b[1]);
  for (const s of ['pdf:image (nai.png)', 'PSfile=zu.eps llx=0', 'PSfile="zu.eps" llx=0', 'pdf:image @namae']) {
    const r = await marks(page(special(s)), page(...A));
    assert.equal(r[0], null, s);
    assert.ok(r[1]);
  }
});
test('言い切れないとき（登録した部品、ページをまたぐ変形）は、全部描き直す', async () => {
  assert.deepEqual(await marks(page(special('pdf:bxobj @a width 1pt')), page(...A)), []);
  assert.deepEqual(await marks(page(special('pdf:btrans scale 2')), page(...A)), []);
  await assert.rejects(marks(page(Buffer.from([250]))));
});
