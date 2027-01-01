// 印刷の用紙と、拡大・縮小。画面（src/）とサーバーの両方で使う。長さの単位は PDF の pt（1/72インチ）。
export const PAPERS = { A3: [297, 420], B4: [257, 364], A4: [210, 297], B5: [182, 257] }; // mm。B は日本の規格（JIS）
const pt = (mm) => mm / 25.4 * 72;

// 用紙の名前。ふつうの大きさでなければ null
export function paperOf(w, h) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  return Object.keys(PAPERS).find((k) => Math.abs(pt(PAPERS[k][0]) - a) < 4 && Math.abs(pt(PAPERS[k][1]) - b) < 4) || null;
}
// w×h のページを paper に合わせる。向きは元のまま、縦横の比を変えずに中央に置く。変えなくてよければ null
export function fitTo(w, h, paper) {
  if (!Object.hasOwn(PAPERS, paper) || paperOf(w, h) === paper) return null;
  const [a, b] = PAPERS[paper].map(pt);
  const [W, H] = w > h ? [b, a] : [a, b];
  return { W, H, scale: Math.min(W / w, H / h) };
}
// できたPDF（file）を貼りつけて、大きさを変えるための TeX の原稿
export function scaleTex({ file, pages, w, h, fit: { W, H, scale } }) {
  const bp = (n) => `${n.toFixed(3)}bp`;
  const page = (n) => `\\shipout\\vbox to ${bp(H)}{\\special{papersize=${bp(W)},${bp(H)}}\\vskip ${bp((H + h * scale) / 2)}`
    + `\\hbox to ${bp(W)}{\\kern ${bp((W - w * scale) / 2)}\\special{pdf:image width ${bp(w * scale)} height ${bp(h * scale)} page ${n} (${file})}\\hss}\\vss}`;
  return ['\\documentclass{minimal}', '\\hoffset=-1in \\voffset=-1in', '\\begin{document}', ...Array.from({ length: pages }, (_, i) => page(i + 1)), '\\end{document}', ''].join('\n');
}
