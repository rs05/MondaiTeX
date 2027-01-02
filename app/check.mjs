// 「配る前の点検」。印刷用PDFを作る前に、配点・大問の番号・答え・解答用紙を原稿から確かめる。
// 注意を出すだけで、印刷は止めない。言い切れないものは出さない。
import { blank, handNumbers, handPoints, outline } from './outline.mjs';
import { boxesOf, commands, makeSheet } from './sheet.mjs';

// ---- \input を開いた原稿 ----
const INPUT = /\\(?:input|include)\s*\{([^{}]+)\}/g;
const plain = (s) => s.trim().replace(/^\.\//, '').replace(/\.tex$/i, '').toLowerCase();
// files は [{ name, text, at }]（images.js の sources）。はじめの1件が原稿。where(位置) で、もとのファイルと行に戻せる
function unfold(files) {
  const list = files.map((f) => ({ ...f, text: f.text.replace(/\r\n?/g, '\n') }));
  const chunks = [];
  let text = '';
  const put = (f, from, to) => { chunks.push({ f, from, at: text.length }); text += f.text.slice(from, to); };
  const add = (f, open) => {
    let from = 0;
    for (const m of blank(f.text).matchAll(INPUT)) {
      const g = list.find((x) => x.name && plain(x.name) === plain(m[1]));
      if (!g || open.includes(g)) continue;
      put(f, from, m.index);
      add(g, [...open, g]);
      from = m.index + m[0].length;
    }
    put(f, from);
  };
  add(list[0], [list[0]]);
  const where = (pos) => {
    const { f, from, at } = chunks.findLast((c) => c.at <= pos);
    const line = f.text.slice(0, from + pos - at).split('\n').length;
    return { line, file: f.name, at: f.name ? f.at : line };
  };
  return { text, where };
}

// ---- 問題版と解答版 ----
const IF = /^if(?:|cat|num|dim|odd|[vhm]mode|inner|[vht]box|void|x|eof|true|false|case|defined|csname|fontchar|[tymd]?dir|[ym]box)$/;
// \ifkaitouban のうち、その版に出ないほうを空白にする。位置は変わらない
function shown(code, kaitou) {
  const own = new Set(['ifkaitouban', ...[...code.matchAll(/\\newif\s*\\(if[a-zA-Z@]+)/g)].map((m) => m[1])]);
  const hide = [];
  const open = [];
  for (const m of code.matchAll(/\\newif\s*\\[a-zA-Z@]+|\\([a-zA-Z@]+|[^])/g)) {
    const name = m[1] || '';
    if (IF.test(name) || own.has(name)) open.push({ name, from: m.index, half: null });
    else if (name === 'else' && open.length) open.at(-1).half = m.index;
    else if (name === 'fi' && open.length) {
      const { name: kind, from, half } = open.pop();
      if (kind === 'ifkaitouban') hide.push(kaitou ? [half ?? m.index, m.index] : [from, half ?? m.index]);
    }
  }
  let out = code;
  for (const [from, to] of hide) out = out.slice(0, from) + out.slice(from, to).replace(/[^\n]/g, ' ') + out.slice(to);
  return out;
}
const answersIn = (code) => [...code.matchAll(/\\begin\s*\{kaitou\}[^]*?\\end\s*\{kaitou\}/g)].map((m) => [m.index, m.index + m[0].length]);
const within = (ranges, pos) => ranges.some(([from, to]) => pos >= from && pos < to);

// その版で印刷される大問と配点。問題版では \begin{kaitou} の中の大問は出ない（番号だけは進む）
function read(code, kaitou) {
  const text = shown(code, kaitou);
  const o = outline(text);
  const answers = answersIn(text);
  return { text, o, answers, daimon: o.daimon.filter((d) => d.number !== null && (kaitou || !within(answers, d.from))) };
}

const numbers = (list) => list.map((d) => d.number).join(', ');
// 1つずつ増えるか、1に戻る（第2部など）なら、順になっている
const inOrder = (list) => list.every((n, i) => !i || n === list[i - 1] + 1 || (n === 1 && list[i - 1] !== 1));

function versions(q, a) {
  const only = [...q.daimon.filter((d) => !a.daimon.some((e) => e.from === d.from)), ...a.daimon.filter((d) => !q.daimon.some((e) => e.from === d.from))].sort((x, y) => x.from - y.from)[0];
  const fix = '\\begin{kaitou} や \\ifkaitouban の中にある \\daimon や \\setcounter を確かめてください。';
  if (q.daimon.length !== a.daimon.length) return { pos: only.from, message: `問題版と解答版で、大問の数が違います（問題版 ${q.daimon.length}つ、解答版 ${a.daimon.length}つ）`, fix };
  const i = q.daimon.findIndex((d, k) => d.number !== a.daimon[k].number);
  if (i >= 0) return { pos: (only || q.daimon[i]).from, message: `問題版と解答版で、大問の番号が違います（問題版 ${numbers(q.daimon)}／解答版 ${numbers(a.daimon)}）`, fix };
  const labels = (d) => d.items.map((it) => it.label).join(' ');
  const k = q.daimon.findIndex((d, n) => labels(d) !== labels(a.daimon[n]));
  if (k >= 0) return { pos: q.daimon[k].from, message: `大問${q.daimon[k].number} の小問が、問題版と解答版で違います（問題版 ${labels(q.daimon[k]) || 'なし'}／解答版 ${labels(a.daimon[k]) || 'なし'}）`, fix: '\\ifkaitouban の中にある \\item を確かめてください。' };
  return null;
}

// ---- 小問ごとに確かめるもの ----
const nameOf = (d, label) => [d.number === null ? '' : `大問${d.number}`, label].filter(Boolean).join(' ');
const some = (list) => (list.length > 6 ? `${list.slice(0, 5).join('、')} など${list.length}か所` : list.join('、'));
const real = (o) => o.daimon.filter((d) => d.number !== null || d.items.length);

// 配点のない問題。大問や、上の小問にまとめて配点があれば、その中は数えない
function withoutPoints(o) {
  return real(o).flatMap((d) => (d.points.length ? [] : boxesOf(d).filter(({ node }) => node === d || !d.items.some((it) => it.points.length && it.from <= node.from && node.to <= it.to)).map((b) => ({ d, ...b }))));
}
// 答えのない問題。ほとんどの問題に答えがある原稿でだけ見る
function withoutAnswer(code) {
  const o = outline(code);
  const answers = answersIn(code);
  const marks = [...answers.map(([from]) => from), ...[...code.matchAll(/\\(?:kotae|kaitouwaku|ifkaitouban)(?![a-zA-Z@])/g)].map((m) => m.index)];
  const all = real(o).filter((d) => !within(answers, d.from)).flatMap((d) => {
    const whole = marks.some((p) => p >= d.from && p < d.to && !d.items.some((it) => p >= it.from && p < it.to)); // 大問の終わりにまとめて書いた答え
    return boxesOf(d).map((b) => ({ d, ...b, ok: whole || d.items.some((it) => it.from <= b.node.from && b.node.to <= it.to && marks.some((p) => p >= it.from && p < it.to && !d.items.some((x) => x.level > it.level && p >= x.from && p < x.to))) }));
  });
  const none = all.filter((b) => !b.ok);
  return none.length * 2 < all.length ? none : [];
}

// ---- 解答用紙 ----
const tidy = (s) => s.normalize('NFKC').replace(/\\[a-zA-Z]+\*?|[\s${}~\\,]/g, '');
// 大問ごとの、解答欄の番号と、枠のほかに書いてある文字（軸をかいた欄など、枠でない解答欄もある）
function frames(src) {
  const code = blank(src);
  const o = outline(code);
  const all = commands(code, { from: o.body.from, to: o.body.to }, 'kaitouwaku', '[{{{');
  // 枠の中（答え）に書いた部分点は、配点に入れない
  const sum = (d) => [...d.points, ...d.items.flatMap((it) => it.points)].filter((p) => !all.some((c) => p.from >= c.from && p.from < c.to)).reduce((s, p) => s + p.value, 0);
  const daimon = o.daimon.filter((d) => d.number !== null).map((d) => {
    const own = all.filter((c) => c.from >= d.from && c.from < d.to);
    let rest = '';
    let from = d.from;
    for (const c of own) { rest += code.slice(from, c.from); from = Math.max(from, c.to); }
    return { number: d.number, total: sum(d), labels: own.map((c) => tidy(src.slice(c.list[1].from, c.list[1].to))), rest: tidy(rest + code.slice(from, d.to)) };
  });
  return { daimon, total: daimon.reduce((s, d) => s + d.total, 0) };
}
const NUMBERED = /^\((?:\d{1,2}|[ivx]{1,5}|[a-z]|[ア-ン])\)/;
// 考査と解答用紙の違い。文の配列で返す
function compare(q, sheet) {
  const out = [];
  if (!q.daimon.length || !sheet.daimon.length) return out;
  const missing = q.daimon.filter((d) => !sheet.daimon.some((s) => s.number === d.number));
  const extra = sheet.daimon.filter((s) => !q.daimon.some((d) => d.number === s.number));
  if (missing.length) out.push(`${missing.map((d) => `大問${d.number}`).join('、')} の解答欄がありません`);
  if (extra.length) out.push(`${extra.map((d) => `大問${d.number}`).join('、')} は考査にありません`);
  for (const d of q.daimon) {
    const s = sheet.daimon.find((x) => x.number === d.number);
    if (!s) continue;
    const want = boxesOf(d).map((b) => tidy(b.label)).filter(Boolean);
    const got = s.labels.filter(Boolean);
    if (want.length && !got.length && s.labels.length) {
      if (s.labels.length !== want.length && !want.every((l) => s.rest.includes(l))) out.push(`大問${d.number} は、問題が${want.length}つ、解答欄が${s.labels.length}つです`);
    } else {
      // 「(1)ア」のように分けた欄や、「(1)」の下の「(i)」は、あるものとして数える
      const last = (l) => /\([^()]*\)$/.exec(l)?.[0] || l;
      const none = want.filter((l) => !got.some((g) => g.startsWith(l)) && !got.includes(last(l)) && !s.rest.includes(l) && !(l !== last(l) && s.rest.includes(last(l))));
      const over = got.filter((g) => NUMBERED.test(g) && !want.some((l) => g.startsWith(l) || l.startsWith(g) || last(l) === g));
      if (none.length) out.push(`大問${d.number} の ${none.join('、')} の解答欄がありません`);
      if (over.length) out.push(`大問${d.number} の ${over.join('、')} は考査にありません`);
    }
  }
  const points = q.daimon.map((d) => [d, sheet.daimon.find((x) => x.number === d.number)]).filter(([d, s]) => s && d.total && s.total && d.total !== s.total);
  for (const [d, s] of points) out.push(`大問${d.number} の配点が違います（考査 ${d.total}点、解答用紙 ${s.total}点）`);
  if (!points.length && !out.length && q.o.total && sheet.total && q.o.total !== sheet.total) out.push(`配点の合計が違います（考査 ${q.o.total}点、解答用紙 ${sheet.total}点）`);
  return out;
}

const key = (s) => s.normalize('NFKC').replace(/[\s_・-]+/g, '');
const examOf = (name) => { const m = /^(.+?)[\s_＿・\-（(【［[]*解答用紙[）)】］\]]*\s*(?:\(\d+\))?$/.exec(name); return m && key(m[1]); };
// 「○○」と「○○ 解答用紙」の組。sheet は、name が解答用紙のほうか
export function partnersOf(name, names) {
  const exam = examOf(name);
  const is = (n) => (exam ? !examOf(n) && key(n.slice(0, 70)) === exam : examOf(n) === key(name.slice(0, 70)));
  return { sheet: !!exam, names: names.filter((n) => n !== name && is(n)) };
}

// files と others[].files は、原稿と \input 先（images.js の sources）。goal は「大問と配点」で決めた満点（なければ 0）。
// 返り値の notes は { line, file, at, message, fix, goal?, sheet? }。goal は満点として覚えられる点数、sheet は自動の解答用紙を作るときだけ要るもの
export function inspect({ name, files, goal = 0, sheet = false, others = [] }) {
  const { text, where } = unfold(files);
  const code = blank(text);
  const q = read(code, false);
  const a = read(code, true);
  const notes = [];
  const note = (pos, message, fix, more = {}) => notes.push({ ...(pos === null ? { line: null, file: null, at: null } : where(pos)), message, fix, ...more });

  const forced = /\\kaitouban(true|false)(?![a-zA-Z@])|\\MondaiVariant\s*\}?\s*\{\s*(kaitou|mondai)\s*\}/.exec(code);
  if (forced) {
    const on = forced[1] ? forced[1] === 'true' : forced[2] === 'kaitou';
    note(forced.index, on ? '問題版にも、答えが印刷されます' : '解答版に、答えが印刷されません', `原稿の ${forced[1] ? `\\kaitouban${forced[1]}` : '\\MondaiVariant'} を消してください。問題版と解答版は、アプリが切り替えます。`);
  }
  const gap = versions(q, a);
  if (gap) note(gap.pos, gap.message, gap.fix);
  else if (!inOrder(q.daimon.map((d) => d.number))) note(q.daimon.find((d, i) => i && !inOrder([q.daimon[i - 1].number, d.number])).from, `大問の番号が順になっていません（${numbers(q.daimon)}）`, '\\setcounter{daimon} を確かめてください。');
  const hand = q.daimon.length ? [] : handNumbers(q.text);
  const odd = hand.findIndex((h, i) => i && !inOrder([hand[i - 1].number, h.number]));
  if (odd > 0) note(hand[odd].from, `手で書いた番号が順になっていません（${hand.map((h) => h.text).join('、')}）`, '「大問と配点」の「上から順に振り直す」で直せます。');

  // 配点
  const typed = handPoints(q.text);
  const sum = q.o.total + typed.total;
  const at = (q.o.daimon.flatMap((d) => [d, ...d.items]).find((n) => n.points.length) || {}).points?.[0].from ?? null;
  const hidden = q.o.daimon.flatMap((d) => [...d.points, ...d.items.flatMap((it) => it.points)]).filter((p) => within(q.answers, p.from));
  if (q.o.unknown) note(at, '数字でない配点があり、合計を確かめられません', '\\haiten{5} のように、数字だけを入れます。');
  else if (typed.each) note(null, '「各○点」と書いた配点があり、合計を確かめられません', '問題ごとに \\haiten{5} と書くと、合計が出ます。');
  else if (sum && goal && sum !== goal) note(at, `配点の合計は ${sum}点で、満点の ${goal}点${sum < goal ? `に ${goal - sum}点 足りません` : `より ${sum - goal}点 多くなっています`}`, '「大問と配点」で、配点か満点を直せます。');
  else if (sum && !goal && sum !== 100) note(at, `配点の合計は ${sum}点です（100点ではありません）`, `100点満点の考査でなければ、このままでかまいません。満点を${sum}点にしておくと、次からはその点数と比べます。`, { goal: sum });
  if (hidden.length) note(hidden[0].from, `解答の中の配点が${hidden.length}か所あり、問題版には出ないのに、合計に入っています`, '部分点は、\\haiten を使わずに「（2点）」と書きます。');
  if (q.o.total && a.o.total !== q.o.total) note(null, `問題版と解答版で、配点の合計が違います（問題版 ${q.o.total}点、解答版 ${a.o.total}点）`, '\\ifkaitouban の中にある \\haiten を確かめてください。');
  const blankPoints = q.o.total && !typed.count && !typed.each ? withoutPoints({ daimon: q.o.daimon.filter((d) => !within(q.answers, d.from)) }) : [];
  if (blankPoints.length) note(blankPoints[0].node.from, `配点のない問題があります（${some(blankPoints.map((b) => nameOf(b.d, b.label)))}）`, '「大問と配点」で、右の欄に数字を入れます。');

  const noAnswer = sheet ? [] : withoutAnswer(code);
  if (noAnswer.length) note(noAnswer[0].node.from, `答えのない問題があります（${some(noAnswer.map((b) => nameOf(b.d, b.label)))}）`, '問題のすぐ下に \\begin{kaitou}…\\end{kaitou} を書くと、解答版に出ます。');

  // 解答用紙。自動で作るものと、別の教材にしたもの
  const made = sheet ? { errors: [] } : makeSheet(files[0].text, name);
  const auto = made.errors ? [] : compare(q, frames(made.text));
  if (auto.length) note(null, `自動で作る解答用紙が、この考査と合いません（${auto.join('。')}）`, '\\input で読み込んだ問題や、\\ifkaitouban で分けた問題は、自動の解答用紙に正しく入りません。', { sheet: true });
  for (const o of others) {
    const other = unfold(o.files).text;
    const diff = sheet ? compare(read(blank(other), false), frames(text)) : compare(q, frames(other));
    if (diff.length) note(null, sheet ? `考査「${o.name}」と、解答欄が合いません（${diff.join('。')}）` : `「${o.name}」の解答欄が、この考査と合いません（${diff.join('。')}）`, '考査を直したあとは、解答用紙も直すか、作り直してください。');
  }
  return { notes, total: sum, daimon: q.daimon.length || hand.length, compared: others.map((o) => o.name) };
}
