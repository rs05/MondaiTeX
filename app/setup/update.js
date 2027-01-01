'use strict';
// アプリ本体だけを新しい版に入れ替える。教材（documents）・設定（config）・TeX・Node.js はそのまま。
// 入れ替えたあとに試しに動かし、うまくいかなければ前の版に戻す。
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { spawn, spawnSync } = require('node:child_process');
const { ROOT } = require('./env.js');
const { TAR, LOGS, Stop, say, curl } = require('./common.js');
const S = require('./swap.js');

const REPO = process.env.MONDAITEX_UPDATE_URL || 'https://github.com/rs05/MondaiTeX';
const { dir: DIR, fresh: FRESH, old: OLD } = S.places(ROOT);
const AUTO = Boolean(process.env.MONDAITEX_NO_PAUSE); // 自動実行では質問しない
const OFFLINE = '  ・ネットが使えないときは、https://github.com/rs05/MondaiTeX/releases から\n    「Source code (zip)」を別のPCでダウンロードし、このフォルダに置いて、もう一度 update.bat を開く';

async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise((resolve) => rl.once('close', () => resolve(null)));
  const answer = await Promise.race([rl.question(question), closed]);
  rl.close();
  return answer;
}

// 同じフォルダの更新を2つ同時に動かさない。名前つきパイプなので、止まれば自動で外れる。
function onlyOne() {
  const name = crypto.createHash('sha256').update(ROOT.toLowerCase()).digest('hex').slice(0, 16);
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', () => reject(new Stop('更新の画面がもう1つ開いています。そちらを使ってください。')));
    s.listen(`\\\\.\\pipe\\mondaitex-update-${name}`, () => { s.unref(); resolve(); });
  });
}

const serverState = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'work', 'server.json'), 'utf8')); } catch { return null; } };
function callServer(s, route, method = 'GET') {
  return fetch(`http://127.0.0.1:${s.port}/${route}`, { method, headers: { 'X-MondaiTeX-Token': s.token }, signal: AbortSignal.timeout(2000) })
    .then((r) => r.ok, () => false);
}

// ---- 新しい版を用意する ----
function unpack(zip) {
  fs.rmSync(FRESH, { recursive: true, force: true });
  fs.mkdirSync(FRESH, { recursive: true });
  return spawnSync(TAR, ['-xf', zip, '-C', FRESH], { windowsHide: true }).status === 0 ? S.findApp(FRESH) : null;
}

// このフォルダに置かれた zip（GitHub の Source code (zip) など）。いまの版より新しいときだけ使う。
function fromFolder(current) {
  const zips = fs.readdirSync(ROOT).filter((n) => /^mondaitex.*\.zip$/i.test(n) && !/^mondaitex-texlive/i.test(n));
  let best = null;
  for (const name of zips) {
    const dir = unpack(path.join(ROOT, name));
    if (!dir) { say(`${name} は MondaiTeX の zip として読めないので、使いません。`); continue; }
    const version = S.versionOf(dir);
    if (S.compareVersions(version, best ? best.version : current) > 0) best = { name, version };
  }
  return best && { version: best.version, from: best.name, prepare: () => unpack(path.join(ROOT, best.name)) };
}

// GitHub Releases の最新版。リリースのページへの転送先から番号を読む（APIは回数制限があるので使わない）。
function fromGitHub(current) {
  const https = REPO.startsWith('https:') ? ['--proto', '=https'] : [];
  const r = curl([...https, '--max-time', '40', '-o', 'NUL', '-w', '%{url_effective}', `${REPO}/releases/latest`]);
  if (r.status !== 0) throw new Stop(`新しい版があるか確かめられませんでした。\n  ・ネット接続を確かめて、もう一度 update.bat を開く\n${OFFLINE}`);
  const m = /\/releases\/tag\/(v?(\d+\.\d+\.\d+))$/.exec(r.stdout.trim());
  if (!m || S.compareVersions(m[2], current) <= 0) return null;
  return {
    version: m[2],
    from: 'GitHub',
    prepare() {
      say('新しい版をダウンロードしています...');
      const zip = path.join(DIR, 'new.zip');
      const d = curl([...https, '-o', zip, `${REPO}/archive/refs/tags/${m[1]}.zip`]);
      if (d.status !== 0) throw new Stop(`ダウンロードできませんでした。いまの版はそのままです。\n  ・もう一度 update.bat を開く\n${OFFLINE}`);
      return unpack(zip);
    },
  };
}

