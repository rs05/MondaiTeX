// PDF.js の共通の使い方と、窓の中に出す小さな見本。
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.mjs';
// PDF を読む係（worker）は立ち上げに時間がかかるので、1つを使い回す。読めなかったときだけ、次から新しくする
let worker = null;
export function openPdf(base64) {
  if (!worker || worker.destroyed) worker = new pdfjs.PDFWorker();
  const mine = worker;
  const task = pdfjs.getDocument({ data: bytes(base64), worker: mine, isEvalSupported: false, cMapUrl: '/cmaps/', cMapPacked: true });
  task.promise.catch(() => mine.destroy());
  return task;
}
function bytes(base64) {
  const s = atob(base64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); // Uint8Array.from は、画像入りの大きなPDFだと遅い
  return out;
}

// 1ページ目を、まわりの余白を切り取った canvas にする。scale は実物に対する大きさ
export const picture = async (base64, scale) => (await pictures(base64, scale, 1))[0];
// ページごとの canvas
export async function pictures(base64, scale = 1.25, most = Infinity) {
  const task = openPdf(base64);
  const pdf = await task.promise;
  try {
    const list = [];
    for (let n = 1; n <= Math.min(most, pdf.numPages); n++) list.push(await trimmed(await pdf.getPage(n), scale));
    return list;
  } finally {
    await task.destroy();
  }
}
async function trimmed(page, scale) {
  const ratio = window.devicePixelRatio || 1;
  const viewport = page.getViewport({ scale: scale * ratio * 96 / 72 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  await page.render({ canvas, viewport }).promise;
  const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
  let [left, top, right, bottom] = [canvas.width, canvas.height, 0, 0];
  for (let y = 0, i = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++, i += 4) {
      if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  const pad = Math.round(10 * ratio);
  const out = document.createElement('canvas');
  if (right < left) return out; // 真っ白
  out.width = right - left + 1 + 2 * pad;
  out.height = bottom - top + 1 + 2 * pad;
  const o = out.getContext('2d');
  o.fillStyle = '#fff';
  o.fillRect(0, 0, out.width, out.height);
  o.drawImage(canvas, left, top, right - left + 1, bottom - top + 1, pad, pad, right - left + 1, bottom - top + 1);
  out.style.width = `${out.width / ratio}px`;
  return out;
}
