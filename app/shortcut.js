'use strict';
// デスクトップに、start.bat を開くショートカット（MondaiTeX.lnk）を作る。頼まれたときだけ使う。
// PowerShell などに頼らず、ファイルの中身を自分で書く（形式は Microsoft の MS-SHLLINK）。
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const NAME = 'MondaiTeX.lnk';

// エクスプローラーの中での場所（PC → ドライブ → フォルダ → ファイル）。これがないと Windows は行き先を読めない。
function idList(target) {
  const [drive, ...names] = target.split('\\');
  const disk = Buffer.alloc(23);
  disk[0] = 0x2f;
  disk.write(`${drive}\\`, 1, 'latin1');
  const items = names.map((n, i) => {
    const last = i === names.length - 1;
    const b = Buffer.alloc(12 + ((n.length + 2) & ~1));
    b[0] = last ? 0x32 : 0x31;
    b.writeUInt16LE(last ? 0x20 : 0x10, 10);
    b.write(n, 12, 'latin1');
    return b;
  });
  const sized = (b, extra) => { const n = Buffer.alloc(2); n.writeUInt16LE(b.length + extra); return Buffer.concat([n, b]); };
  const pc = Buffer.from('1f50e04fd020ea3a6910a2d808002b30309d', 'hex');
  return sized(Buffer.concat([...[pc, disk, ...items].map((b) => sized(b, 2)), Buffer.alloc(2)]), 0);
}

// 半角英数字だけの場所（install.bat が確かめている）にある target へのショートカット
function linkBytes({ target, dir, icon, note }) {
  const u16 = (s) => { const b = Buffer.alloc(2 + s.length * 2); b.writeUInt16LE(s.length); b.write(s, 2, 'utf16le'); return b; };
  const head = Buffer.alloc(76);
  head.writeUInt32LE(76, 0);
  Buffer.from('0114020000000000c000000000000046', 'hex').copy(head, 4);
  head.writeUInt32LE(0x01 | 0x02 | 0x04 | 0x10 | 0x40 | 0x80, 20); // 場所・説明・作業フォルダ・アイコンあり、文字は Unicode
  head.writeUInt32LE(0x20, 24);
  head.writeUInt32LE(1, 60); // ふつうの窓で開く
  const volume = Buffer.alloc(17);
  volume.writeUInt32LE(17, 0);
  volume.writeUInt32LE(3, 4);
  volume.writeUInt32LE(16, 12);
  const base = Buffer.from(`${target}\0`, 'latin1');
  const info = Buffer.alloc(28);
  const end = 28 + volume.length + base.length;
  [end + 1, 28, 1, 28, 28 + volume.length, 0, end].forEach((v, i) => info.writeUInt32LE(v, i * 4));
  return Buffer.concat([head, idList(target), info, volume, base, Buffer.alloc(1), u16(note), u16(dir), u16(icon), Buffer.alloc(4)]);
}

// reg export の書き出し（UTF-16）から、デスクトップの場所を読む
function desktopFrom(text, env) {
  const m = /^"Desktop"=(?:hex\(2\):([\da-f,\\\s]+)|"(.*)")/im.exec(text);
  if (!m) return null;
  const raw = m[1] ? Buffer.from(m[1].replace(/[^\da-f]/gi, ''), 'hex').toString('utf16le').replace(/\0.*$/s, '') : m[2].replace(/\\(.)/g, '$1');
  const vars = new Map(Object.entries(env).map(([k, v]) => [k.toUpperCase(), v]));
  return raw.replace(/%([^%]+)%/g, (all, k) => vars.get(k.toUpperCase()) ?? all);
}

// デスクトップの場所。OneDrive などへ移されていることがあるので、Windows の記録を読む（書きかえはしない）。
function desktopDir(env = process.env) {
  const tmp = path.join(os.tmpdir(), `mondaitex-desktop-${process.pid}.reg`);
  const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
  const found = [];
  try {
    spawnSync(path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'),
      ['export', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', tmp, '/y'], { windowsHide: true, stdio: 'ignore', timeout: 10000 });
    found.push(desktopFrom(fs.readFileSync(tmp, 'utf16le'), env));
  } catch {} // 学校の設定で reg.exe を使えないことがある
  fs.rmSync(tmp, { force: true });
  for (const d of [env.OneDriveCommercial, env.OneDrive]) if (d) found.push(path.join(d, 'デスクトップ'), path.join(d, 'Desktop'));
  found.push(path.join(env.USERPROFILE || os.homedir(), 'Desktop'));
  return found.find((d) => d && isDir(d)) || null;
}

const shortcutState = (desktop = desktopDir()) => ({ possible: !!desktop, exists: !!desktop && fs.existsSync(path.join(desktop, NAME)) });

async function makeShortcut(root, desktop = desktopDir()) {
  if (!desktop) return false;
  const bytes = linkBytes({ target: path.join(root, 'start.bat'), dir: root, icon: path.join(root, 'app', 'public', 'icon.ico'), note: '数学のプリントを作る' });
  await fsp.writeFile(path.join(desktop, NAME), bytes);
  return true;
}
module.exports = { linkBytes, desktopFrom, desktopDir, shortcutState, makeShortcut, NAME };
