'use strict';
// TeX Live をこのフォルダの中だけに入れる。途中で止まっても、もう一度実行すれば続きから進む。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { ROOT, TEXLIVE, TEXBIN, texEnv, texInputs } = require('./env.js');
const { pickEngine, jobTex } = require('../engine.js');

const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const CURL = path.join(SYS, 'curl.exe');
const TAR = path.join(SYS, 'tar.exe');
const WORK = path.join(ROOT, 'work', 'install');
const LOGS = path.join(ROOT, 'logs');
const MIRRORS = [
  'https://ftp.jaist.ac.jp/pub/CTAN/systems/texlive/tlnet',
  'https://ftp.yz.yamagata-u.ac.jp/pub/CTAN/systems/texlive/tlnet',
  'https://mirror.ctan.org/systems/texlive/tlnet',
];

class Stop extends Error {}
const say = (s) => console.log(s);
const exists = (p) => fs.existsSync(p);

function preflight() {
  if (!/^[A-Za-z]:[A-Za-z0-9_\-.\\]*$/.test(ROOT)) {
    throw new Stop(`フォルダの場所に、日本語や空白などTeXが苦手な文字が含まれています。\n  今の場所: ${ROOT}\n  C:\\MondaiTeX など、半角英数字だけの場所へフォルダごと移してください。`);
  }
  const here = ROOT.toLowerCase() + '\\';
  for (const k of ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer']) {
    const d = process.env[k];
    if (d && here.startsWith(path.resolve(d).toLowerCase() + '\\')) {
      throw new Stop(`OneDriveで同期されるフォルダの中です。数万個のファイルが同期されてしまうため、C:\\MondaiTeX などへ移してください。\n  今の場所: ${ROOT}`);
    }
  }
  if (Number(os.release().split('.')[0]) < 10) throw new Stop('Windows 10 か 11 が必要です。');
  if (process.env.PROCESSOR_ARCHITECTURE === 'ARM64' || process.env.PROCESSOR_ARCHITEW6432 === 'ARM64') {
    say('注意: ARM版のWindowsでの動作は未確認です。');
  }
  if (!exists(path.join(TEXBIN, 'uplatex.exe'))) {
    const s = fs.statfsSync(ROOT);
    if (s.bavail * s.bsize < 2 * 1024 ** 3) throw new Stop('空き容量が足りません。2GB以上空けてから、もう一度開いてください。');
  }
}

function proxyEnv() {
  const f = path.join(ROOT, 'config', 'proxy.txt');
  const url = exists(f) ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim() : '';
  return url ? { http_proxy: url, https_proxy: url, HTTPS_PROXY: url } : {};
}

function curl(args) {
  return spawnSync(CURL, ['-fsSL', '--retry', '3', '--connect-timeout', '15', ...args], {
    env: { ...process.env, ...proxyEnv() }, encoding: 'utf8', windowsHide: true,
  });
}

// 出力は画面と logs の両方へ。
function run(cmd, args, { log, env, cwd, onLine }) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(path.join(LOGS, log), { flags: 'a' });
    out.write(`\n=== ${new Date().toISOString()} ${path.basename(cmd)} ${args.join(' ')}\n`);
    const p = spawn(cmd, args, { env, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const take = (d) => {
      out.write(d);
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      if (onLine) lines.forEach(onLine);
    };
    p.stdout.on('data', take);
    p.stderr.on('data', take);
    p.on('error', (e) => { out.end(); reject(e); });
    p.on('close', (code) => { out.end(); resolve(code); });
  });
}

const progress = (line) => {
  const m = /\[(\d+)\/(\d+),[^\]]*\]:? (?:install: )?([\w.-]+)/.exec(line);
  if (m) process.stdout.write(`\r  ${m[1]}/${m[2]} ${m[3]}`.padEnd(70).slice(0, 70));
};

function perlEnv() {
  const env = texEnv(proxyEnv());
  for (const k of Object.keys(env)) if (/^PERL/i.test(k)) delete env[k];
  return env;
}

function pickMirror() {
  for (const m of MIRRORS) {
    const r = curl(['--max-time', '40', `${m}/install-tl.zip.sha512`]);
    if (r.status === 0) return { mirror: m, sha: r.stdout.trim().split(/\s+/)[0].toLowerCase() };
  }
  throw new Stop('TeXの配布サーバーにつながりませんでした。\n  ・ネット接続を確かめて、もう一度 install.bat を開く\n  ・プロキシが必要なら config\\proxy.txt に http://サーバー名:ポート と1行で書く\n  ・配布用のTeX zip（mondaitex-texlive….zip）をこのフォルダに置いて、もう一度開く');
}

