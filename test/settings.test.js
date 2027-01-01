'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { startServer, tempDir } = require('./helper.js');
const { cleanSettings } = require('../app/settings.js');
const { desktopFrom, desktopDir, linkBytes, makeShortcut, shortcutState, NAME } = require('../app/shortcut.js');

test('設定は、知らない項目と正しくない値を捨てる', () => {
  const first = cleanSettings(null);
  assert.equal(first.fontSize, 15);
  assert.deepEqual(cleanSettings({ fontSize: 999, evil: 1 }), first);
  assert.deepEqual(cleanSettings('x'), first);
  assert.equal(cleanSettings({ fontSize: 20 }).fontSize, 20);
});

test('設定を覚え、壊れたファイルでも動く', async (t) => {
  const s = await startServer(t);
  const file = path.join(s.root, 'config', 'settings.json');
  assert.equal((await s.call('GET', 'settings')).body.fontSize, 15);
  assert.equal((await s.call('PUT', 'settings', { fontSize: 18 })).body.fontSize, 18);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).fontSize, 18);
  fs.writeFileSync(file, '{');
  assert.equal((await s.call('GET', 'settings')).body.fontSize, 15);
  assert.equal((await s.call('GET', 'settings', null, {})).status, 403);
});

test('デスクトップの場所を、Windows の記録から読む', () => {
  const hex = (s) => [...Buffer.from(`${s}\0`, 'utf16le')].map((b) => b.toString(16).padStart(2, '0')).join(',').replace(/((?:..,){20})/g, '$1\\\r\n  ');
  const env = { USERPROFILE: 'C:\\Users\\a' };
  const file = (v) => `Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\X]\r\n"Cache"=hex(2):25,00\r\n${v}\r\n"Favorites"="x"\r\n`;
  assert.equal(desktopFrom(file(`"Desktop"=hex(2):${hex('%USERPROFILE%\\Desktop')}`), env), 'C:\\Users\\a\\Desktop');
  assert.equal(desktopFrom(file(`"Desktop"=hex(2):${hex('%USERPROFILE%\\OneDrive\\デスクトップ')}`), env), 'C:\\Users\\a\\OneDrive\\デスクトップ');
  assert.equal(desktopFrom(file('"Desktop"="D:\\\\机"'), env), 'D:\\机');
  assert.equal(desktopFrom('', env), null);
  assert.ok(fs.statSync(desktopDir()).isDirectory());
});

test('ショートカットを、Windows が正しく読める', async (t) => {
  const dir = tempDir(t);
  assert.deepEqual(shortcutState(dir), { possible: true, exists: false });
  const root = 'C:\\MondaiTeX';
  assert.ok(await makeShortcut(root, dir));
  assert.deepEqual(shortcutState(dir), { possible: true, exists: true });
  assert.ok(!await makeShortcut(root, null));
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $l=(New-Object -ComObject WScript.Shell).CreateShortcut('${path.join(dir, NAME)}'); $l.TargetPath; $l.WorkingDirectory; $l.IconLocation; $l.Description; $l.Arguments`], { encoding: 'utf8', windowsHide: true });
  assert.deepEqual(r.stdout.split(/\r?\n/).slice(0, 5), [`${root}\\start.bat`, root, `${root}\\app\\public\\icon.ico,0`, '数学のプリントを作る', '']);
  assert.equal(linkBytes({ target: 'C:\\a', dir: 'C:\\', icon: '', note: '' }).readUInt32LE(0), 76);
});
