'use strict';
// uplatex のログ（-file-line-error つき）から、先生のファイルの行番号と短い説明を拾う。
const HINTS = [
  [/^Undefined control sequence/, (d) => `知らない命令です${d ? `: ${d}` : ''}。つづりを確かめてください。`],
  [/^Missing \$ inserted/, () => '数式の $ が足りないか、数式の外で数式用の命令を使っています。'],
  [/^Extra \}, or forgotten \$|^Extra \}/, () => '} が多いか、$ を閉じ忘れています。'],
  [/^Missing \} inserted|^Missing \{ inserted/, () => '{ } の数が合っていません。'],
  [/^(?:Paragraph ended before|Runaway argument)/, () => '命令の { } が閉じられていません。'],
  [/Environment (\S+) undefined/, (_, m) => `環境 ${m[1]} は定義されていません。つづりを確かめてください。`],
  [/\\begin\{(.+?)\}(?: on input line (\d+))? ended by \\end\{(.+?)\}/, (_, m) => `\\begin{${m[1]}}${m[2] ? `（${m[2]}行目）` : ''}に対応する \\end がありません（\\end{${m[3]}} が来ました）。`],
  [/File [`'](.+?)' not found/, (_, m) => `ファイル ${m[1]} が見つかりません。`],
  [/^Cannot determine size of graphic in (.+?) \(/, (_, m) => `画像 ${m[1].replace(/\.xbb$/, '')} の大きさを読み取れません。documents フォルダにあるか、\\usepackage[dvips]{graphicx} のような古い指定がないか確かめてください。`],
  [/^Misplaced alignment tab|^Extra alignment tab/, () => '表や行列の & の数か位置が合っていません。'],
  [/^Double (superscript|subscript)/, () => '上付き（^）か下付き（_）が2つ続いています。{ } でまとめてください。'],
  [/^Emergency stop|no legal \\end found/, () => '文書の終わりまで読めませんでした。\\end{document} があるか確かめてください。'],
];

function parseLog(log) {
  const lines = log.split(/\r?\n/);
  const errors = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:\.\/)?((?:[A-Za-z]:)?[^:]+\.\w+):(\d+): (.*)$/.exec(lines[i]) || /^()()! (.*)$/.exec(lines[i]);
    if (!m) continue;
    const raw = m[3].replace(/^(?:LaTeX|Package \S+) Error: /, '');
    if (/^ ?==> Fatal error/.test(raw)) continue;
    if (/^Cannot run pipe command/.test(raw)) continue; // 直後に画像のエラーが続く
    // エラーの直後の「l.12 …\foo」の行。最後の命令が原因の語になる。
    const ctx = lines.slice(i + 1, i + 12).find((l) => /^l\.\d+ /.test(l)) || '';
    const at = /^l\.(\d+) (.*)$/.exec(ctx);
    const cs = at && (/\\[A-Za-z@]+\s*$|\\.$/.exec(at[2]) || [''])[0].trim();
    let message = raw;
    for (const [re, f] of HINTS) {
      const h = re.exec(raw);
      if (h) { message = f(cs, h); break; }
    }
    const own = m[1] === 'source.tex';
    const line = own ? Number(m[2]) : null;
    const prev = errors[errors.length - 1];
    if (prev && /^Emergency stop/.test(raw)) continue;
    if (prev && prev.line === line && prev.message === message) continue;
    errors.push({ line, message, detail: raw });
    if (errors.length >= 30) break;
  }
  return errors;
}
module.exports = { parseLog };
