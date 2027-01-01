// 「類題」の窓。カーソルのところの問題と同じ型の問題を、数を変えて答えつきで作り、選んで入れる。
import { pictures } from './pdfview.js';
import { makeProblems, planProblems, problemAt, problemsPage, SIZES, topic, TOPICS } from './ruidai.mjs';
import { $, api, button, confirmBox, el, guard, status } from './ui.js';

// app: { current(), text(), selection(), insert(plan) }
export function similar(app) {
  let pos = 0;
  let at = null; // カーソルのところの問題
  let list = []; // [{ q, a, on 入れる, view 見本 }]
  let seed = 0;
  let asked = 0;
  const id = () => $('rdtopic').value;
  const size = () => $('rdsize').value;
  const count = () => Math.min(20, Math.max(1, Math.round(Number($('rdcount').value)) || 1));
  const original = () => (at && at.id === id() ? [at.text] : []); // もとの問題と同じものは作らない
  const more = (n, avoid) => makeProblems(id(), n, { seed: ++seed, size: size(), avoid: [...original(), ...avoid] }).map((p) => ({ ...p, on: true, view: null }));

  function say(message) { $('rderr').textContent = message; }
  function show() {
    const on = list.filter((p) => p.on).length;
    $('rdlist').replaceChildren(...list.map((p, i) => {
      const box = el('input', { type: 'checkbox', checked: p.on });
      box.setAttribute('aria-label', `${i + 1}問目を入れる`);
      box.onchange = () => { p.on = box.checked; show(); $('rdlist').querySelectorAll('input')[i].focus(); };
      return el('li', { className: p.on ? '' : 'off' }, el('label', {}, box, ` ${i + 1}`), el('div', { className: 'rdview' }, p.view || '組版しています…'), button('取りかえる', async () => {
        const [next] = more(1, list.map((o) => o.q));
        if (!next) { say('この型では、これ以上ちがう問題を作れません。数の大きさを変えてみてください。'); return; }
        list[i] = { ...next, on: p.on };
        await draw();
        $('rdlist').querySelectorAll('button')[i]?.focus();
      }, 'この問題だけ、ほかの数で作り直す'));
    }));
    $('rdput').disabled = !on;
    $('rdput').textContent = on ? `${on}問を入れる` : '入れる';
  }
  // 見本は、まだ組んでいない問題だけを組む
  async function draw() {
    const mine = ++asked;
    say('');
    show();
    const todo = list.filter((p) => !p.view);
    if (!todo.length) return;
    const r = await api('POST', 'aside', { source: problemsPage(id(), todo), variant: 'kaitou' });
    if (mine !== asked || r.superseded) return;
    if (!r.pdf || r.errors.length) { say(`見本を組めませんでした。${r.errors[0] ? `（${r.errors[0].message}）` : ''}`); return; }
    const views = await pictures(r.pdf, 1.2);
    if (mine !== asked) return;
    todo.forEach((p, i) => { p.view = views[i] || null; });
    show();
  }
  async function renew() {
    const n = count();
    $('rdcount').value = n;
    list = more(n, []);
    await draw();
    if (list.length < n) say(`この型と数の大きさで作れるのは、${list.length}問までです。`);
  }
  function places() {
    const follow = !!at && at.follow && topic(id()).f;
    const [item] = $('rdplace').options;
    item.disabled = !follow;
    item.textContent = follow ? 'いまの小問のうしろに続ける' : 'いまの小問のうしろに続ける（式だけの小問のとき）';
    $('rdplace').options[1].textContent = at && at.daimon.number !== null ? 'いまの大問のうしろに、新しい大問で' : '本文の最後に、新しい大問で';
    $('rdplace').value = follow && at.id === id() ? 'item' : 'daimon';
  }

  const units = [...new Set(TOPICS.map((t) => t.unit))];
  $('rdtopic').append(...units.map((u) => el('optgroup', { label: u }, ...TOPICS.filter((t) => t.unit === u).map((t) => el('option', { value: t.id, textContent: t.name })))));
  $('rdsize').append(...Object.keys(SIZES).map((s) => el('option', { value: s, textContent: s, selected: s === 'ふつう' })));
  $('rdplace').append(el('option', { value: 'item' }), el('option', { value: 'daimon' }));
  $('rdtopic').onchange = guard(() => { places(); return renew(); });
  $('rdsize').onchange = guard(renew);
  $('rdcount').onchange = guard(async () => { // いまある問題は残して、増やす・減らす
    const n = count();
    $('rdcount').value = n;
    list = list.slice(0, n);
    if (list.length < n) list.push(...more(n - list.length, list.map((p) => p.q)));
    await draw();
    if (list.length < n) say(`この型と数の大きさで作れるのは、${list.length}問までです。`);
  });
  $('rdagain').onclick = guard(renew);
  $('similar').onclick = guard(async () => {
    if (!app.current()) return;
    pos = app.selection().from;
    at = problemAt(app.text(), pos);
    seed = Date.now() % 1e9;
    const where = at && (at.daimon.number === null ? '' : `大問${at.daimon.number}${at.item ? `の小問` : ''}`);
    $('rdfrom').textContent = at && at.id ? `カーソルのある${where || '問題'}は「${topic(at.id).name}」の型と見ました。違うときは、型を選び直してください。`
      : at ? `カーソルのある${where || '問題'}の型は、見分けられませんでした。作る型を選んでください。` : '問題の中にカーソルを置いて押すと、型を自動で選びます。いまは、作る型を選んでください。';
    if (at && at.id) $('rdtopic').value = at.id;
    $('rdpoints').value = at && at.form.points ? at.form.points : '';
    places();
    $('rd').showModal();
    await renew();
  });
  $('rdclose').onclick = () => $('rd').close();
  $('rd').addEventListener('close', () => { asked++; });
  $('rdput').onclick = guard(async () => {
    const chosen = list.filter((p) => p.on);
    const points = Math.max(0, Math.round(Number($('rdpoints').value)) || 0);
    const place = $('rdplace').value;
    const plan = planProblems(app.text(), pos, id(), chosen, place, { points, space: at ? at.form.space : '' });
    if (plan.mondaitex && !await confirmBox('この教材は mondaitex を読み込んでいません。\n\\usepackage{mondaitex} も書き足して、入れますか？', '書き足して入れる')) return;
    $('rd').close();
    app.insert(plan);
    status(`${chosen.length}問を${place === 'item' ? '小問のうしろに' : '新しい大問で'}入れました。Ctrl+Z で取り消せます。`);
  });
}
