// エディタの色分け。もとの色分けは、数式の中の日本語やピリオドなど知らない文字をすべて誤り（赤）にする。
// 正しい原稿が赤くなるので、赤は相手のない } と ] だけにする。本当の誤りは、組版の結果で行に印を出す。
import { stex } from '@codemirror/legacy-modes/mode/stex';

export const latexMode = {
  ...stex,
  token(stream, state) {
    const style = stex.token(stream, state);
    return style === 'error' && !/^[}\]]$/.test(stream.current()) ? null : style;
  },
};