function bundledZip() {
  const f = fs.readdirSync(ROOT).filter((n) => /^mondaitex-texlive.*\.zip$/i.test(n)).sort().pop();
  return f && path.join(ROOT, f);
}

const baseReady = () => exists(path.join(TEXLIVE, 'tlpkg', 'texlive.tlpdb')) && exists(path.join(TEXBIN, 'tlmgr.bat'));

async function installBase(src) {
  say('TeX Live の土台を入れています...');
  fs.mkdirSync(WORK, { recursive: true });
  const zip = path.join(WORK, 'install-tl.zip');
  const r = curl(['-o', zip, `${src.mirror}/install-tl.zip`]);
  if (r.status !== 0) throw new Stop(`ダウンロードに失敗しました。もう一度 install.bat を開いてください。\n${r.stderr}`);
  const got = crypto.createHash('sha512').update(fs.readFileSync(zip)).digest('hex');
  if (got !== src.sha) throw new Stop('ダウンロードしたファイルが壊れています。もう一度 install.bat を開いてください。');
  if (spawnSync(TAR, ['-xf', zip, '-C', WORK]).status !== 0) throw new Stop('TeXのインストーラーを展開できませんでした。');
  const dir = fs.readdirSync(WORK).filter((n) => /^install-tl-\d+$/.test(n)).sort().pop();
  const itl = path.join(WORK, dir);
  const profile = path.join(WORK, 'texlive.profile');
  const t = TEXLIVE.replace(/\\/g, '/');
  fs.writeFileSync(profile, [
    'selected_scheme scheme-infraonly',
    `TEXDIR ${t}`,
    `TEXMFLOCAL ${t}/texmf-local`,
    `TEXMFSYSCONFIG ${t}/texmf-config`,
    `TEXMFSYSVAR ${t}/texmf-var`,
    `TEXMFHOME ${t}/texmf-local`,
    `TEXMFCONFIG ${t}/texmf-config`,
    `TEXMFVAR ${t}/texmf-var`,
    'instopt_portable 1',
    'instopt_adjustpath 0',
    'instopt_letter 0',
    'tlpdbopt_autobackup 0',
    'tlpdbopt_install_docfiles 0',
    'tlpdbopt_install_srcfiles 0',
    'tlpdbopt_desktop_integration 0',
    'tlpdbopt_file_assocs 0',
    'tlpdbopt_w32_multi_user 0',
    '',
  ].join('\n'));
  const env = perlEnv();
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  env[pathKey] = `${path.join(itl, 'tlpkg', 'tlperl', 'bin')};${env[pathKey]}`;
  env.PERL5LIB = path.join(itl, 'tlpkg', 'tlperl', 'lib');
  const code = await run(path.join(itl, 'tlpkg', 'tlperl', 'bin', 'perl.exe'),
    [path.join(itl, 'install-tl'), '-no-gui', '-portable', '-profile', profile, '-repository', src.mirror],
    { log: 'install-tl.log', env, cwd: WORK, onLine: progress });
  say('');
  if (code !== 0 || !baseReady()) throw new Stop('TeX Live の土台の導入に失敗しました。もう一度 install.bat を開いてください。詳しい記録: logs\\install-tl.log');
}

function tlmgr(args) {
  // cmd.exe 経由で .bat を動かす。引数は固定の語とミラーURLだけ（利用者の入力は渡さない）。
  return run(path.join(SYS, 'cmd.exe'), ['/d', '/c', 'tlmgr.bat', ...args],
    { log: 'tlmgr.log', env: perlEnv(), cwd: TEXBIN, onLine: progress });
}

function wantedPackages() {
  return fs.readFileSync(path.join(__dirname, 'packages.txt'), 'utf8')
    .split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
}

function missingPackages() {
  const have = new Set();
  for (const m of fs.readFileSync(path.join(TEXLIVE, 'tlpkg', 'texlive.tlpdb'), 'utf8').matchAll(/^name (\S+)\r?$/gm)) have.add(m[1]);
  return wantedPackages().filter((p) => !have.has(p));
}

