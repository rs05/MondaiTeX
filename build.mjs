// 画面側（src/）を app/public/ の1ファイルにまとめる。開発者だけが使う。
import { build } from 'esbuild';
import { copyFile, cp } from 'node:fs/promises';
await build({
  entryPoints: ['src/app.js'], outfile: 'app/public/app.js',
  bundle: true, minify: true, format: 'esm', target: ['chrome109', 'firefox115'], legalComments: 'eof', charset: 'utf8',
});
await copyFile('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'app/public/pdf.worker.mjs');
// 日本語フォントの文字対応表。これがないとプレビューの日本語が消える。
await cp('node_modules/pdfjs-dist/cmaps', 'app/public/cmaps', { recursive: true });
