// 「問題のストック」の窓。大問を部品として取っておき、単元・タグ・言葉で探して、いまの教材に入れる。
import { needsOf, pickPart, planStock, tagsOf } from '../app/stock.mjs';
import { snippetOf, outline } from '../app/outline.mjs';
import { picture } from './pdfview.js';
import { readable } from './readable.mjs';
import { UNIT_NAMES } from './units.mjs';
import { $, api, button, confirmBox, el, guard, notice, status } from './ui.js';

const plain = (s) => s.normalize('NFKC').toLowerCase();

// app: { current(), text(), selection(), insert(plan), refreshTrash() }
export function stock(app) {
  let items = [];
  let picked = null;
  let tag = '';
  let drawn = 0;
  let lastUnit = '';
  const pictures = new Map(); // 番号と版 → canvas

  const unitsOf = () => [...new Set(items.map((s) => s.unit).filter(Boolean))].sort((a, b) => UNIT_NAMES.indexOf(a) - UNIT_NAMES.indexOf(b) || a.localeCompare(b, 'ja'));
  async function load() {
    items = await api('GET', 'stock');
    const now = $('stunit').value;
    $('stunit').replaceChildren(el('option', { value: '', textContent: 'すべての単元' }), ...unitsOf().map((u) => el('option', { value: u, textContent: `${u}（${items.filter((s) => s.unit === u).length}）`, selected: u === now })));
    show();
  }

  function show() {
    const words = plain($('stsearch').value).split(/\s+/).filter(Boolean);
    const unit = $('stunit').value;
    const inUnit = items.filter((s) => !unit || s.unit === unit);
    const tags = [...new Set(inUnit.flatMap((s) => s.tags))].sort((a, b) => a.localeCompare(b, 'ja'));
    if (!tags.includes(tag)) tag = '';
    $('sttags').replaceChildren(...tags.map((t) => {
      const b = button(t, () => { tag = tag === t ? '' : t; show(); }, `タグ「${t}」で絞る`);
      b.setAttribute('aria-pressed', String(tag === t));
      return b;
    }));
    const list = inUnit.filter((s) => (!tag || s.tags.includes(tag)) && words.every((w) => plain([s.title, s.unit, s.tags.join(' '), s.from, s.body].join('\n')).includes(w)));
    $('stlist').replaceChildren(...list.map((s) => {
      const b = button('', () => pick(s));
      b.append(el('b', { textContent: s.title || '（題名なし）' }), el('small', { textContent: [s.unit, ...s.tags.map((t) => `#${t}`)].filter(Boolean).join('  ') }));
      b.setAttribute('aria-pressed', String(!!picked && picked.id === s.id));
      const li = el('li', {}, b);
      li.dataset.id = s.id;
      return li;
    }));
    $('stnone').hidden = list.length > 0;
    $('stnone').textContent = items.length ? 'あてはまる問題がありません。' : 'まだ何も入っていません。教材を開き、大問にカーソルを置いてから、上の「ストックに入れる」を押します。';
    if (!picked || !list.some((s) => s.id === picked.id)) pick(list[0] || null);
  }

  const pick = guard(async (s) => {
    picked = s;
    for (const li of $('stlist').children) li.firstChild.setAttribute('aria-pressed', String(!!s && li.dataset.id === s.id));
    $('stright').hidden = !s;
    if (!s) return;
    $('sttitle').textContent = s.title || '（題名なし）';
    $('stinfo').textContent = [s.unit, ...s.tags.map((t) => `#${t}`), s.from && `もと: ${s.from}`, s.date].filter(Boolean).join('　');
    await draw();
  });
  async function draw() {
    const mine = ++drawn;
    const s = picked;
    const variant = $('stkaitou').checked ? 'kaitou' : 'mondai';
    const key = `${s.id}:${s.mtime}:${variant}`;
    const box = $('stview');
    if (!pictures.has(key)) {
      box.textContent = '組版しています…';
      const r = await api('POST', 'aside', { stock: { body: s.body, preamble: s.preamble }, variant });
      if (mine !== drawn || r.superseded) return;
      if (!r.pdf || r.errors.length) { box.textContent = `この問題は、そのままでは組めません。${r.errors[0] ? `${r.errors[0].message}。${r.errors[0].fix}` : ''}`; return; }
      pictures.set(key, await picture(r.pdf));
    }
    if (mine === drawn) box.replaceChildren(pictures.get(key));
  }
  $('stkaitou').onchange = guard(async () => { if (picked) await draw(); });
  $('stsearch').oninput = show;
  $('stunit').onchange = show;

  $('stock').onclick = guard(async () => {
    const part = app.current() && pickPart(app.text(), app.selection());
    $('stadd').disabled = !part;
    $('stadd').title = part ? '' : '大問（\\daimon）にカーソルを置くか、入れたい行を選んでから開きます';
    $('stinsert').disabled = !app.current();
    await load();
    if (!$('st').open) $('st').showModal();
  });
  $('stclose').onclick = () => $('st').close();

  $('stinsert').onclick = guard(async () => {
    const plan = planStock(app.text(), app.selection().to, picked);
    if (plan.mondaitex && !await confirmBox('この教材は mondaitex を読み込んでいません。\n\\usepackage{mondaitex} も書き足して、入れますか？', '書き足して入れる')) return;
    $('st').close();
    app.insert(plan);
    status(`「${picked.title}」を${plan.line}行目に入れました。Ctrl+Z で取り消せます。`);
    if (plan.conflicts.length) notice(`${plan.conflicts.join('、')} は、この教材では別の意味で定義されています。入れた問題の見え方を確かめてください。`);
  });
  $('sttrash').onclick = guard(async () => {
    const { id, title } = picked;
    if (!await confirmBox(`「${title || '（題名なし）'}」をゴミ箱に入れますか？\n一覧の下の「ゴミ箱」から、いつでも元に戻せます。`, 'ゴミ箱に入れる')) return;
    await api('DELETE', `stock/${id}`);
    await load();
    await app.refreshTrash();
  });

  // ---- 入れる・題名などを直す ----
  let saving = null; // { id（直すとき）, body, preamble, from, date }
  function form(title, s, note) {
    $('sstitle').textContent = title;
    $('ssnote').textContent = note;
    $('ssname').value = s.title || '';
    $('ssunit').value = s.unit || '';
    $('sstags').value = (s.tags || []).join('、');
    $('ssunits').replaceChildren(...[...new Set([...unitsOf(), ...UNIT_NAMES])].map((u) => el('option', { value: u })));
    $('sstagset').textContent = [...new Set(items.flatMap((i) => i.tags))].slice(0, 12).join('、');
    $('sstagline').hidden = !$('sstagset').textContent;
    $('sserr').textContent = '';
    $('ss').showModal();
    $('ssname').select();
  }
  $('stadd').onclick = guard(() => {
    const src = app.text();
    const part = pickPart(src, app.selection());
    if (!part) return;
    const body = src.slice(part.from, part.to);
    const { preamble, unknown } = needsOf(src, body);
    const d = part.number !== null && outline(src).daimon.find((x) => x.number === part.number);
    const now = new Date();
    saving = { body, preamble, from: app.current().name, date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}` };
    form('ストックに入れる', { title: d ? readable(snippetOf(src, d), 40) : '', unit: lastUnit },
      `${d ? `大問${part.number}を、解答や配点ごと入れます。` : `選んだ${body.split('\n').length}行を入れます。`}${unknown.length ? `\n${unknown.join('、')} の命令を使っているときは、入れた先の教材でも読み込みが要ります。` : ''}`);
  });
  $('stedit').onclick = () => {
    saving = { ...picked };
    form('題名・単元・タグを直す', picked, '');
  };
  $('ss').querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter && ev.submitter.value === 'cancel') return;
    ev.preventDefault();
    try {
      const body = { ...saving, title: $('ssname').value.trim(), unit: $('ssunit').value.trim(), tags: tagsOf($('sstags').value) };
      const r = await api(saving.id ? 'PUT' : 'POST', saving.id ? `stock/${saving.id}` : 'stock', body);
      lastUnit = body.unit;
      picked = r;
      $('ss').close();
      $('stsearch').value = '';
      tag = '';
      await load();
      $('stunit').value = '';
      show();
      await pick(items.find((s) => s.id === r.id));
      status(`「${body.title}」をストックに${saving.id ? '保存し直しました' : '入れました'}。`);
    } catch (e) {
      $('sserr').textContent = e.message;
    }
  };
}
