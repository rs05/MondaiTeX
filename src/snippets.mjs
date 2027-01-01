import { hasPackage } from './insert.mjs';

// 入力ボタンと補完の共通の一覧。«…» は Tab で順に移れる場所（中は初めの文字）。
// kind: math 数式（外なら $ $ で囲む） / text そのまま / block 行を分けて入れる
// needs: 読み込まれていなければ足すパッケージ。mondaitex は足さず、使っている教材でだけ出す
// «…» の中に波かっこは書けない。follow: 数式の中で、文字のすぐうしろに入れるときの形
// wrap: 選んだ行をまるごと囲む。plain: 打ち終えたら候補を出さない
// fill: 選択した文字を最初の «…» に入れる
const math = (label, detail, body, more) => ({ label, detail, body, kind: 'math', fill: true, ...more });
const sym = (label, detail, needs) => ({ label, detail, body: label, kind: 'math', plain: true, needs });
const text = (label, detail, body, more) => ({ label, detail, body, kind: 'text', fill: true, ...more });
const block = (label, detail, body, more) => ({ label, detail, body, kind: 'block', ...more });
const M = ['mondaitex'];
const AMS = ['amsmath'];
const SYM = ['amssymb'];

export const SNIPPETS = [
  math('\\dfrac', '分数（大きめ）', '\\dfrac{«分子»}{«分母»}', { button: '分数', needs: AMS }),
  math('\\sqrt', '平方根', '\\sqrt{«x»}', { button: 'ルート' }),
  math('^{}', '累乗・指数', '«x»^{«2»}', { button: '累乗', only: 'button', follow: '^{«2»}' }),
  math('_{}', '添字', '«a»_{«n»}', { button: '添字', only: 'button', follow: '_{«n»}' }),
  math('\\overrightarrow', 'ベクトル', '\\overrightarrow{\\mathrm{«AB»}}', { button: 'ベクトル' }),
  math('\\begin{cases}', '連立方程式', '\\begin{cases}\n\t«2x+y=5» \\\\\n\t«x-y=1»\n\\end{cases}', { button: '連立方程式', needs: AMS }),
  math('\\begin{cases} 場合分け', '場合分け', '\\begin{cases}\n\t«x» & («x \\geqq 0») \\\\\n\t«-x» & («x < 0»)\n\\end{cases}', { button: '場合分け', needs: [...AMS, ...SYM] }),
  math('\\int', '積分', '\\displaystyle\\int_{«a»}^{«b»} «f(x)»\\,dx', { button: '積分', fill: false }),
  math('\\sum', '総和', '\\displaystyle\\sum_{«k=1»}^{«n»} «a_k»', { button: 'Σ', fill: false }),

  block('\\daimon', '大問', '\\daimon «問題文»', { button: '大問', needs: M }),
  block('\\begin{shoumon}', '小問', '\\begin{shoumon}\n\t\\item «問題文»\n\t\\item «問題文»\n\\end{shoumon}', { button: '小問', needs: M }),
  block('\\begin{kaitou}', '解答（解答版でだけ印刷）', '\\begin{kaitou}\n\t«解答»\n\\end{kaitou}', { button: '解答', needs: M, wrap: true }),
  text('\\kotae', '空欄（解答版では答えが入る）', '\\kotae{«答え»}', { button: '空欄', needs: M }),
  text('\\haiten', '配点', '\\haiten{«5»}', { button: '配点', needs: M, fill: false }),
  block('\\begin{tabular}', '表', '\\begin{center}\n\t\\begin{tabular}{|c|c|c|}\n\t\t\\hline\n\t\t«$x$» & «1» & «2» \\\\ \\hline\n\t\t«$y$» & «3» & «4» \\\\ \\hline\n\t\\end{tabular}\n\\end{center}', { button: '表' }),
  block('\\begin{tikzpicture}', 'グラフ', '\\begin{center}\n\t\\begin{tikzpicture}[scale=.8]\n\t\t\\draw[->] (-3,0) -- (3,0) node[right] {$x$};\n\t\t\\draw[->] (0,-1) -- (0,5) node[above] {$y$};\n\t\t\\draw (0,0) node[below left] {O};\n\t\t\\draw[thick,domain=«-2.1»:«2.1»,samples=50] plot (\\x,{«\\x*\\x»});\n\t\\end{tikzpicture}\n\\end{center}', { button: 'グラフ', needs: ['tikz'] }),

  block('\\kaitouran', '書き込み用の余白', '\\kaitouran{«4cm»}', { needs: M }),
  block('\\kaitouwaku', '番号つきの解答欄', '\\kaitouwaku{«(1)»}{«2cm»}{«答え»}', { needs: M }),
  block('\\midashi', '見出し', '\\midashi{«見出し»}', { needs: M }),
  { ...block('\\kimeiran', '年・組・番・氏名の欄', '\\kimeiran', { needs: M }), plain: true },
  { ...text('\\haitengoukei', '配点の合計', '\\haitengoukei', { needs: M }), plain: true },
  { ...text('\\item', '項目', '\\item'), plain: true },
  text('\\textbf', '太字', '\\textbf{«文字»}'),
  text('\\underline', '下線', '\\underline{«文字»}'),
  block('\\begin{enumerate}', '番号つきの箇条書き', '\\begin{enumerate}\n\t\\item «項目»\n\t\\item «項目»\n\\end{enumerate}'),
  block('\\begin{itemize}', '箇条書き', '\\begin{itemize}\n\t\\item «項目»\n\t\\item «項目»\n\\end{itemize}'),
  block('\\begin{center}', '中央ぞろえ', '\\begin{center}\n\t«文字»\n\\end{center}', { wrap: true }),
  block('\\begin{multicols}', '段組み', '\\begin{multicols}{«2»}\n\t«文字»\n\\end{multicols}', { needs: ['multicol'] }),
  block('\\begin{align*}', '式を=でそろえる', '\\begin{align*}\n\t«y» &= «x^2+2x+1» \\\\\n\t&= «(x+1)^2»\n\\end{align*}', { needs: AMS }),
  block('\\vspace', '縦の余白', '\\vspace{«1cm»}'),
  { ...block('\\newpage', '改ページ', '\\newpage'), plain: true },

  math('\\frac', '分数', '\\frac{«分子»}{«分母»}'),
  math('\\sqrt[n]', 'n乗根', '\\sqrt[«3»]{«x»}', { fill: false }),
  math('\\vec', '1文字のベクトル', '\\vec{«a»}'),
  math('\\overline', '上線（線分・補集合・平均）', '\\overline{«x»}'),
  math('\\mathrm', '立体（点の名前など）', '\\mathrm{«A»}'),
  math('\\text', '数式の中の文字', '\\text{«文字»}', { needs: AMS }),
  math('\\left(', '大きいかっこ', '\\left( «x» \\right)'),
  math('\\left|', '絶対値', '\\left| «x» \\right|'),
  math('\\lim', '極限', '\\displaystyle\\lim_{«x \\to 0»} «f(x)»', { fill: false }),
  math('\\log', '対数', '\\log_{«2»} «x»', { fill: false }),
  math('\\begin{pmatrix}', '成分・行列', '\\begin{pmatrix} «a» \\\\ «b» \\end{pmatrix}', { needs: AMS, fill: false }),
  sym('\\sin', 'サイン'), sym('\\cos', 'コサイン'), sym('\\tan', 'タンジェント'),
  sym('\\alpha', 'α'), sym('\\beta', 'β'), sym('\\gamma', 'γ'), sym('\\delta', 'δ'), sym('\\Delta', 'Δ'),
  sym('\\theta', 'θ'), sym('\\lambda', 'λ'), sym('\\mu', 'μ'), sym('\\pi', 'π'), sym('\\sigma', 'σ'),
  sym('\\phi', 'φ'), sym('\\varphi', 'φ（筆記体）'), sym('\\omega', 'ω'), sym('\\Omega', 'Ω'),
  sym('\\times', '×'), sym('\\div', '÷'), sym('\\pm', '±'), sym('\\mp', '∓'), sym('\\cdot', '・（かける）'), sym('\\cdots', '…（中央）'),
  sym('\\neq', '≠'), sym('\\leqq', '≦', SYM), sym('\\geqq', '≧', SYM), sym('\\fallingdotseq', '≒', SYM),
  sym('\\equiv', '≡'), sym('\\backsim', '∽（相似）', SYM), sym('\\propto', '∝（比例）'),
  sym('\\infty', '∞'), sym('\\to', '→'), sym('\\Rightarrow', '⇒'), sym('\\Leftrightarrow', '⇔'),
  sym('\\therefore', '∴', SYM), sym('\\because', '∵', SYM),
  sym('\\triangle', '△'), sym('\\angle', '∠'), sym('\\circ', '°に使う丸（60^\\circ）'), sym('\\perp', '⊥'), sym('\\parallel', '∥'),
  sym('\\in', '∈'), sym('\\notin', '∉'), sym('\\subset', '⊂'), sym('\\cap', '∩'), sym('\\cup', '∪'), sym('\\emptyset', '∅'),
  sym('\\prime', '′'), sym('\\displaystyle', '分数や総和を大きく組む'),
];

