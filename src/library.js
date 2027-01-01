// 左の教材一覧。開く・探す・複製・名前の変更・履歴・ゴミ箱。
import { $, api, button, confirmBox, el, guard, menu, status, when } from './ui.js';

const plain = (s) => s.normalize('NFKC').toLowerCase();

// app: { current(), open(name, line), newDoc(from), showHistory(name), exclusive(f), closeDoc() }
export function library(app) {
  let found = new Map(); // 本文で見つかった教材 → 見つかった行
  let asked = 0;
  let searchTimer = 0;

  async function refresh() {
    const docs = await api('GET', 'documents');
    $('docs').replaceChildren(...docs.map((d) => {
      const main = button('', () => app.open(d.name), `「${d.name}」を開く`);
      main.className = 'doc';
      main.append(el('span', { textContent: d.name }), el('small', { textContent: when(d.mtime) }));
      const more = button('操作', () => menu(more, [
        ['複製する', () => app.newDoc(d.name)],
        ['名前を変える', () => rename(d.name)],
        ['履歴を見る', () => app.showHistory(d.name)],
        ['ゴミ箱に入れる', () => trash(d.name)],
      ]), `「${d.name}」を複製・名前の変更・履歴・削除`);
      more.className = 'more';
      more.setAttribute('aria-haspopup', 'menu');
      const li = el('li', {}, main, more, el('ul', { className: 'hits' }));
      li.dataset.name = d.name;
      return li;
    }));
    mark();
    filter();
    await countTrash();
    return docs;
  }

  function mark() {
    const now = app.current();
    $('docname').textContent = now ? now.name : '';
    $('docname').title = $('docname').textContent;
    for (const li of $('docs').children) li.classList.toggle('current', !!now && li.dataset.name === now.name);
  }

  // 空白で区切った語をすべて、名前か本文に含むものを出す。全角と半角、大文字と小文字は区別しない。
  function filter() {
    const words = plain($('search').value).split(/\s+/).filter(Boolean);
    let n = 0;
    for (const li of $('docs').children) {
      const { name } = li.dataset;
      const hits = (words.length && found.get(name)) || [];
      li.hidden = !words.every((w) => plain(name).includes(w)) && !found.has(name);
      if (!li.hidden) n++;
      li.querySelector('.hits').replaceChildren(...hits.map((h) => el('li', {}, button(`${h.line}行目 ${h.text}`, () => app.open(name, h.line), `「${name}」の${h.line}行目へ`))));
    }
    $('nodocs').hidden = n > 0;
  }
  const searchBody = guard(async () => {
    const mine = ++asked;
    const q = $('search').value;
    const list = q.trim() ? await api('GET', `search?q=${encodeURIComponent(q)}`) : [];
    if (mine !== asked) return;
    found = new Map(list.map((d) => [d.name, d.hits]));
    filter();
  });
  $('search').oninput = () => {
    found = new Map();
    asked++;
    filter();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(searchBody, 250);
  };

  // ---- 名前の変更 ----
  function rename(name) {
    $('rentitle').textContent = `「${name}」の名前を変える`;
    $('newname').value = name;
    $('renerr').textContent = '';
    $('ren').showModal();
    $('newname').select();
    $('ren').querySelector('form').onsubmit = async (ev) => {
      if (ev.submitter && ev.submitter.value === 'cancel') return;
      ev.preventDefault();
      try {
        const to = $('newname').value.trim();
        await app.exclusive(async () => {
          const r = await api('PUT', `documents/${encodeURIComponent(name)}/name`, { name: to });
          const now = app.current();
          if (now && now.name === name) now.name = r.name;
        });
        $('ren').close();
        await refresh();
        status(`名前を「${to}」に変えました。履歴と並べ方も引き継いでいます。`);
      } catch (e) {
        $('renerr').textContent = e.message;
      }
    };
  }

  // ---- ゴミ箱 ----
  async function countTrash() {
    const n = (await api('GET', 'trash')).length;
    $('trash').textContent = n ? `ゴミ箱（${n}）` : 'ゴミ箱';
  }
  async function trash(name) {
    if (!await confirmBox(`「${name}」をゴミ箱に入れますか？\n履歴もいっしょに移り、「ゴミ箱」からいつでも元に戻せます。保存した印刷用PDFは消えません。`, 'ゴミ箱に入れる')) return;
    await app.exclusive(() => api('DELETE', `documents/${encodeURIComponent(name)}`));
    const now = app.current();
    const own = now && now.name === name;
    if (own) app.closeDoc();
    const docs = await refresh();
    if (own) { if (docs.length) await app.open(docs[0].name); else await app.newDoc(); }
    status(`「${name}」をゴミ箱に入れました。一覧の下の「ゴミ箱」から戻せます。`);
  }
  async function showTrash() {
    const list = await api('GET', 'trash');
    $('trnote').textContent = list.length ? '「戻す」を押すと、履歴といっしょに元に戻ります。' : 'ゴミ箱は空です。';
    $('trempty').hidden = !list.length;
    $('trlist').replaceChildren(...list.map((t) => el('li', {},
      el('span', { className: 'grow' }, t.name, el('small', { textContent: `${when(t.time)} に消した${t.kind === 'stock' ? '問題（ストック）' : '教材'}` })),
      button('戻す', async () => {
        const r = await api('POST', `trash/${t.id}`);
        $('tr').close();
        await refresh();
        if (t.kind === 'doc') await app.open(r.name);
        if (t.kind === 'stock') return status(`「${r.name}」をストックに戻しました。`);
        status(r.name === t.name ? `「${r.name}」を元に戻しました。` : `同じ名前の教材があるので、「${r.name}」として戻しました。`);
      }),
      button('完全に消す', async () => {
        if (!await confirmBox(`「${t.name}」を完全に消しますか？ 履歴も消え、元に戻せません。`, '完全に消す')) return;
        await api('DELETE', `trash/${t.id}`);
        await countTrash();
        await showTrash();
      }))));
    if (!$('tr').open) $('tr').showModal();
  }
  $('trash').onclick = guard(showTrash);
  $('trclose').onclick = () => $('tr').close();
  $('trempty').onclick = guard(async () => {
    const list = await api('GET', 'trash');
    if (!await confirmBox(`ゴミ箱の${list.length}件を完全に消しますか？ 履歴も消え、元に戻せません。`, 'すべて完全に消す')) return;
    for (const t of list) await api('DELETE', `trash/${t.id}`);
    await countTrash();
    await showTrash();
  });

  return { refresh, mark, countTrash };
}
