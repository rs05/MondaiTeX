'use strict';
// 一時フォルダで本物のサーバーを動かして、APIを確かめるための道具（TeX は使わない）。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mondaitex-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

async function startServer(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mondaitex-'));
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'app', 'server.js')], { env: { ...process.env, MONDAITEX_ROOT: root, MONDAITEX_NO_BROWSER: '1' }, windowsHide: true });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  const ended = new Promise((r) => { p.on('close', r); });
  let m;
  for (let i = 0; i < 200 && !(m = /(http:\/\/127\.0\.0\.1:\d+)\/\?token=(\w+)/.exec(out)); i++) await new Promise((r) => setTimeout(r, 50));
  if (!m) throw new Error(`サーバーが起動しません\n${out}`);
  const [, origin, token] = m;
  const call = async (method, route, body, headers = { 'X-MondaiTeX-Token': token }) => {
    const r = await fetch(`${origin}/api/${route}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  t.after(async () => {
    await call('POST', 'quit').catch(() => {});
    await ended;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const docs = path.join(root, 'documents');
  return {
    root, docs, origin, token, call, doc: (n) => encodeURIComponent(n),
    put: (f, text) => { const file = path.join(docs, f); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); },
    read: (f) => fs.readFileSync(path.join(docs, f), 'utf8'),
    has: (f) => fs.existsSync(path.join(docs, f)),
  };
}
module.exports = { tempDir, startServer };
