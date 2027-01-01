'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sources } = require('../app/images.js');

test('\\input 先を、読み込んでいる原稿の行つきで集める', async (t) => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'mondaitex-'));
  t.after(() => fs.rmSync(docs, { recursive: true, force: true }));
  fs.mkdirSync(path.join(docs, 'zu'));
  fs.writeFileSync(path.join(docs, 'a.tex'), 'あ\n\n\\input{zu/b.tex}\n');
  fs.writeFileSync(path.join(docs, 'zu', 'b.tex'), 'い\n\\input{a}\n');
  fs.writeFileSync(path.join(docs, 'c.tex'), 'う\n');
  const files = await sources('一\n% \\input{c}\n\\input{a}\n\\input{nai}\n\\input{../soto}\n', docs);
  assert.deepEqual(files.map((f) => [f.name, f.at]), [[null, null], ['a.tex', 3], ['zu/b.tex', 3]]);
});
