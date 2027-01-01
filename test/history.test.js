'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { expired, idOf, timeOf, keepVersion, listVersions, readVersion } = require('../app/history.js');

const NOW = new Date(2027, 0, 20, 15, 5).getTime();
const MIN = 60000;
const rev = (i) => i.toString(16).padStart(16, '0');

test('版の名前と時刻を行き来できる', () => {
  assert.equal(idOf(NOW, rev(1)), '20270120-150500-000-0000000000000001');
  assert.equal(timeOf(idOf(NOW + 123, rev(1))), NOW + 123);
  assert.equal(timeOf('../x'), null);
});
test('直近20件は必ず残し、古いものは間引く', () => {
  const few = Array.from({ length: 20 }, (_, i) => idOf(NOW - i * 200 * 24 * 60 * MIN, rev(i)));
  assert.deepEqual(expired(few, NOW), []);
  const many = Array.from({ length: 3000 }, (_, i) => idOf(NOW - i * MIN, rev(i))); // 1分ごとに2日分
  const gone = new Set(expired(many, NOW));
  const left = many.filter((id) => !gone.has(id));
  assert.ok(left.length > 150 && left.length < 180, String(left.length));
  for (const id of many.slice(0, 20)) assert.ok(left.includes(id));
  assert.ok(left.some((id) => id.startsWith('20270119-'))); // 前の日も残る
  assert.deepEqual(expired(left, NOW), []); // もう一度間引いても減らない
  assert.ok(expired([...few, idOf(NOW - 91 * 24 * 60 * MIN, rev(99))].slice(0, 21), NOW).length <= 1);
});
test('残した版を一覧し、読み戻せる。外のファイルは読めない', async (t) => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'mondaitex-'));
  t.after(() => fs.rmSync(docs, { recursive: true }));
  fs.writeFileSync(path.join(docs, 'x.tex'), 'secret');
  assert.deepEqual(await listVersions(docs, '小テスト'), []);
  await keepVersion(docs, '小テスト', { buf: Buffer.from('一'), time: NOW - MIN, rev: rev(1), now: NOW });
  await keepVersion(docs, '小テスト', { buf: Buffer.from('二'), time: NOW, rev: rev(2), now: NOW });
  const v = await listVersions(docs, '小テスト');
  assert.deepEqual(v.map((x) => x.time), [NOW, NOW - MIN]);
  assert.equal(String(await readVersion(docs, '小テスト', v[1].id)), '一');
  assert.equal(await readVersion(docs, '小テスト', '../../x'), null);
  assert.equal(await readVersion(docs, '小テスト', idOf(NOW, rev(9))), null);
});