// 同梱のテンプレートをすべて、問題版と解答版の両方で組んでみる。足りないパッケージもここで見つかる。
// 最後に、古い書き方の見本（furui.tex）を pLaTeX で組む。
async function smokeTest() {
  const dir = path.join(ROOT, 'work', 'smoke');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tpl = path.join(ROOT, 'app', 'templates');
  const env = texEnv({ TEXINPUTS: texInputs() });
  const list = JSON.parse(fs.readFileSync(path.join(tpl, 'templates.json'), 'utf8')).map(({ id }) => [id, tpl, ['mondai', 'kaitou']]);
  for (const [id, from, variants] of [...list, ['furui', __dirname, ['mondai']]]) {
    const text = fs.readFileSync(path.join(from, `${id}.tex`), 'utf8');
    fs.writeFileSync(path.join(dir, `${id}.tex`), text);
    const engine = pickEngine(text);
    for (const variant of variants) {
      const job = `${id}-${variant}`;
      fs.writeFileSync(path.join(dir, `${job}.tex`), jobTex({ variant, engine, text, file: `${id}.tex` }));
      const a = await run(path.join(TEXBIN, `${engine}.exe`), ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', '-kanji=utf8', `${job}.tex`], { log: 'smoke.log', env, cwd: dir });
      if (a !== 0) return false;
      const b = await run(path.join(TEXBIN, 'dvipdfmx.exe'), ['-q', `${job}.dvi`], { log: 'smoke.log', env, cwd: dir });
      if (b !== 0 || !exists(path.join(dir, `${job}.pdf`))) return false;
    }
  }
  return true;
}

async function main() {
  fs.mkdirSync(LOGS, { recursive: true });
  for (const d of ['documents', 'config']) fs.mkdirSync(path.join(ROOT, d), { recursive: true });
  say('\nMondaiTeX の導入\n');
  preflight();
  const t0 = Date.now();

  const zip = !exists(path.join(TEXBIN, 'uplatex.exe')) && bundledZip();
  if (zip) {
    say(`配布用のTeX（${path.basename(zip)}）を展開しています。数分かかります...`);
    if (spawnSync(TAR, ['-xf', zip, '-C', ROOT], { stdio: 'inherit' }).status !== 0) throw new Stop('展開に失敗しました。zipが壊れていないか確かめてください。');
  }

  if (!baseReady() || missingPackages().length) {
    if (baseReady() && missingPackages().length <= 30) say('足りないパッケージを追加します。ふつうは1〜2分で終わります。この画面は閉じないでください。');
    else say('TeXをダウンロードします。回線によって10〜30分ほどかかります。この画面は閉じないでください。');
    say('（途中で止まっても、もう一度 install.bat を開けば続きから進みます）\n');
    const src = pickMirror();
    say(`配布サーバー: ${src.mirror}`);
    if (!baseReady()) await installBase(src);
    const need = missingPackages();
    if (need.length) {
      say('日本語と数学のパッケージを入れています...');
      const code = await tlmgr(['--repository', src.mirror, 'install', ...need]);
      say('');
      if (code !== 0 || missingPackages().length) throw new Stop('一部のパッケージを入れられませんでした。もう一度 install.bat を開くと続きから進みます。詳しい記録: logs\\tlmgr.log');
    }
  }

  say('動作を確かめています...');
  if (!(await smokeTest())) {
    // 途中で止まって準備（ls-R・フォーマット・フォントの対応表）が抜けた場合の作り直し。
    say('準備ファイルを作り直しています...');
    const opt = { log: 'repair.log', env: perlEnv(), cwd: TEXBIN };
    await run(path.join(TEXBIN, 'mktexlsr.exe'), [], opt);
    await run(path.join(TEXBIN, 'updmap-sys.exe'), [], opt);
    for (const f of ['uplatex', 'platex']) await run(path.join(TEXBIN, 'fmtutil-sys.exe'), ['--byfmt', f], opt);
    if (!(await smokeTest())) throw new Stop('試しの組版に失敗しました。logs\\smoke.log を添えて相談してください。');
  }
  fs.rmSync(WORK, { recursive: true, force: true });
  say(`\n完了しました（${Math.round((Date.now() - t0) / 1000)}秒）。次からは start.bat を開いてください。\n`);
}

main().catch((e) => {
  console.error(e instanceof Stop ? `\n${e.message}\n` : e);
  process.exitCode = 1;
});
