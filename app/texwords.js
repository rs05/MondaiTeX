'use strict';
// エラーの説明に使う、命令と環境の名前。つづりの候補と、足りないパッケージの案内に使う。
const words = (s) => s.trim().split(/\s+/);

// よく使うものから順に並べる（同じくらい似ていれば、先のものを候補にする）
const COMMANDS = words(`
frac sqrt item times div pm mp cdot cdots ldots dots vdots ddots leq geq neq le ge ne equiv approx sim propto infty
sum int prod lim log ln exp sin cos tan max min to in notin ni subset supset subseteq supseteq cap cup emptyset setminus
forall exists neg wedge vee oplus angle triangle perp parallel circ bullet prime degree mid
alpha beta gamma delta epsilon varepsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau phi varphi chi psi omega
Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega
rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow longrightarrow Longrightarrow mapsto
vec overline underline overrightarrow overbrace underbrace hat bar tilde dot ddot widehat widetilde stackrel
left right big Big bigl bigr Bigl Bigr biggl biggr Biggl Biggr displaystyle textstyle scriptstyle limits nolimits
mathrm mathbf mathit mathcal textbf textit textrm textgt textmc textsf texttt textsc emph bf it rm gt mc
tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge
begin end usepackage documentclass input include newcommand renewcommand newenvironment newcounter setcounter addtocounter
section subsection subsubsection paragraph chapter part title author date maketitle label ref pageref footnote caption
hspace vspace hfill vfill hskip vskip smallskip medskip bigskip quad qquad newpage clearpage pagebreak linebreak newline
noindent indent par centering raggedright raggedleft flushleft flushright parbox makebox framebox fbox mbox raisebox rule
hline cline multicolumn arraystretch tabcolsep textwidth linewidth textheight columnwidth setlength addtolength
thispagestyle pagestyle pagenumbering today LaTeX TeX verb ruby hrulefill dotfill phantom hphantom vphantom
binom pmod bmod mod gcd det dim ker arcsin arccos arctan sinh cosh tanh sec csc cot
`);
const ENVIRONMENTS = words(`
enumerate itemize description center flushleft flushright tabular tabular* array figure table figure* table* minipage
equation displaymath math eqnarray eqnarray* quote quotation verbatim picture document abstract titlepage list thebibliography
`);

// パッケージごとの命令と環境。package は \usepackage に書く名前
const PACKAGES = {
  mondaitex: [words('daimon haiten haitengoukei kotae kaitouran kaitouwaku kaitouyoushi kimeiran midashi'), words('kaitou shoumon')],
  amsmath: [words('dfrac tfrac cfrac dbinom tbinom text intertext tag eqref iint iiint implies impliedby boldsymbol overset underset substack DeclareMathOperator operatorname xrightarrow xleftarrow dotsc dotsb lvert rvert lVert rVert'),
    words('align align* gather gather* multline multline* alignat alignat* flalign flalign* split aligned gathered alignedat cases matrix pmatrix bmatrix vmatrix Vmatrix Bmatrix smallmatrix equation* subequations')],
  amssymb: [words('leqq geqq leqslant geqslant because therefore fallingdotseq risingdotseq backsim varnothing mathbb mathfrak square blacksquare blacktriangle lozenge bigstar nmid nparallel measuredangle complement ltimes rtimes'), []],
  graphicx: [words('includegraphics rotatebox scalebox resizebox reflectbox'), []],
  xcolor: [words('textcolor color colorbox fcolorbox definecolor pagecolor colorlet'), []],
  multicol: [words('columnbreak'), words('multicols multicols*')],
  multirow: [words('multirow'), []],
  wrapfig: [[], words('wrapfigure wraptable')],
  tcolorbox: [words('tcbox tcbset newtcolorbox tcbuselibrary'), words('tcolorbox')],
  fancybox: [words('shadowbox doublebox ovalbox Ovalbox'), []],
  eclbkbox: [[], words('breakbox')],
  tikz: [words('tikz draw usetikzlibrary tikzset coordinate filldraw foreach'), words('tikzpicture scope')],
  pgfplots: [words('addplot pgfplotsset'), words('axis semilogyaxis semilogxaxis')],
  geometry: [words('geometry newgeometry'), []],
  emath: [words('bunsuu bbunsuu'), words('edaenumerate mawarikomi zahyou zahyou* pszahyou pszahyou*')],
};
// 読み込むと、いっしょに使えるようになるもの
const BRINGS = {
  mondaitex: ['amsmath', 'amssymb', 'graphicx', 'xcolor', 'multicol'],
  mathtools: ['amsmath'], empheq: ['amsmath'],
  tikz: ['graphicx', 'xcolor'], pgfplots: ['tikz', 'graphicx', 'xcolor'],
  tcolorbox: ['tikz', 'graphicx', 'xcolor'], color: ['xcolor'], graphics: ['graphicx'],
};

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      // 隣どうしの入れかえは1回と数える
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
// いちばん似ている名前。似たものがなければ null
function nearest(name, list) {
  let best = null;
  let min = name.length < 3 ? 1 : name.length < 6 ? 2 : 3; // この回数以上の直しが要るものは出さない
  for (const w of list) {
    if (Math.abs(w.length - name.length) >= min || w === name) continue;
    const d = distance(name, w);
    if (d < min) { best = w; min = d; }
  }
  return best;
}

module.exports = { COMMANDS, ENVIRONMENTS, PACKAGES, BRINGS, nearest };
