'use strict';
// install.js と update.js が共に使うもの。
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');
const { spawn, spawnSync } = require('node:child_process');
const { ROOT } = require('./env.js');

const SYS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const TAR = path.join(SYS, 'tar.exe');
const LOGS = path.join(ROOT, 'logs');

class Stop extends Error {} // 先生に見せる説明つきの中断
const say = (s) => console.log(s);

// 黒い画面で聞く。画面を閉じられたら null
async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise((resolve) => rl.once('close', () => resolve(null)));
  const answer = await Promise.race([rl.question(question), closed]);
  rl.close();
  return answer;
}
const yes = (answer) => (answer || '').normalize('NFKC').trim() === '1';

function proxyEnv() {
  const f = path.join(ROOT, 'config', 'proxy.txt');
  const url = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim() : '';
  return url ? { http_proxy: url, https_proxy: url, HTTPS_PROXY: url } : {};
}

function curl(args) {
  return spawnSync(path.join(SYS, 'curl.exe'), ['-fsSL', '--retry', '3', '--connect-timeout', '15', ...args], {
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
module.exports = { SYS, TAR, LOGS, Stop, say, ask, yes, proxyEnv, curl, run };
