// 「大問と配点」の窓。配点の集計と記入、大問の順番と番号の直し。書きかえは編集画面を通すので、Ctrl+Z で戻せる。
import { apply, handNumbers, handPoints, leaves, outline, renumber, setFirst, setPoints, snippetOf, swapDaimon, toDaimon } from '../app/outline.mjs';
import { frameOf, setFrame, WIDTHS } from '../app/sheet.mjs';
import { hasPackage } from './insert.mjs';
import { $, button, el, guard } from './ui.js';

const MATH = /\$([^$]*)\$/g;
// 一覧に出す短い文。数式の記号を少しだけ読みやすくする
const readable = (s) => s.replace(MATH, (all, m) => m).replace(/\\(?:displaystyle|dfrac|frac|mathrm|left|right|,|;|!)/g, (c) => ({ '\\dfrac': '分数', '\\frac': '分数' }[c] || '')).replace(/\{(.?)\}/gu, '$1').replace(/\s+/g, ' ').slice(0, 70) || '（問題文なし）';

// app: { text(), edit(changes), goLine(n), total(), setTotal(n) }
export function points(app) {
  const dlg = $('pt');
  let src = '';
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;
  const change = (changes) => {
    if (changes && changes.length) app.edit(changes);
    show();
  };
  const toLine = (pos) => { dlg.close(); app.goLine(lineOf(pos)); };

  function pointBox(node, name) {
    if (node.points.length > 1) return button(`${node.own}点（${node.points.length}か所）`, () => toLine(node.points[0].from), 'この問題には配点が2か所以上あります。押すと原稿の場所へ移ります');
    const box = el('input', { type: 'text', inputMode: 'numeric', maxLength: 3, value: node.own || '' });
    box.dataset.point = '';
    box.setAttribute('aria-label', `${name} の配点`);
    // Enter で次の配点へ
    box.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const all = [...$('ptlist').querySelectorAll('input[data-point]')];
      (all[all.indexOf(box) + 1] || $('ptgoal')).focus();
    };
    box.onchange = () => {
      const v = Number(box.value.normalize('NFKC').trim() || 0);
      if (!Number.isInteger(v) || v < 0) { box.value = node.own || ''; return; }
      if (v === node.own) return;
      // 次の欄へ移るのを待ってから、表を作り直す
      setTimeout(guard(() => change(setPoints(src, node, v))));
    };
    return el('span', { className: 'pts' }, box, '点');
  }
  // 解答用紙での解答欄の幅と高さ。高さを空にすると自動に戻る
  function frameBox(node, name) {
    if (!$('ptframe').checked) return null;
    const { w, h, own } = frameOf(src, node);
    const mm = /^(\d+(?:\.\d+)?)\s*(mm|cm)$/.exec(h);
    const size = mm ? Number(mm[1]) * (mm[2] === 'cm' ? 10 : 1) : '';
    const width = el('select', {}, ...WIDTHS.map(([v, label]) => el('option', { value: v, textContent: label, selected: Math.abs(v - w) < 0.02 })));
    width.setAttribute('aria-label', `${name} の解答欄の幅`);
    const height = el('input', { type: 'text', inputMode: 'numeric', maxLength: 5, value: own ? size : '', placeholder: String(size) });
    height.setAttribute('aria-label', `${name} の解答欄の高さ`);
    height.title = '空にすると、原稿の余白や答えの長さから自動で決めます';
    const write = (tall) => {
      const v = Number(height.value.normalize('NFKC').trim() || tall);
      if (!(v >= 0 && v <= 400)) { height.value = own ? size : ''; return; }
      setTimeout(guard(() => change(setFrame(src, node, { w: Number(width.value), h: v ? `${v}mm` : '' }))));
    };
    width.onchange = () => write(size || 15);
    height.onchange = () => write(0);
    return el('span', { className: 'pts' }, width, ' ', height, 'mm');
  }
  const jump = (label, node, text) => {
    const b = button('', () => toLine(node.from), '原稿のこの行へ移る');
    b.className = 'grow';
    b.append(el('b', { textContent: label }), ` ${text}`);
    return b;
  };

  function table(o) {
    const some = o.total > 0;
    const rows = [];
    o.daimon.forEach((d, i) => {
      const name = d.number === null ? '大問の外' : `大問 ${d.number}`;
      const up = button('↑', () => change(swapDaimon(src, o, i - 1)), `${name}を上へ`);
      const down = button('↓', () => change(swapDaimon(src, o, i)), `${name}を下へ`);
      up.disabled = !i || !swapDaimon(src, o, i - 1);
      down.disabled = !swapDaimon(src, o, i);
      const head = el('li', { className: 'big' }, jump(name, d, d.number === null ? '' : readable(snippetOf(src, d))),
        d.items.length ? el('span', { className: 'pts', textContent: `計 ${d.total}点` }) : null, ...(d.items.length || d.number === null ? [] : [frameBox(d, name), pointBox(d, name)]), up, down);
      head.classList.toggle('none', some && !d.items.length && !d.own);
      rows.push(head, ...d.items.map((it) => {
        const li = el('li', {}, jump(it.label, it, readable(snippetOf(src, it))), ...(it.parts ? [el('span', { className: 'pts', textContent: `計 ${it.total}点` })] : [frameBox(it, `${name} ${it.label}`), pointBox(it, `${name} ${it.label}`)]));
        li.style.paddingLeft = `${it.level * 1.6}em`;
        li.classList.toggle('none', some && !it.parts && !it.own);
        return li;
      }));
    });
    return rows;
  }

  // 番号を手で書いた原稿
  function byHand(list) {
    const fixed = renumber(list);
    const names = (l) => l.map((h) => h.text).join('、');
    const out = [el('li', {}, el('span', { className: 'grow', textContent: `手で書いた番号: ${names(list)}` }))];
    if (fixed.length) out.push(el('li', {}, el('span', { className: 'grow', textContent: `振り直すと: ${names(handNumbers(apply(src, fixed)))}` }), button('上から順に振り直す', () => change(fixed))));
    const auto = hasPackage(src, 'mondaitex') && toDaimon(src, list);
    if (auto) out.push(el('li', {}, el('span', { className: 'grow', textContent: '\\daimon に置きかえると、番号が自動でつき、ここで順番と配点を直せます。' }), button('\\daimon に置きかえる', () => change(auto))));
    return out;
  }

  function show() {
    src = app.text();
    const o = outline(src);
    const hand = handNumbers(src);
    const key = [...dlg.querySelectorAll('input, select, button')].indexOf(document.activeElement);
    const auto = o.daimon.some((d) => d.number !== null);
    $('ptlist').replaceChildren(...table(o), ...(hand.length ? byHand(hand) : []));
    const typed = handPoints(src);
    const notes = [];
    if (!o.daimon.length && !hand.length) notes.push('大問が見つかりません。「大問」ボタンで \\daimon を入れると、ここで番号と配点を直せます。');
    if (typed.each) notes.push(`「各○点」と書いた配点の${typed.each}か所は、数えていません。`);
    if (o.loose.length) notes.push(`大問より前にも、配点が${o.loose.length}か所あります（合計には入っています）。`);
    if (o.unknown) notes.push('数字でない配点があり、合計に入れていません。');
    if (o.inputs.length) notes.push('\\input で読み込んだ部分は数えていません。');
    $('ptnote').textContent = notes.join('\n');

    // 合計と満点
    const goal = app.total();
    const sum = o.total + typed.total;
    const rest = goal - sum;
    $('ptsum').textContent = `合計 ${sum}点${typed.total ? `（うち手で書いた分 ${typed.total}点）` : ''}`;
    $('ptgoal').value = goal || '';
    $('ptrest').textContent = !goal ? '' : rest > 0 ? `あと ${rest}点` : rest < 0 ? `${-rest}点 多い` : 'ちょうどです';
    $('ptrest').className = goal && rest ? 'bad' : '';
    const empty = leaves(o).filter((n) => !n.points.length);
    $('ptfill').hidden = !empty.length;
    $('ptempty').textContent = `配点のない問題（${empty.length}つ）に`;
    $('ptput').onclick = guard(() => {
      const v = Number($('pteach').value.normalize('NFKC').trim());
      if (Number.isInteger(v) && v > 0) change(empty.flatMap((n) => setPoints(src, n, v)));
    });
    $('ptnumber').hidden = !auto;
    if (auto) $('ptfirst').value = o.daimon.find((d) => d.number !== null).number;
    $('ptfirst').onchange = () => {
      const v = Number($('ptfirst').value.normalize('NFKC').trim());
      setTimeout(guard(() => change(Number.isInteger(v) && v >= 0 ? setFirst(src, o, v) : [])));
    };
    if (key >= 0) [...dlg.querySelectorAll('input, select, button')][key]?.focus();
  }
  $('ptgoal').onchange = () => {
    const v = Number($('ptgoal').value.normalize('NFKC').trim() || 0);
    setTimeout(guard(async () => { await app.setTotal(Number.isInteger(v) && v > 0 && v <= 999 ? v : 0); show(); }));
  };
  $('ptframe').onchange = guard(show);
  $('ptclose').onclick = () => dlg.close();
  $('points').onclick = guard(() => { show(); dlg.showModal(); });

  // ボタンに、いまの合計を出しておく
  return {
    refresh() {
      const total = outline(app.text()).total + handPoints(app.text()).total;
      const goal = app.total();
      $('points').textContent = total ? `大問と配点（${total}${goal && goal !== total ? `/${goal}` : ''}点）` : '大問と配点';
      $('points').classList.toggle('bad', !!goal && !!total && goal !== total);
    },
  };
}
