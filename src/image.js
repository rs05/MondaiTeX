// 貼り付け・ドロップされた画像を、TeXで使える PNG・JPEG・PDF に整える。変換はブラウザの中だけで行う。
const MAX_SIDE = 2400; // 用紙の幅いっぱいでも約300dpi

export class ImageError extends Error {}

const blobOf = (canvas, type) => new Promise((resolve, reject) => {
  canvas.toBlob((b) => (b ? resolve(b) : reject(new ImageError('画像を変換できませんでした。'))), type, 0.92);
});

function isOpaque(ctx, w, h) {
  for (let y = 0; y < h; y += 256) {
    const d = ctx.getImageData(0, y, w, Math.min(256, h - y)).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return false;
  }
  return true;
}

export async function prepareImage(file) {
  const ext = (/\.(\w+)$/.exec(file.name || '') || [])[1]?.toLowerCase() || '';
  if (file.type === 'application/pdf' || ext === 'pdf') return file;
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const heic = /hei[cf]/.test(file.type + ext);
    throw new ImageError(heic
      ? 'HEIC 形式の写真は読み込めません。写真アプリなどで JPEG に書き出してから入れてください。'
      : `「${file.name || 'このファイル'}」は画像として読み込めません。PNG・JPEG・PDF にしてから入れてください。`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  if (file.type === 'image/png' && scale === 1) { bmp.close(); return file; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  // JPEG も描き直す。TeX はスマホ写真の向きの情報を見ないので、向きを画素に反映しておく。撮影場所などの情報も消える。
  const photo = file.type === 'image/jpeg' || (/webp|hei[cf]|avif/.test(file.type) && isOpaque(ctx, canvas.width, canvas.height));
  return blobOf(canvas, photo ? 'image/jpeg' : 'image/png');
}
