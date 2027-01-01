// 原稿の一部を、一覧に出す短い文にする。数式の記号を少しだけ読みやすくする。
export const readable = (s, max = 70) => s.replace(/\$([^$]*)\$/g, (all, m) => m)
  .replace(/\\(?:displaystyle|dfrac|frac|mathrm|left|right|,|;|!)/g, (c) => ({ '\\dfrac': '分数', '\\frac': '分数' }[c] || ''))
  .replace(/\{(.?)\}/gu, '$1').replace(/\s+/g, ' ').trim().slice(0, max);
