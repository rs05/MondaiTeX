// サーバーが作った対応表（app/synctex.js）を使って、PDFの位置と原稿の行を行き来する。
const [X, Y, W, H, LINE, LEAVES] = [0, 1, 2, 3, 4, 5];

export function lineAt(pages, page, x, y) {
  let best = null;
  let bestKey = [Infinity, Infinity];
  for (const b of pages[page] || []) {
    const ox = Math.max(b[X] - x, 0, x - b[X] - b[W]);
    const oy = Math.max(b[Y] - y, 0, y - b[Y] - b[H]);
    const key = [Math.hypot(ox, oy), b[W] * b[H]]; // 近いもの、同じなら小さい箱
    if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) { best = b; bestKey = key; }
  }
  if (!best) return null;
  let line = best[LINE];
  let dist = Infinity;
  for (let i = 0; i < best[LEAVES].length; i += 2) {
    const d = Math.abs(best[LEAVES][i + 1] - x);
    if (d < dist) { dist = d; line = best[LEAVES][i]; }
  }
  return line;
}

// 行に対応する場所。ちょうどの行がなければ（空行や命令だけの行）近い行で探す。
export function placeOf(pages, line) {
  let best = null;
  pages.forEach((boxes, page) => {
    for (const b of boxes) {
      const lines = b[LEAVES].length ? b[LEAVES].filter((_, i) => i % 2 === 0) : [b[LINE]];
      let gap = Infinity;
      for (const l of lines) gap = Math.min(gap, l >= line ? l - line : (line - l) + 0.5);
      const better = !best || gap < best.gap || (gap === best.gap && page === best.page
        && (b[Y] < best.y - 1 || (Math.abs(b[Y] - best.y) <= 1 && b[W] > best.w)));
      if (better) best = { page, gap, x: b[X], y: b[Y], w: b[W], h: b[H] };
    }
  });
  return best;
}

// 押した場所の文字。items は [文字列, x, 上端y, 幅, 高さ] の並び（PDFのpt）
export function textAt(items, x, y) {
  for (const [str, ix, iy, w, h] of items || []) {
    if (x < ix || x > ix + w || y < iy || y > iy + h) continue;
    return { str, at: Math.min(str.length - 1, Math.floor((x - ix) / w * str.length)) };
  }
  return null;
}

// 和文の行は SyncTeX に細かい記録が残らず、段落の終わりの行になりやすい。
// 押した文字を含む語を近くの行から探して直す。見つからなければ、中身のある行まで戻る。
export function refineLine(lines, guess, hit) {
  const g = Math.max(1, Math.min(guess, lines.length));
  const from = Math.max(1, g - 30);
  const to = Math.min(lines.length, g + 5);
  const cost = (l) => (l <= g ? g - l : (l - g) * 2);
  for (let n = hit ? Math.min(12, hit.str.length) : 0; n >= 2; n--) {
    let best = null;
    for (let s = Math.max(0, hit.at - n + 1); s <= hit.at && s + n <= hit.str.length; s++) {
      const part = hit.str.slice(s, s + n);
      if (part.trim().length < 2) continue;
      for (let l = from; l <= to; l++) {
        if (lines[l - 1].includes(part) && (best === null || cost(l) < cost(best))) best = l;
      }
    }
    if (best !== null) return best;
  }
  let l = g;
  while (l > 1 && /^\s*(%.*|\\end\{.*)?$/.test(lines[l - 1])) l--;
  return l;
}
