'use strict';
const path = require('node:path');
// 更新が途中で止まったときは、控えに移した前の版の update.js が動く。その場合だけ場所を外から渡す。
const ROOT = path.resolve(process.env.MONDAITEX_ROOT || path.join(__dirname, '..', '..'));
const TEXLIVE = path.join(ROOT, 'texlive');
const TEXBIN = path.join(TEXLIVE, 'bin', 'windows');

// 先生のPCに別のTeXが入っていても混ざらないよう、TeX関係の環境変数を外して自前のものだけを見る。
function texEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(TEX|BIBINPUTS|BSTINPUTS|DVIPDFMX|MKTEX|openout_any|openin_any|shell_escape)/i.test(k)) continue;
    env[k] = v;
  }
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const others = (env[pathKey] || '').split(';').filter((d) => d && !/texlive|miktex/i.test(d));
  env[pathKey] = [TEXBIN, ...others].join(';');
  return { ...env, max_print_line: '10000', ...extra };
}
// TeX がファイルを探す順。アプリの .sty、先生の documents、そのあとに TeX Live。
// app/tex-compat は TeX Live にない古い .sty の代わりなので、先生が本物を持っていればそちらを使う。
function texInputs(docs) {
  const slash = (...p) => path.join(...p).replace(/\\/g, '/');
  return ['.', `${slash(ROOT, 'app', 'tex')}//`, docs && slash(docs), `${slash(ROOT, 'app', 'tex-compat')}//`, ''].filter((p) => p !== undefined).join(';');
}
module.exports = { ROOT, TEXLIVE, TEXBIN, texEnv, texInputs };
