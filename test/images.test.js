'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sniffImage, imageBase, storeImage } = require('../app/images.js');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test('種類は中身で判断する', () => {
  assert.equal(sniffImage(PNG), 'png');
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(sniffImage(Buffer.from('%PDF-1.7')), 'pdf');
  assert.equal(sniffImage(Buffer.from('<svg>')), null);
  assert.equal(sniffImage(Buffer.alloc(0)), null);
});
test('TeXで困る文字やフォルダの指定を名前から除く', () => {
  const now = new Date(2027, 0, 2, 3, 4, 5);
  assert.equal(imageBase('グラフ 1_#%.png'), 'グラフ-1');
  assert.equal(imageBase('..\\..\\a/b.png'), 'a-b');
  assert.equal(imageBase('image.png', now), 'gazou-20270102-030405');
  assert.equal(imageBase('', now), 'gazou-20270102-030405');
  assert.equal(imageBase('CON.png', now), 'gazou-20270102-030405');
});
test('上書きせず、読めない画像は残さない', async () => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'mtx-'));
  try {
    const put = (buf, extract) => storeImage({ buf, name: 'zu.png', docs, extract });
    assert.equal(await put(PNG, async () => 'ok'), 'images/zu.png');
    assert.equal(await put(PNG, async () => 'ok'), 'images/zu-2.png');
    assert.equal(await put(PNG, async () => null), null);
    assert.equal(await put(Buffer.from('text'), async () => 'ok'), null);
    assert.deepEqual(fs.readdirSync(path.join(docs, 'images')), ['zu-2.png', 'zu.png']);
  } finally {
    fs.rmSync(docs, { recursive: true });
  }
});
