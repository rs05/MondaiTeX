// 「図・グラフ」の窓。欄に書いた内容から図を作り、実際に組んだ見本を見ながら直して、原稿に入れる。
import { DEFAULTS, figureAt, figurePage, figureText, KINDS, makeFigure, PLACES, POLYGONS, replaceFigure, ROUNDS, SIDES, STYLES } from './figure.mjs';
import { planInsert } from './insert.mjs';
import { picture } from './pdfview.js';
import { $, api, button, confirmBox, el, guard, status } from './ui.js';

// 欄の並び。[名前, 見出し, { hint 書き方の例, examples 選ぶと書き足す例, … }]
const ADD = ['add', '点を加える', { hint: '例: M=BCの中点', examples: ['M=BCの中点', 'H=AからBCへの垂線', 'D=∠BACの二等分線とBCの交点', 'P=ABを2:1に内分する点', 'E=ACとBDの交点'] }];
const LINES = ['lines', '線を加える', { hint: '例: AC, BD 点線', examples: ['AC', 'BD 点線', '直線AB', '矢印AB'] }];
const TEXT = ['text', '図に書くもの', { hint: '例: AB=5cm, ∠ABC=60°', examples: ['AB=5cm', 'BC=x', '∠ABC=60°', '∠ABC=90°', 'AB=AC', '∠ABC=∠ACB'] }];
const W = ['w', '幅', { size: 4, after: 'cm' }];
const FIELDS = {
  graph: [
    [['x0', 'x の範囲', { size: 4 }], ['x1', '〜', { size: 4 }], ['y0', 'y の範囲', { size: 4, hint: '自動' }], ['y1', '〜', { size: 4, hint: '自動' }]],
    'items',
    [['ticks', '目盛り', { options: ['なし', '等間隔'] }], ['grid', '方眼', { check: true }]],
    [['xt', 'x軸に書く数', { hint: '例: 1, 3, π/2', size: 12 }], ['yt', 'y軸に書く数', { size: 10 }]],
    [['xn', '軸の名前', { size: 5 }], ['yn', '', { size: 5, label: '縦軸の名前' }], W, ['h', '高さ', { size: 4, hint: '自動', after: 'cm' }]],
  ],
  tri: [
    [['cond', '辺と角', { wide: true, note: '辺や角を、あわせて3つ書きます（例: AB=5, AC=4, A=60°）' }]],
    [['same', 'この値を図にも書く', { check: true }], ['base', '底辺', { size: 4 }], W],
    [ADD], [[LINES[0], LINES[1], { ...LINES[2], examples: [...LINES[2].examples, '外接円', '内接円'] }]], [TEXT],
  ],
  poly: [
    [['shape', '形', { options: POLYGONS }], ['n', '角の数', { size: 3, when: ['正多角形'] }], ['a', '横', { size: 4, when: ['長方形', '平行四辺形', 'ひし形'] }], ['a', '上底', { size: 4, when: ['台形'] }],
      ['b', '縦', { size: 4, when: ['長方形'] }], ['b', '下底', { size: 4, when: ['台形'] }], ['b', '斜めの辺', { size: 4, when: ['平行四辺形'] }], ['c', '角', { size: 4, after: '°', when: ['平行四辺形', 'ひし形'] }], ['c', '高さ', { size: 4, when: ['台形'] }], ['iso', '左右対称', { check: true, when: ['台形'] }]],
    [['pts', '点', { wide: true, when: ['座標で決める'] }]],
    [['names', '頂点の名前', { size: 9, when: POLYGONS.slice(0, -1) }], W],
    [ADD], [[LINES[0], LINES[1], { ...LINES[2], examples: [...LINES[2].examples, '外接円'] }]], [TEXT],
  ],
  circle: [
    [['shape', '形', { options: ROUNDS }], ['o', '中心', { size: 3, hint: 'なし' }], ['r', '半径', { size: 4, when: ['円'] }], ['angle', '中心角', { size: 4, after: '°', when: ['おうぎ形'] }], ['names', '弧の両端', { size: 4, when: ['おうぎ形'] }], W],
    [['on', '円周上の点', { wide: true, when: ['円'], note: '右を0°として、左回りの角で書きます（例: A=90°）' }]],
    [[ADD[0], ADD[1], { ...ADD[2], hint: '例: P=(5, 0)', examples: ['P=(2, 0)', ...ADD[2].examples] }]], [[LINES[0], LINES[1], { ...LINES[2], examples: [...LINES[2].examples, 'Aの接線'] }]], [TEXT],
  ],
  line: [
    [['rel', '範囲', { wide: true, hint: '例: x≧-1, x<3' }]],
    [['common', '共通する範囲に斜線', { check: true }]],
    [['pts', '点', { wide: true, hint: '例: A(-2), B(3)' }]],
    [['every', '等間隔の目盛り', { check: true }], ['ticks', '書く数', { size: 12, hint: '例: 0, 1/2' }]],
    [['x0', '左端', { size: 4, hint: '自動' }], ['x1', '右端', { size: 4, hint: '自動' }], ['xn', '軸の名前', { size: 5 }], W],
  ],
};
const ITEM = {
  f: { name: '式', hint: '例: y=x^2-4x+3、x^2+y^2=4、x=2', start: { e: 'y=', d: '', o2: 'かかない', s: '実線', l: false } },
  p: { name: '点', hint: '例: A(2, -1)', start: { e: '', h: true, o: false, a: '' } },
  s: { name: '線分', hint: '例: A(0,0)-B(3,2)', start: { e: '', s: '実線', a: false } },
  r: { name: '斜線', hint: '例: y>x^2, y<x+2', start: { e: '' } },
};
const DELAY = 450;

