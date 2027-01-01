'use strict';
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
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
module.exports = { ROOT, TEXLIVE, TEXBIN, texEnv };
