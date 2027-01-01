// 編集とPDFの並べ方を決める（画面に依存しない部分）。
export const DEFAULT_SPLIT = { side: 0.5, stack: 0.4 }; // 編集側の割合

// まだ並べ方を選んでいない教材で、最初のページの向きから決める
export const autoMode = (width, height) => (width > height ? 'stack' : 'side');

// 境目を pos（編集側の端からの画素）に動かしたときの割合。どちらも min 画素より小さくしない。
export function splitAt(pos, total, min) {
  if (total <= min * 2) return 0.5;
  return Math.min(Math.max(pos, min), total - min) / total;
}