// ---- 入れ替えと確認 ----
async function check() {
  const node = process.execPath;
  say('新しい版を確かめています（1分ほど。パッケージを追加するときは、もう少しかかります）...');
  const done = spawnSync(node, [path.join(ROOT, 'app', 'setup', 'install.js'), '--update'], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
  if (done.status !== 0) throw new Error('導入の確認に失敗しました');
  const log = fs.openSync(path.join(LOGS, 'update.log'), 'a');
  const p = spawn(node, [path.join(ROOT, 'app', 'server.js')], { cwd: ROOT, windowsHide: true, stdio: ['ignore', log, log], env: { ...process.env, MONDAITEX_NO_BROWSER: '1' } });
  const ended = new Promise((resolve) => { p.on('close', resolve); p.on('error', resolve); });
  fs.closeSync(log);
  try {
    for (let i = 0; ; i++) {
      if (i >= 60 || p.exitCode !== null) throw new Error('新しい版が起動しません');
      const s = serverState();
      if (s && await callServer(s, 'api/documents') && await callServer(s, 'api/templates') && await callServer(s, 'app.js')) {
        await callServer(s, 'api/quit', 'POST');
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    await Promise.race([ended, new Promise((r) => setTimeout(r, 5000).unref())]);
  } finally {
    if (p.exitCode === null) p.kill();
  }
}

async function replace(from) {
  const before = S.versionOf(ROOT);
  try {
    await S.swap(ROOT, from);
    await check();
  } catch (e) {
    fs.appendFileSync(path.join(LOGS, 'update.log'), `${new Date().toISOString()} ${e.stack}\n`);
    await S.rollback(ROOT);
    const busy = ['EPERM', 'EBUSY', 'EACCES'].includes(e.code);
    throw new Stop(`更新できなかったので、前の版（${before}）に戻しました。教材と設定はそのままです。\n${busy
      ? '  MondaiTeX のフォルダの中のファイルを、ほかのソフトが開いています。閉じてから、もう一度 update.bat を開いてください。'
      : '  もう一度 update.bat を開いても同じなら、logs フォルダの中身を添えて相談してください。'}`);
  }
  await S.finish(ROOT);
  // 前の版が残した途中のファイル。新しい版では使わない。
  for (const d of [path.join(ROOT, 'work', 'compile'), FRESH, path.join(DIR, 'new.zip')]) await fsp.rm(d, { recursive: true, force: true }).catch(() => {});
}

const aboutDocuments = () => say(`\n教材は次の場所にあります。更新しても、教材と設定には触りません。\n\n  ${path.join(ROOT, 'documents')}\n\n念のため、このフォルダをUSBメモリなどにコピーしておくと安心です。\n`);

// 新しい版が合わなかったときに、残してある前の版へ戻す。
async function offerBack(current) {
  const version = S.findApp(OLD) === OLD ? S.versionOf(OLD) : null;
  if (!version || version === current || AUTO) return;
  say(`\nひとつ前に使っていた版（${version}）に切り替えることもできます。`);
  if (((await ask('切り替えるときは 1 と入力して Enter、そのまま終わるときは Enter だけを押してください: ')) || '').normalize('NFKC').trim() !== '1') return;
  aboutDocuments();
  fs.rmSync(FRESH, { recursive: true, force: true });
  await S.move(OLD, FRESH);
  await replace(FRESH);
  say(`\n${version} に切り替えました。次からは start.bat を開いてください。\n`);
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(LOGS, { recursive: true });
  say('\nMondaiTeX の更新\n');
  await onlyOne();
  const running = serverState();
  if (running && await callServer(running, 'api/ping')) throw new Stop('MondaiTeX が動いています。編集画面の右上の「終了」を押してから、もう一度 update.bat を開いてください。');
  if (S.interrupted(ROOT)) {
    await S.rollback(ROOT);
    say(`前回の更新が途中で止まっていたので、前の版（${S.versionOf(ROOT)}）に戻しました。教材と設定はそのままです。\n`);
  }

  const current = S.versionOf(ROOT);
  say(`  いまの版: ${current}`);
  let next;
  try {
    next = fromFolder(current) || fromGitHub(current);
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.error(`\n${e.message}`);
    process.exitCode = 1;
    return offerBack(current);
  }
  if (!next) {
    say('\nいまの版が最新です。');
    return offerBack(current);
  }
  say(`  新しい版: ${next.version}（${next.from}）`);
  aboutDocuments();
  if (!AUTO && await ask('Enter を押すと更新を始めます。やめるときは、この画面を閉じてください。') === null) return;
  const dir = next.prepare();
  if (!dir) throw new Stop('新しい版の zip を展開できませんでした。いまの版はそのままです。もう一度 update.bat を開いてください。');
  await replace(dir);
  say(`\n${S.versionOf(ROOT)} に更新しました。次からは start.bat を開いてください。\n前の版に戻したいときは、もう一度 update.bat を開いてください。\n`);
}

main().catch((e) => {
  console.error(e instanceof Stop ? `\n${e.message}\n` : e);
  process.exitCode = 1;
});
