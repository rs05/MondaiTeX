'use strict';
// TeX のログ（-file-line-error つき）を、原稿の行と、日本語の説明・直し方にする。
// 1件は { line, file, at, message, fix, detail, unknown }。
//   line/file … 直す行と、その行のあるファイル（開いている原稿なら file は null）
//   at … 押したときに移る、開いている原稿の行（file があるときは、それを \input している行）
//   message … 短い見出し、fix … 直し方、detail … TeX の元の文、unknown … 日本語の説明がまだないもの
const { withoutComments } = require('./engine.js');
const { scan } = require('./texscan.js');
const { COMMANDS, ENVIRONMENTS, PACKAGES, BRINGS, nearest } = require('./texwords.js');

const MAX = 30;
const ADD_PACKAGE = (p) => `\\begin{document} の前に \\usepackage{${p}} と書きます。`;
const NO_EMATH = 'MondaiTeX に emath は入っていません。標準の書き方に直してください。';

// ---- 原稿 ----
// files: [{ name（開いている原稿は null）, path（絶対パス。/ 区切り）, text, at }]
function manuscript(files) {
  const all = files.map((f) => ({ ...f, lines: f.text.split(/\r?\n/), code: withoutComments(f.text).split(/\r?\n/), last: f.text.trimEnd().split('\n').length }));
  const root = all[0] || null;
  const whole = all.map((f) => f.code.join('\n')).join('\n');
  const loaded = new Set();
  const load = (p) => { if (!loaded.has(p)) { loaded.add(p); (BRINGS[p] || []).forEach(load); } };
  for (const m of whole.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)) m[1].split(',').forEach((p) => load(p.trim()));
  const own = [...whole.matchAll(/\\(?:(?:re|provide)?newcommand|renewcommand|providecommand|[egx]?def|let|DeclareMathOperator)\*?\s*\{?\s*\\([A-Za-z@]+)/g)].map((m) => m[1]);
  const ownEnv = [...whole.matchAll(/\\newenvironment\s*\{([^}]*)\}/g)].map((m) => m[1]);
  return {
    all, root, loaded, own, ownEnv, whole,
    headed: /\\document(?:class|style)\b/.test(whole),
    issues: (f) => (f.issues ||= scan(f.text)),
    of(name) {
      if (!name || /^(?:\.\/)?(?:source|job)\.tex$/.test(name)) return root;
      const p = name.replace(/\\/g, '/').toLowerCase();
      return all.find((f) => f.name && (f.path || '').toLowerCase() === p) || null;
    },
    find(re) {
      for (const f of all) { const i = f.code.findIndex((l) => re.test(l)); if (i >= 0) return { f, line: i + 1 }; }
      return null;
    },
  };
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---- ログ ----
function rawErrors(log) {
  const lines = log.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^((?:\.\/|[A-Za-z]:)?[^:]+\.\w+):(\d+): (.*)$/.exec(lines[i]) || /^()()! (.*)$/.exec(lines[i]);
    if (!m) continue;
    let raw = m[3].replace(/^(?:LaTeX|Package .+?|Class \S+) Error: /, '');
    if (/^ ?==> Fatal error/.test(raw)) continue;
    if (/^Cannot run pipe command/.test(raw)) continue; // 直後に画像のエラーが続く
    // エラーの文のすぐ下が、TeX が読んでいた場所。行の終わりが、つまずいた語になる。
    let near = '';
    let here = '';
    let late = ''; // 命令の { } の中など、先に読んであった所でつまずいた語
    const shown = [raw];
    for (let k = i + 1; k < Math.min(i + 16, lines.length); k++) {
      const l = lines[k];
      if (/^(?:See the|Type  |Enter file name)| \.\.\. +$|^\s*$/.test(l)) continue;
      if (/^[^ ]+:\d+: |^! |^Here is how much of TeX's memory/.test(l)) break;
      if (/^\(\S+\) {2,}/.test(l)) { raw += ` ${l.replace(/^\(\S+\)\s+/, '')}`; shown[0] = raw; continue; }
      if (/^<recently read> /.test(l)) late ||= l;
      if (!near && !/^<(?:inserted text|to be read again|recently read)>/.test(l) && shown.length === 1) near = l;
      shown.push(l);
      const at = /^l\.(\d+) ?(.*)$/.exec(l);
      if (at && /(?:^|\/)job\.tex$/.test(m[1])) { shown.pop(); break; } // アプリが作った入口の行は見せない
      if (at) { here = at[2]; if (lines[k + 1] && lines[k + 1].trim()) shown.push(lines[k + 1]); break; }
    }
    const word = (s) => (/\\[A-Za-z@]+[ぁ-んァ-ヶー一-龠々]*\s*$|\\.\s*$|[\^_&#]\s*$/.exec(s) || [''])[0].trim();
    out.push({ name: m[1], line: Number(m[2]) || null, raw, cs: word(near) || word(here) || word(late), here, run: /^Runaway/.test(lines[i - 2] || '') ? lines[i - 1] : '', detail: shown.join('\n') });
  }
  return out;
}

// 命令の { } が何行も続くと、TeX は } の行を答える。その語が実際にある、いちばん近い前の行を探す。
function lookBack(e, doc) {
  const f = doc.of(e.name);
  const m = /^\\[A-Za-z@]+/.exec(e.cs);
  if (!f || !e.line || !m) return {};
  const re = new RegExp(`${esc(m[0])}(?![A-Za-z@])`);
  for (let n = Math.min(e.line, f.code.length); n > Math.max(0, e.line - 80); n--) if (re.test(f.code[n - 1])) return n === e.line ? {} : { where: { f, line: n } };
  return {};
}

// ---- 説明 ----
const say = (message, fix = '', more = {}) => ({ message, fix, ...more });

function undefinedCommand(e, doc) {
  const m = /^\\([A-Za-z@]+)([ぁ-んァ-ヶー一-龠々]*)$/.exec(e.cs);
  if (!m) return say(e.cs ? `知らない命令 ${e.cs}` : '知らない命令', 'つづりを確かめてください。');
  const [, name, ja] = m;
  const known = (w) => COMMANDS.includes(w) || doc.own.includes(w) || [...doc.loaded].some((p) => PACKAGES[p] && PACKAGES[p][0].includes(w));
  if (ja && known(name)) return say(`\\${name} のすぐ後に日本語が続いています`, `\\${name} ${ja.slice(0, 3)} のように、命令の後に半角の空白を入れます。`);
  if (name === 'emath' || PACKAGES.emath[0].includes(name)) return say(`\\${name} は emath の命令です`, NO_EMATH);
  for (const [p, [cmds]] of Object.entries(PACKAGES)) {
    if (cmds.includes(name) && !doc.loaded.has(p)) return say(`\\${name} を使う準備がありません`, ADD_PACKAGE(p), { same: `package ${p}` });
  }
  const names = [...doc.own, ...COMMANDS, ...[...doc.loaded].flatMap((p) => (PACKAGES[p] ? PACKAGES[p][0] : []))];
  const head = names.filter((w) => w.length >= 2 && name.startsWith(w) && name.length - w.length <= 2).sort((a, b) => b.length - a.length)[0];
  const like = head && /^(.)\1*$/.test(name.slice(head.length - 1)) ? head : nearest(name, names); // \leqqq は \leqq の打ちすぎ
  let fix = 'つづりを確かめてください。パッケージの命令なら、\\usepackage も要ります。';
  if (head && !/^(.)\1*$/.test(name.slice(head.length - 1)) && (!like || like === head)) fix = `\\${head} ${name.slice(head.length)} のように間に半角の空白を入れるか、つづりを確かめてください。`;
  else if (like) fix = `\\${like} のまちがいかもしれません。`;
  return say(`知らない命令 \\${name}`, fix);
}
function undefinedEnvironment(name, doc) {
  const rest = { env: name };
  if (PACKAGES.emath[1].includes(name)) return say(`環境 ${name} は emath のものです`, NO_EMATH, rest);
  for (const [p, [, envs]] of Object.entries(PACKAGES)) {
    if (envs.includes(name) && !doc.loaded.has(p)) return say(`環境 ${name} を使う準備がありません`, ADD_PACKAGE(p), { ...rest, same: `package ${p}` });
  }
  const like = nearest(name, [...doc.ownEnv, ...ENVIRONMENTS, ...[...doc.loaded].flatMap((p) => (PACKAGES[p] ? PACKAGES[p][1] : []))]);
  return say(`環境 ${name} がありません`, like ? `${like} のまちがいかもしれません。\\begin と \\end の両方を直します。` : '\\begin{ } の中のつづりを確かめてください。', rest);
}
function missingFile(name, doc) {
  const ext = (/\.(\w+)$/.exec(name) || ['', ''])[1].toLowerCase();
  const base = name.replace(/\.\w+$/, '');
  if (ext === 'sty') {
    const where = doc.find(new RegExp(`\\\\(?:usepackage|RequirePackage)\\s*(?:\\[[^\\]]*\\])?\\s*\\{[^}]*(?<![\\w-])${esc(base)}(?![\\w-])`));
    if (/^emath/.test(base)) return say('emath は入っていません', '使っていなければ、この行を消します。使っているときは、標準の書き方に直してください。', { where });
    return say(`パッケージ ${base} は入っていません`, 'つづりを確かめてください。使っていなければ、この行を消します。', { where });
  }
  if (ext === 'cls') return say(`文書クラス ${base} は入っていません`, 'つづりを確かめてください。よく使うのは jsarticle です。', { where: doc.find(/\\document(?:class|style)\b/) });
  const where = doc.find(new RegExp(`\\{\\s*${esc(name)}\\s*\\}`)) || doc.find(new RegExp(`\\{\\s*${esc(base)}\\s*\\}`));
  const image = !ext || /^(?:png|jpe?g|pdf|eps|bmp|gif|webp)$/.test(ext);
  const put = 'documents フォルダにあるか、名前とフォルダ（images/ など）が合っているか確かめてください。';
  return image && ext !== 'tex' ? say(`画像 ${name} が見つかりません`, put, { where, image: true }) : say(`ファイル ${name} が見つかりません`, put, { where });
}

// scan が見つけた、本当の場所の説明
function explain(i, f) {
  const hidden = (/(?<!\\)%(.*)$/.exec(f.lines[i.line - 1] || '') || [])[1] || '';
  if (hidden.includes({ brace: '}', dollar: '$' }[i.type] || '\n')) {
    return say(`${i.type === 'brace' ? '{' : '$'} の閉じ忘れ`, '% から後ろは読まれません。文字として出すなら \\% と書きます。');
  }
  switch (i.type) {
    case 'dollar': return i.stray ? say('$ が足りません', 'この $ と対になる、式の始まりの $ がありません。$x+1$ のように式の前後に付けます。')
      : say('$ の閉じ忘れ', '式の終わりに $ を付けます（例: $x+1$）。');
    case 'display': if (i.lone) return say(`${i.open} と対になっていません`, '式の始まりと終わりの記号をそろえます。');
      return i.open === '$$' ? say('$$ の閉じ忘れ', '式の終わりにも $$ を付けます。') : say(`${i.open} の閉じ忘れ`, `式の終わりに ${i.open === '\\[' ? '\\]' : '\\)'} を付けます。`);
    case 'brace': return say('{ の閉じ忘れ', i.cmd ? `\\${i.cmd}{ と対になる } を付けます。` : 'この行の { と対になる } を付けます。');
    case 'braceExtra': return say('} が多すぎます', '対になる { がありません。余分な } を消すか、{ を足します。');
    case 'mathblank': return say(`${i.name} の中に空行があります`, '数式の環境の中では行をあけられません。この空行を消します。');
    case 'mathdollar': return say(`${i.name} の中に $ があります`, 'ここはもう数式の中なので、$ は要りません。');
    case 'envOpen': return i.name === 'document' ? say('\\end{document} がありません', '原稿のいちばん最後に \\end{document} と書きます。')
      : say(`\\begin{${i.name}} の閉じ忘れ`, `終わりに \\end{${i.name}} を書きます。`);
    case 'envMismatch': return say(`\\begin{${i.open}} と \\end{${i.name}} が合っていません`, `\\begin は ${i.from}行目です。どちらかの名前を直します。`);
    default: return say(`\\end{${i.name}} に対応する \\begin がありません`, `\\begin{${i.name}} を書き足すか、この行を消します。`);
  }
}

const STRUCTURE = ['mathblank', 'mathdollar', 'envEnd', 'envMismatch', 'envOpen', 'brace', 'dollar', 'display', 'braceExtra'];
const UNIT = '3cm や 8zw のように、半角の数字と単位で書きます。';
// [TeX の文, 説明, scan の結果のうち原因になりうるもの]
// 説明が null なら、ほかのエラーの続きとみて、単独のときだけ最後の共通の説明を出す。
const RULES = [
  [/^Undefined control sequence/, (m, e, doc) => ({ ...undefinedCommand(e, doc), ...lookBack(e, doc) })],
  [/^Missing \$ inserted|^Command \\\S+ invalid in math mode/, needsMath, ['dollar', 'display', 'mathblank', 'mathdollar', 'envOpen', 'brace']],
  [/^Display math should end with \$\$/, () => say('$$ と $ が混ざっています', '式の前後を、両方とも $$ にそろえます。'), ['display', 'dollar', 'mathdollar', 'mathblank']],
  [/^Extra \}, or forgotten|^Missing [{}] inserted|^Extra \\endgroup|^Missing \\(?:endgroup|cr) inserted/, () => say('{ } の数が合っていません', 'この行までの { と } を、対になるようにします。'), ['brace', 'mathdollar', 'mathblank', 'dollar', 'braceExtra', 'display', 'envOpen', 'envMismatch']],
  [/^Too many \}/, () => say('} が多すぎます', '対になる { がありません。余分な } を消すか、{ を足します。'), ['braceExtra', 'brace']],
  [/^Argument of (\\\S+) has an extra \}/, (m) => say('{ } の数が合っていません', `${m[1].includes('@') ? '命令' : m[1]} の { } を確かめてください。`), ['brace', 'dollar', 'braceExtra', 'mathblank', 'mathdollar']],
  [/^Paragraph ended before (\\\S+)/, () => say('{ } の中に空行があります', '命令の { } の中では行をあけられません。空行を消すか、} を付けます。'), ['brace', 'envOpen', 'mathblank', 'dollar', 'display']],
  [/^File ended while scanning/, (m, e, doc) => say('{ } か [ ] の閉じ忘れ', '最後に書きかえたところの { } と [ ] を確かめてください。', { where: runaway(e, doc) }), ['brace', 'envOpen', 'mathblank', 'dollar'], true],
  [/^Emergency stop|no legal \\end found/, () => say('文書の終わりまで読めませんでした', '最後に書きかえたところと、\\end{document} を確かめてください。'), ['brace', 'envOpen', 'dollar'], true],
  [/\\begin\{(.+?)\}(?: on input line (\d+))? ended by \\end\{(.+?)\}/, (m) => (m[1] === 'document' ? say(`\\end{${m[3]}} に対応する \\begin がありません`, `\\begin{${m[3]}} を書き足すか、この行を消します。`)
    : say(`\\begin{${m[1]}} の閉じ忘れ`, `終わりに \\end{${m[1]}} を書きます。`, { line: Number(m[2]) || null })), ['envOpen', 'envMismatch', 'envEnd', 'brace', 'dollar', 'display']],
  [/^Bad math environment delimiter/, () => say('\\[ と \\] などが対になっていません', '式の始まりと終わりの記号をそろえます。'), ['display', 'dollar', 'mathdollar']],
  [/^Environment (\S+) undefined/, (m, e, doc) => undefinedEnvironment(m[1], doc)],
  [/^File [`'](.+?)' not found/, (m, e, doc) => missingFile(m[1], doc)],
  [/^I can't find file [`'](.+?)'/, (m, e, doc) => missingFile(m[1], doc)],
  [/^Cannot determine size of graphic in (.+?) \(/, (m, e, doc) => (!doc.exists(m[1].replace(/\.xbb$/, '')) ? missingFile(m[1].replace(/\.xbb$/, ''), doc) : say(`画像 ${m[1].replace(/\.xbb$/, '')} の大きさを読み取れません`,
    /\\(?:usepackage|documentclass)\s*\[[^\]]*\b(?:dvips|pdftex|xetex)\b/.test(doc.whole) ? '[dvips] のような古い指定を、[dvipdfmx] に直します。' : 'documents フォルダにあるか、壊れていないか確かめてください。', { image: true }))],
  [/^Misplaced alignment tab/, () => say('& を、表や行列の外で使っています', '文字として出すなら \\& と書きます。'), ['mathblank', 'mathdollar', 'envEnd']],
  [/^Extra alignment tab/, () => say('& が多すぎます', '表なら、{|c|c|} で決めた列の数に合わせます。行の終わりの \\\\ の付け忘れも確かめてください。'), ['mathblank', 'mathdollar']],
  [/^Misplaced \\cr/, null, STRUCTURE],
  [/^Misplaced \\(?:noalign|omit)/, (m, e) => say(`${/\\[hc]line|\\multicolumn/.test(e.cs) ? e.cs : '\\hline など'} の場所がちがいます`, '\\hline は行の初めに書きます。前の行の終わりに \\\\ があるか確かめてください。', { rest: true }), ['mathblank', 'mathdollar']],
  [/^Double (superscript|subscript)/, (m) => (m[1] === 'superscript' ? say('^ が2つ続いています', 'x^{2^3} のように { } でまとめます。') : say('_ が2つ続いています', 'a_{n_1} のように { } でまとめます。'))],
  [/^Missing \\right\. inserted/, () => say('\\left に対応する \\right がありません', '\\left( と \\right) を、同じ式の中で対にします。片方だけのときは \\right. と書きます。'), ['envOpen', 'brace']],
  [/^Extra \\right/, () => say('\\right に対応する \\left がありません', '\\left( と \\right) を、同じ式の中で対にします。')],
  [/^Missing delimiter/, () => say('\\left か \\right の後に、かっこがありません', '\\left( や \\right) のように、すぐ後にかっこを書きます。{ は \\{ と書きます。')],
  [/^Missing number/, (m, e) => (/\\haiten/.test(e.here) ? say('\\haiten に数字がありません', '\\haiten{5} のように、半角の数字だけを書きます。') : say('数字が要るところに数字がありません', `長さなら、${UNIT}`, { number: true }))],
  [/^Illegal unit of measure/, () => say('長さの単位がありません', UNIT, { number: true })],
  [/^You can't use `macro parameter character #'/, () => say('# はそのままでは使えません', '文字として出すなら \\# と書きます。')],
  [/^Illegal parameter number in definition/, () => say('命令の定義の # の番号が合っていません', '\\newcommand{\\名前}[1]{…#1…} のように、[ ] の数と # の番号をそろえます。')],
  [/^Lonely \\item/, () => say('\\item が箇条書きの外にあります', '\\begin{enumerate} と \\end{enumerate} などで囲みます。'), ['envEnd']],
  [/^Something's wrong--perhaps a missing \\item/, (m, e, doc, f) => say('箇条書きに \\item がありません', '項目の初めに \\item を書きます。', { line: above(f, e.line, /\\begin\s*\{(?:enumerate|itemize|description|shoumon)\}/) })],
  [/^(?:\\begin\{(.+?)\} )?allowed only in paragraph mode/, (m) => say(`${m[1] || '別行の数式'} を $ の中で使っています`, '外側の $ を消します。')],
  [/^(?:\\begin\{(.+?)\}|(\\\S+)) allowed only in math mode/, (m) => say(`${m[1] || m[2]} は数式の中で使います`, '前後に $ を付けます。')],
  [/^Erroneous nesting of equation structures/, () => say('数式の環境を、数式の環境の中に入れています', '内側は aligned などにするか、外側を消します。')],
  [/^(?:\\begin\{split\} won't work here)/, () => say('split だけでは使えません', 'align* に直すか、equation* の中に入れます。')],
  [/^Option clash for package (\S+?)\.?$/, (m, e, doc) => say(`パッケージ ${m[1]} を、別の設定で2回読み込んでいます`, 'この行を、ほかの \\usepackage より上に移すか、[ ] の設定を消します。',
    { where: doc.find(new RegExp(`\\\\usepackage\\s*\\[[^\\]]*\\]\\s*\\{[^}]*${esc(m[1])}`)) })],
  [/^Unknown option [`'](.+?)' for (?:package|class) [`'](.+?)'/, (m, e, doc) => say(`${m[2]} に ${m[1]} という設定はありません`, '[ ] の中のつづりを確かめてください。', { where: doc.find(new RegExp(`\\{[^}]*${esc(m[2])}`)) })],
  [/^Missing \\begin\{document\}/, (m, e, doc) => (/\\begin\s*\{document\}/.test(doc.whole) ? say('\\begin{document} の前に本文があります', '本文は \\begin{document} の後に書きます。前書きの打ちまちがいのこともあります。')
    : say('\\begin{document} がありません', '本文の初めに \\begin{document} と書きます。')), null, false, true],
  [/^Can be used only in preamble/, (m, e) => say(`${e.cs || 'この命令'} は本文では使えません`, '\\begin{document} の前に移します。')],
  [/^Undefined color [`'](.+?)'/, (m) => say(`色 ${m[1]} がありません`, 'red、blue、gray などの名前を使います。')],
  [/^\\verb (?:illegal|ended)/, () => say('\\verb が使えない場所か、閉じられていません', '\\textbf{ } などの中では使えません。\\verb|x| のように同じ記号ではさみます。')],
  [/^No counter '(.+?)' defined/, (m) => say(`番号 ${m[1]} がありません`, 'つづりを確かめるか、\\newcounter で作ります。')],
  [/^Command (\\?\S+) already defined/, (m) => say(`${m[1]} はもう使われている名前です`, '別の名前にするか、作り直すなら \\renewcommand にします。')],
  [/^There's no line here to end/, (m, e, doc, f) => say('\\\\ の前に文字がありません', '行をあけたいだけなら、\\vspace{1cm} などを使います。', { line: e.line && f && !f.code[e.line - 1].includes('\\\\') && (f.code[e.line - 2] || '').includes('\\\\') ? e.line - 1 : e.line })],
  [/^Giving up on this path/, (m, e, doc, f) => say('図の命令の終わりに ; がありません', '\\draw などの命令は、最後に ; を付けます。', { line: unfinishedPath(f, e.line) })],
  [/^I do not know the key [`'](?:\/\w+)*\/(.+?)'/, (m) => say(`図の設定 ${m[1]} がありません`, '[ ] の中のつづりを確かめてください。')],
  [/^(?:Unknown function|Unknown operator|Could not parse input)/, () => say('グラフの式を計算できません', 'x^2、2*x、sqrt(x) のように、グラフ用の書き方にします。かけ算の * は省けません。')],
  [/^(?:Illegal pream-token|Illegal character in array arg|Missing (?:arg|@-exp|p-arg))/, () => say('表の列の指定がちがいます', '{|c|l|r|} のように、c・l・r・p{3cm} と | で書きます。')],
  [/^Use of (\\\S+) doesn't match its definition/, (m) => say(m[1].includes('@') ? '命令の書き方がちがいます' : `${m[1]} の書き方がちがいます`, '命令の後の { } や [ ] を確かめてください。')],
  [/^(?:Dimension too large|Number too big|Arithmetic overflow)/, () => say('数が大きすぎます', '長さや点の数を小さくします。')],
  [/^Invalid UTF-8 byte/, () => say('文字コードが UTF-8 ではありません', 'このファイルを教材の一覧で一度開くと、UTF-8 に直ります。一覧になければ、メモ帳で開き、UTF-8 で保存し直します。'), null, false, true],
  [/^Unicode character .*?\(U\+([0-9A-F]+)\)/, (m) => say(`「${String.fromCodePoint(parseInt(m[1], 16))}」は、この原稿では使えない文字です`, '別の文字に直すか、画像にします。')],
  [/^TeX capacity exceeded/, () => say('処理しきれませんでした', '同じ命令が終わりなくくり返されていないか、{ } の閉じ忘れがないか確かめてください。'), ['brace', 'envOpen']],
  [/^You can't use `\\(?:end|par|item)'/, null, ['envOpen', 'envMismatch', 'brace', 'dollar']],
  [/^Missing control sequence inserted|^Missing = inserted/, () => say('命令の書き方がちがいます', '命令の後の { } を確かめてください。')],
  [/^Not allowed in LR mode/, null, STRUCTURE],
  [/^Not in outer par mode/, () => say('図や表の環境を、枠などの中に入れています', 'figure や table を使わず、中身だけを書きます。')],
];
function needsMath(m, e, doc, f) {
  const src = f && e.line ? f.code[e.line - 1] || '' : '';
  if (src.includes('＄')) return say('全角の ＄ が使われています', '半角の $ に直します。', { math: true });
  if (/^[\^_]$/.test(e.cs)) return say(`${e.cs} を数式の外で使っています`, e.cs === '^' ? '$x^2$ のように、式の前後に $ を付けます。' : '$a_n$ のように、式の前後に $ を付けます。文字として出すなら \\_ と書きます。', { math: true });
  // 命令のあとの { } まで読んでから気づくので、その前の命令名を探す
  const cs = (/(\\[A-Za-z]+)[ぁ-んァ-ヶー一-龠々]*(?:\s*\{[^{}]*\})*\s*$/.exec(e.here) || [])[1] || e.cs;
  if (/^\\(?!(?:end|begin|item|par)$)[A-Za-z]+$/.test(cs)) return say(`${cs} を数式の外で使っています`, '式の前後に $ を付けます。', { math: true });
  const env = /\\begin\s*\{(cases|array|aligned|gathered|split|\w*matrix)\}/.exec(src);
  if (env) return say(`${env[1]} を数式の外で使っています`, '前後に $ を付けます。', { math: true });
  return say('$ の数が合っていません', '式の前後に $ があるか、この行とすぐ上の行を確かめてください。', { math: true });
}
// line から上に見て、re に合う最初の行
function above(f, line, re) {
  for (let n = f && line ? line : 0; n > 0; n--) if (re.test(f.code[n - 1] || '')) return n;
  return line;
}
// ; のない \draw などの行
function unfinishedPath(f, line) {
  const n = above(f, line, /\\(?:draw|fill|filldraw|node|path|coordinate|clip|shade|addplot|begin\s*\{tikzpicture\})/);
  return f && line && !/;\s*$|\\begin/.test(f.code[n - 1] || '') ? n : line;
}
// 「Runaway argument?」の下に出た文字を、原稿から探す
function runaway(e, doc) {
  const tight = (s) => s.replace(/\s+/g, '');
  const head = tight(e.run.split(/\\(?:par|end)\b/)[0]).slice(0, 30);
  const hits = doc.all.flatMap((f) => f.code.map((l, i) => (head && tight(l).includes(head) ? { f, line: i + 1 } : null)).filter(Boolean));
  return hits.length === 1 || head.length > 3 ? hits[0] : null;
}

// exists(名前) は、その画像が documents にあるかどうか
function parseLog(log, files = [], exists = () => true) {
  const doc = manuscript(files);
  doc.exists = exists;
  const out = [];
  const used = new Set();
  const quiet = []; // 原因を説明し終えた範囲。{ f, from, to, all }
  const once = new Set();
  const push = (f, line, e, x) => {
    const sub = f && f.name;
    const r = { line, file: sub || null, at: sub ? f.at || null : line, message: x.message, fix: x.fix || '', detail: e.detail };
    if (x.unknown) r.unknown = true;
    if (!out.some((o) => o.line === r.line && o.file === r.file && o.message === r.message)) out.push(r);
  };
  const raws = rawErrors(log);
  // 読み込まれる側のファイルだけを開いたときなど。あとのエラーは、すべてこの続き
  const headless = doc.root && !doc.headed && raws.find((e) => /^Missing \\begin\{document\}/.test(e.raw));
  if (headless) {
    push(doc.root, 1, headless, say('\\documentclass がありません', '1行目に \\documentclass{jsarticle} などと書きます。ほかの原稿から \\input で読み込むファイルなら、このままで構いません。'));
    return out;
  }
  for (const e of raws) {
    if (out.length >= MAX) break;
    let f = doc.of(e.name);
    let line = f && f === doc.root && !/source\.tex$/.test(e.name) ? null : f && e.line;
    if (!files.length && /^(?:\.\/)?source\.tex$/.test(e.name)) line = e.line;
    const rule = RULES.find(([re]) => re.test(e.raw));
    let [re, make, types, anywhere, single] = rule || [];
    // 原稿に書いていない内部の命令（\foo@bar）や job.aux のエラーは、ほかのまちがいの続き
    const env = /^\\begin\{(.+?)\}.* ended by/.exec(e.raw); // amsmath の \[ は、中では equation* になる
    const inner = (/@/.test(e.cs) && /^Undefined/.test(e.raw) && !doc.whole.includes(e.cs)) || (env && doc.root && env[1] !== 'document' && !doc.whole.includes(`\\begin{${env[1]}}`));
    if (inner) { types = STRUCTURE; make = null; }
    if (/^(?:File|I can't find file) [`']job\./.test(e.raw)) continue;
    if (single) { if (once.has(re)) continue; once.add(re); }
    if (/^Emergency stop/.test(e.raw) && out.length) continue;
    const covered = quiet.some((q) => q.f === f && line >= q.from && line <= q.to && (types || q.all));
    if (types && f) {
      // ファイルの終わりで気づいたエラーは、\input した側の行で出る。中のファイルを先に見る。
      const places = [f];
      if (anywhere && line) {
        const child = doc.all.find((g) => g.name && g !== f && inputs(f.code[line - 1] || '').includes(g.name));
        if (child) places.unshift(child);
      }
      // 中のファイルの最後で閉じ忘れたものは、読み込んだ側の、次の空行などで出る
      const open = f !== doc.root || !line ? [] : doc.all.filter((g) => g.name && g.at <= line && paragraphEnd(f, g.at) >= line);
      let hit = null;
      for (const g of [...places, ...open]) {
        const late = open.includes(g) && !places.includes(g);
        const fit = doc.issues(g).filter((i) => types.includes(i.type) && !used.has(i) && (late ? i.end >= g.last : anywhere || (line >= i.line && (i.type === 'envOpen' || line <= i.end + 1))));
        fit.sort((a, b) => types.indexOf(a.type) - types.indexOf(b.type) || a.line - b.line);
        if (fit.length) { hit = { g, i: fit[0] }; break; }
      }
      if (hit && !covered) {
        used.add(hit.i);
        hush(hit.g, hit.i.line, hit.i.type === 'envOpen' ? hit.g.lines.length : Math.max(hit.i.end, hit.g === f && line ? line : 0));
        if (/^env/.test(hit.i.type)) quiet.push({ f, from: line, to: line, all: true });
        push(hit.g, hit.i.line, e, explain(hit.i, hit.g));
        continue;
      }
    }
    if (covered || ((anywhere || inner) && out.length)) continue;
    const m = re && re.exec(e.raw);
    const x = make ? make(m, e, doc, f) : say('組版のエラー', 'この行か、すぐ上の行の書き方を確かめてください。', { unknown: true });
    if (x.same) { if (once.has(x.same)) { if (x.env) quietEnv(f, line, x.env); continue; } once.add(x.same); }
    if (x.env) quietEnv(f, line, x.env);
    if (x.number && out.length && out[out.length - 1].line === line && /単位|数字/.test(out[out.length - 1].message)) continue;
    if (x.image && out.some((o) => o.line === line && o.message.startsWith('画像'))) continue;
    if (x.where) { f = x.where.f; line = x.where.line; }
    if (x.line !== undefined) line = x.line;
    if (x.rest && f && line) quiet.push({ f, from: line, to: line, all: true });
    if (x.math && f && line) hush(f, line, paragraphEnd(f, line));
    push(f, line, e, x);
  }
  return out;

  function hush(g, from, to) {
    quiet.push({ f: g, from, to });
    // 中のファイルの終わりまで続いたものは、読み込んだ側の段落にも響く
    if (g.name && g.at && to >= g.last) quiet.push({ f: doc.root, from: g.at, to: paragraphEnd(doc.root, g.at) });
  }
  function quietEnv(f, line, name) {
    if (!f || !line) return;
    const n = f.code.findIndex((s, i) => i >= line - 1 && s.includes(`\\end{${name}}`));
    quiet.push({ f, from: line, to: n < 0 ? f.code.length : n + 1, all: false });
  }
}
function paragraphEnd(f, line) {
  for (let n = line; n < f.code.length; n++) if (!f.lines[n].trim() || /\\(?:item|end|begin|section|subsection|daimon)\b/.test(f.code[n])) return n + 1;
  return f.code.length;
}
const inputs = (s) => [...s.matchAll(/\\(?:input|include)\s*\{([^}]+)\}/g)].map((m) => m[1].trim().replace(/(\.tex)?$/, '.tex'));

// ---- 注意。PDFはできるが、思った通りに出ていないかもしれないもの ----
function findWarnings(log, files = [], errors = []) {
  const doc = manuscript(files);
  if (!doc.root || !doc.headed) return [];
  const out = [];
  const push = (where, message, fix, detail = '') => {
    const { f, line } = where || { f: null, line: null };
    const r = { line, file: (f && f.name) || null, at: f && f.name ? f.at || null : line, message, fix, detail };
    const same = (o) => o.line === r.line && o.file === r.file && o.message === r.message;
    if (!out.some(same) && !errors.some(same)) out.push(r);
  };
  for (const f of doc.all) {
    let verb = null;
    f.code.forEach((s, k) => {
      if (verb) { if (s.includes(`\\end{${verb}}`)) verb = null; return; }
      const v = /\\begin\s*\{((?:verbatim|Verbatim|lstlisting|comment)\*?)\}/.exec(s);
      if (v && !s.includes(`\\end{${v[1]}}`)) verb = v[1];
      const at = { f, line: k + 1 };
      if (/￥[A-Za-z]/.test(s)) push(at, '全角の ￥ は命令になりません', '半角の \\（¥ キー）に直します。');
      if (/＄[^＄]+＄/.test(s)) push(at, '全角の ＄ が使われています', '半角の $ に直します。');
      if (/\\[A-Za-z]+\*?[｛［]/.test(s)) push(at, '全角の ｛ ｝ が使われています', '命令の後のかっこは、半角の { } に直します。');
      if (/[\u{1F000}-\u{1FAFF}]/u.test(s)) push(at, '絵文字は印刷されません', '消すか、画像にします。');
      if (/^(?:[^%\\]|\\.)*\d%\s*[ぁ-んァ-ヶー一-龠々、。]/.test(f.lines[k])) push(at, '% から後ろは印刷されません', '文字として出すなら \\% と書きます。');
    });
  }
  const group = /^(\(\\end occurred inside a group at level \d+\))[\s\S]{0,40}?^### simple group \(level \d+\) entered at line (\d+) \(\{\)/m.exec(log);
  if (group && !errors.length) {
    const hit = doc.all.flatMap((f) => doc.issues(f).filter((i) => i.type === 'brace').map((i) => ({ f, line: i.line, i })))[0];
    const where = hit || (doc.all.length === 1 ? { f: doc.root, line: Number(group[2]) } : null);
    push(where, '{ の閉じ忘れ', hit ? explain(hit.i, hit.f).fix : '対になる } を付けます。文字の大きさなどが、最後まで続いてしまいます。', group[1]);
  }
  for (const m of log.matchAll(/^LaTeX Warning: (Reference|Citation) [`'](.+?)' .*?undefined.*$/gm)) {
    const label = m[1] === 'Reference' ? '\\label' : '\\bibitem';
    push(doc.find(new RegExp(`\\\\(?:\\w*ref|cite)\\s*(?:\\[[^\\]]*\\])?\\s*\\{[^}]*${esc(m[2])}`)), `${m[2]} の番号が決まらず、?? と出ています`, `${label}{${m[2]}} があるか、つづりが同じか確かめてください。`, m[0]);
  }
  for (const m of log.matchAll(/^Missing character: There is no (\S+) .*$/gm)) {
    const c = [...m[1]][0];
    if (c.codePointAt(0) < 0x80) continue;
    push(doc.find(new RegExp(esc(c), 'u')), `「${c}」が印刷されません`, '別の文字に直すか、数式なら命令で書きます。', m[0]);
  }
  for (const m of log.matchAll(/^Overfull \\hbox \((\d+)(?:\.\d+)?pt too wide\) .*?(?:lines? )(\d+)(?:--(\d+))?.*\r?\n(.*)/gm)) {
    if (Number(m[1]) < 10) continue;
    push(wide(doc, Number(m[2]), Number(m[3] || m[2]), m[4]), `行が右に約${Math.round(m[1] * 0.3515)}mm はみ出しています`, '長い式や表を分けるか、図や文字を小さくします。', m[0].trim());
  }
  return out.sort((a, b) => (a.at || Infinity) - (b.at || Infinity)).slice(0, 20);
}
// 「はみ出し」のログにはファイル名がない。\input があるときは、ログに出た文字がその行にあるファイルを選ぶ。
function wide(doc, from, to, shown) {
  if (doc.all.length === 1) return { f: doc.root, line: from };
  const start = doc.root.code.findIndex((l) => /\\begin\s*\{document\}/.test(l)) + 1;
  const fit = doc.all.filter((f) => f.code.slice(from - 1, to).join('').trim() && (f !== doc.root || from > start));
  const word = (/[ぁ-んァ-ヶー一-龠々]{2,}/.exec(shown) || [])[0];
  const hit = fit.length > 1 && word ? fit.filter((f) => f.lines.slice(from - 1, to).join('').includes(word)) : fit;
  return hit.length === 1 ? { f: hit[0], line: from } : null;
}

module.exports = { parseLog, findWarnings, inputs };