// 補完。\ から後ろの打ちかけに合うものを出す。insert(view, item, {from, to}, {inline}, completion) で入れる。
const TYPED = /\\(?:begin\{[a-zA-Z]*\*?|[a-zA-Z]*)$/;
const LISTED = SNIPPETS.filter((s) => s.only !== 'button');
// 打ち終えた命令では候補を閉じ、Enter がそのまま改行になるようにする。続きのある命令（\in と \int）では出したままにする。
const finished = (typed) => LISTED.some((s) => s.plain && s.label === typed) && !LISTED.some((s) => s.label !== typed && s.label.startsWith(typed));

export function complete(ctx, insert) {
  const m = ctx.matchBefore(TYPED);
  if (!m || finished(m.text)) return null;
  const before = ctx.state.sliceDoc(ctx.state.doc.lineAt(m.from).from, m.from);
  if (/(^|[^\\])%/.test(before) || /(^|[^\\])(\\\\)*\\$/.test(before)) return null; // コメントの中と、改行の \\
  const own = hasPackage(ctx.state.doc.toString(), 'mondaitex');
  return {
    from: m.from,
    validFor: (typed) => /^\\(?:begin\{[a-zA-Z]*\*?|[a-zA-Z]*)$/.test(typed) && !finished(typed),
    options: LISTED.filter((s) => own || !(s.needs || []).includes('mondaitex')).map((s) => ({
      label: s.label, detail: s.detail, type: s.kind === 'math' ? 'function' : 'keyword',
      apply: (view, completion, from, to) => {
        // { を打つと } も自動で入るので、それごと置きかえる
        const end = s.label.includes('{') && view.state.sliceDoc(to, to + 1) === '}' ? to + 1 : to;
        insert(view, s, { from, to: end }, { inline: true }, completion);
      },
    })),
  };
}
