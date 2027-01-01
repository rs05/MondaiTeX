// 画面側（src/）を app/public/ の1ファイルにまとめる。開発者だけが使う。
import { build } from 'esbuild';
import { copyFile, cp, readFile, writeFile } from 'node:fs/promises';

const { metafile } = await build({
  entryPoints: ['src/app.js'], outfile: 'app/public/app.js', metafile: true,
  bundle: true, minify: true, format: 'esm', target: ['chrome109', 'firefox115'], legalComments: 'eof', charset: 'utf8',
});
const PDFJS = 'node_modules/pdfjs-dist';
await copyFile(`${PDFJS}/legacy/build/pdf.worker.min.mjs`, 'app/public/pdf.worker.mjs');
// 日本語フォントの文字対応表。これがないとプレビューの日本語が消える。
await cp(`${PDFJS}/cmaps`, 'app/public/cmaps', { recursive: true });

// 実際に同梱したライブラリから THIRD-PARTY-NOTICES.txt を作る。同じ文面のものは1つにまとめる。
const names = new Set(Object.keys(metafile.inputs)
  .map((f) => /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter(Boolean));
const groups = new Map();
const add = async (title, file) => {
  const text = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n').trim();
  groups.set(text, [...(groups.get(text) || []), title]);
};
for (const n of [...names].sort()) {
  const { version, license } = JSON.parse(await readFile(`node_modules/${n}/package.json`, 'utf8'));
  await add(`${n} ${version} (${license})`, `node_modules/${n}/LICENSE`);
}
// PDF.js の中にさらに含まれているもの。
const coreJs = /core-js\/blob\/v([\d.]+)\/LICENSE/.exec(await readFile(`${PDFJS}/legacy/build/pdf.worker.mjs`, 'utf8'))?.[1];
await add(`core-js ${coreJs} (MIT), included in PDF.js`, 'licenses/core-js.txt');
await add('Adobe CMap resources (BSD-3-Clause), app/public/cmaps', `${PDFJS}/cmaps/LICENSE`);
for (const n of ['OPENJPEG', 'JBIG2', 'QCMS']) {
  await add(`${n} (included in PDF.js)`, `${PDFJS}/wasm/LICENSE_${n}`);
  await add(`PDF.js ${n} bindings (included in PDF.js)`, `${PDFJS}/wasm/LICENSE_PDFJS_${n}`);
}
const rule = '='.repeat(78);
await writeFile('THIRD-PARTY-NOTICES.txt', [
  'MondaiTeX に同梱している第三者のソフトウェアと、そのライセンスです。\nTeX Live と Node.js は同梱せず、install.bat が配布元から取得します。それぞれのライセンスに従います。\n',
  ...[...groups].map(([text, titles]) => `${rule}\n${titles.join('\n')}\n${rule}\n\n${text}\n`),
].join('\n'));