// app: { current(), text(), selection(), insert(plan) }
export function figures(app) {
  const specs = {}; // 種類ごとに、最後に使った内容
  let kind = 'graph';
  let found = null; // 直している図
  let timer = 0;
  let asked = 0;
  const spec = () => (specs[kind] ||= structuredClone({ k: kind, ...DEFAULTS[kind] }));

  const check = (label, value, set, title = '') => { const c = el('input', { type: 'checkbox', checked: !!value }); c.onchange = () => { set(c.checked); later(0); }; return el('label', { title }, c, ` ${label}`); };
  const choose = (options, value, set, label) => { const s = el('select', {}, ...options.map((o) => el('option', { value: o, textContent: o || '自動', selected: o === value }))); s.setAttribute('aria-label', label); s.onchange = () => { set(s.value); later(0); }; return s; };
  const write = (value, set, { size, hint = '', label }) => { const i = el('input', { type: 'text', value: value ?? '', placeholder: hint, autocomplete: 'off', spellcheck: false }); if (size) i.style.width = `${size + 1.5}ch`; else i.className = 'wide'; i.setAttribute('aria-label', label); i.oninput = () => { set(i.value); later(); }; return i; };

  function field([key, name, o = {}]) {
    const s = spec();
    if (o.when && !o.when.includes(s.shape)) return null;
    const set = (v) => { s[key] = v; if (key === 'shape') form(); };
    const label = o.label || name;
    if (o.check) return check(name, s[key], set);
    if (o.options) return el('label', {}, `${name} `, choose(o.options, s[key], set, label));
    const input = write(s[key], set, { ...o, label });
    if (!o.examples && !o.wide) return el('label', {}, name && `${name} `, input, o.after ? ` ${o.after}` : '');
    const head = el('span', { className: 'fghead' }, el('span', { textContent: name }));
    if (o.examples) {
      const pick = el('select', {}, el('option', { value: '', textContent: '書き方の例…' }), ...o.examples.map((e) => el('option', { value: e, textContent: e })));
      pick.setAttribute('aria-label', `${name}の書き方の例`);
      pick.onchange = () => { input.value = [input.value.trim().replace(/[,、]$/, ''), pick.value].filter(Boolean).join(', '); pick.value = ''; set(input.value); input.focus(); later(0); };
      head.append(pick);
    }
    return el('div', { className: 'fgwide' }, head, input, o.note ? el('small', { textContent: o.note }) : null);
  }
  function items() {
    const list = spec().items;
    const rows = list.map((item, i) => {
      const t = ITEM[item.t];
      const more = { f: () => [el('label', {}, '範囲 ', write(item.d, (v) => { item.d = v; }, { size: 12, hint: '例: 0≦x≦3', label: 'x の範囲' })), el('label', {}, '外は ', choose(['かかない', '点線'], item.o2, (v) => { item.o2 = v; }, '範囲の外')), choose(STYLES, item.s, (v) => { item.s = v; }, '線の種類'), check('式を書く', item.l, (v) => { item.l = v; })],
        p: () => [check('軸まで点線', item.h, (v) => { item.h = v; }), check('白丸', item.o, (v) => { item.o = v; }), el('label', {}, '名前の位置 ', choose(['', ...SIDES], item.a, (v) => { item.a = v; }, '名前の位置'))],
        s: () => [choose(STYLES, item.s, (v) => { item.s = v; }, '線の種類'), check('矢印', item.a, (v) => { item.a = v; })], r: () => [] }[item.t]();
      const drop = button('消す', () => { list.splice(i, 1); form(); later(0); }, `この${t.name}を消す`);
      return el('li', {}, el('div', {}, el('b', { textContent: t.name }), write(item.e, (v) => { item.e = v; }, { hint: t.hint, label: t.name }), drop), more.length ? el('div', { className: 'fgmore' }, ...more) : null);
    });
    const adds = Object.entries(ITEM).map(([t, { name, start }]) => button(`＋${name}`, () => {
      list.push({ t, ...structuredClone(start) });
      form();
      const last = $('fgform').querySelector('#fgitems li:last-child input');
      last.focus();
      last.setSelectionRange(last.value.length, last.value.length);
    }, `${name}を足す`));
    return el('div', {}, el('ul', { id: 'fgitems' }, ...rows), el('div', { className: 'fgrow' }, ...adds));
  }
  function form() {
    $('fgkind').value = kind;
    $('fgform').replaceChildren(...FIELDS[kind].map((row) => {
      if (row === 'items') return items();
      const fields = row.map(field).filter(Boolean);
      return fields.length ? el('div', { className: 'fgrow' }, ...fields) : null;
    }).filter(Boolean));
  }

  // ---- 見本 ----
  function later(wait = DELAY) {
    clearTimeout(timer);
    timer = setTimeout(guard(draw), wait);
  }
  const say = (message) => { $('fgerr').textContent = message; $('fgview').classList.toggle('stale', !!message); $('fgput').disabled = !!message; };
  async function draw() {
    const mine = ++asked;
    try { makeFigure(spec()); } catch (e) { say(e.message); return; }
    say('');
    if (!$('fgview').firstChild) $('fgview').textContent = '組版しています…';
    const r = await api('POST', 'aside', { source: figurePage(spec()), variant: 'mondai' });
    if (mine !== asked || r.superseded) return;
    if (!r.pdf || r.errors.length) { say(`この図は組めません。図に書く文字に \\ や $ があれば、確かめてください。${r.errors[0] ? `（${r.errors[0].message}）` : ''}`); return; }
    const c = await picture(r.pdf, 1.35);
    if (mine === asked) $('fgview').replaceChildren(c);
  }

  $('fgkind').append(...Object.entries(KINDS).map(([k, name]) => el('option', { value: k, textContent: name })));
  $('fgplace').append(...PLACES.map((p) => el('option', { value: p, textContent: p })));
  $('fgkind').onchange = () => { kind = $('fgkind').value; form(); later(0); };
  $('figure').onclick = guard(() => {
    if (!app.current()) return;
    found = figureAt(app.text(), app.selection().from);
    if (found) { kind = found.spec.k; specs[kind] = structuredClone(found.spec); }
    $('fgtitle').textContent = found ? '図を直す' : '図・グラフを作る';
    $('fgput').textContent = found ? '図を入れかえる' : 'この教材に入れる';
    $('fgplaceline').hidden = !!found;
    $('fgview').replaceChildren();
    say('');
    form();
    $('fg').showModal();
    later(0);
  });
  $('fgclose').onclick = () => $('fg').close();
  $('fgput').onclick = guard(async () => {
    const src = app.text();
    try { makeFigure(spec()); } catch (e) { say(e.message); return; }
    if (found) {
      if (found.touched && !await confirmBox('いまの図は、この窓で作ったときと中身が違っています（手で直したか、前の版で作ったもの）。\n入れかえると、手で直したところは消えます。', '入れかえる')) return;
      const c = replaceFigure(found, spec());
      $('fg').close(); // 先に閉じる。あとだと、原稿に移したカーソルがボタンに戻る
      app.insert({ changes: [c], line: src.slice(0, c.from).split('\n').length });
      status('図を入れかえました。Ctrl+Z で取り消せます。');
    } else {
      $('fg').close();
      const block = figureText(spec(), $('fgplace').value);
      const at = app.selection().to;
      const [, pad, rest] = /^([ \t]*)([^\n]*)/.exec(src.slice(src.lastIndexOf('\n', at - 1) + 1)); // いまの行の字下げにそろえる
      const lines = block.split('\n').map((l, i) => (i || rest ? pad + l : l)).join('\n');
      const plan = planInsert(src, at, lines, ['tikz', ...(block.includes('\\dfrac') ? ['amsmath'] : [])]);
      app.insert({ changes: plan.changes });
      app.goTo(plan.cursor - lines.length + lines.indexOf('% 図') + 1); // 図の中。続けて押すと直せる
      status(`図を${plan.moved ? '本文の最後に' : ''}入れました。図の中にカーソルを置いて「図・グラフ」を押すと、直せます。`);
    }
  });
}
