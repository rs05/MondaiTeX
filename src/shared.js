// 「共有フォルダ」の窓。共有フォルダの教材を見て、自分の教材として複製する。共有フォルダには書き込まない。
import { pictures } from './pdfview.js';
import { $, api, el, button, guard, notice, status, when } from './ui.js';

const plain = (s) => s.normalize('NFKC').toLowerCase();
const PAGES = 6; // 見本に出すページ数

// app: { names() いまの教材の名前, done(name) 複製したあと }
export function shared(app) {
  let docs = [];
  let picked = null;
  let drawn = 0;
  let asked = 0;
  const views = new Map(); // 場所・日時・版 → { nodes, missing }

  const fail = (message) => { $('sherr').textContent = message; };
  function take({ path, docs: list, more }) {
    docs = list;
    $('shpath').value = path;
    $('shbody').hidden = !path;
    $('shnote').textContent = path ? `このフォルダには書き込みません。「複製して使う」で、自分の教材として写します。${more ? '（フォルダが多いので、途中までを出しています。もっと下のフォルダを選ぶと、全部出ます）' : ''}`
      : 'エクスプローラーで共有フォルダを開き、上の欄（アドレスバー）を押すと出る文字を写して、ここに貼り付けてください。このフォルダには書き込みません。';
    show();
  }
  async function load(ask) {
    const mine = ++asked;
    fail('');
    $('shnote').textContent = '共有フォルダを見ています…';
    $('shset').disabled = true;
    try {
      const r = await ask();
      if (mine === asked) take(r);
    } catch (e) {
      if (mine !== asked) return;
      docs = [];
      $('shbody').hidden = true;
      $('shnote').textContent = '';
      fail(e.message);
    } finally {
      if (mine === asked) $('shset').disabled = false;
    }
  }

  function show() {
    const words = plain($('shsearch').value).split(/\s+/).filter(Boolean);
    const list = docs.filter((d) => words.every((w) => plain(d.file).includes(w)));
    const folders = [...new Set(list.map((d) => d.folder))].sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }));
    $('shlist').replaceChildren(...folders.flatMap((f) => [...(f ? [el('li', { className: 'sub', textContent: f.replaceAll('/', ' › ') })] : []), ...list.filter((d) => d.folder === f).map((d) => {
      const b = button('', () => pick(d));
      b.append(el('b', { textContent: d.name }), ' ', el('small', { textContent: when(d.mtime) }));
      b.setAttribute('aria-pressed', String(!!picked && picked.file === d.file));
      const li = el('li', {}, b);
      li.dataset.file = d.file;
      return li;
    })]));
    $('shnone').hidden = list.length > 0;
    $('shnone').textContent = docs.length ? 'あてはまる教材がありません。' : 'このフォルダには、教材（.tex）がありません。';
    if (!picked || !list.some((d) => d.file === picked.file)) pick(null);
  }
  function freeName(name) {
    const used = new Set(app.names().map((n) => n.toLowerCase()));
    for (let i = 1; ; i++) { const n = i > 1 ? `${name.slice(0, 74)} (${i})` : name; if (!used.has(n.toLowerCase())) return n; }
  }
  const pick = guard(async (d) => {
    picked = d;
    drawn++;
    for (const li of $('shlist').children) if (li.dataset.file) li.firstChild.setAttribute('aria-pressed', String(!!d && li.dataset.file === d.file));
    $('shright').hidden = !d;
    fail('');
    if (!d) return;
    $('shtitle').textContent = d.name;
    $('shinfo').textContent = [d.folder.replaceAll('/', ' › '), `${when(d.mtime)} に更新`].filter(Boolean).join('　');
    $('shname').value = freeName(d.name);
    await draw();
  });
  async function draw() {
    const mine = ++drawn;
    const d = picked;
    const variant = $('shkaitou').checked ? 'kaitou' : 'mondai';
    const key = `${$('shpath').value}:${d.file}:${d.mtime}:${variant}`;
    const box = $('shview');
    if (!views.has(key)) {
      box.textContent = '組版しています…';
      let r;
      try { r = await api('POST', 'shared/view', { file: d.file, variant }); } catch (e) { if (mine === drawn) box.textContent = e.message; return; }
      if (mine !== drawn || r.superseded) return;
      const notes = [];
      if (r.missing.length) notes.push(el('p', { className: 'err', textContent: `見つからないファイルがあります: ${r.missing.join('、')}` }));
      if (r.errors.length || !r.pdf) notes.push(el('p', { className: 'err', textContent: `この教材には、組めないところがあります。${r.errors[0] ? `（${r.errors[0].message}）` : ''}複製すると、直せます。` }));
      views.set(key, [...notes, ...(r.pdf ? await pictures(r.pdf, 1, PAGES) : [])]);
    }
    if (mine === drawn) box.replaceChildren(...views.get(key));
  }

  $('shkaitou').onchange = guard(async () => { if (picked) await draw(); });
  $('shsearch').oninput = show;
  $('shplace').onsubmit = (ev) => { ev.preventDefault(); picked = null; load(() => api('PUT', 'shared', { path: $('shpath').value })); };
  $('shared').onclick = guard(async () => {
    const { shared: path } = await api('GET', 'settings');
    $('shpath').value = path;
    $('shbody').hidden = true;
    $('sh').showModal();
    if (!path) $('shpath').focus();
    await load(() => api('GET', 'shared'));
  });
  $('shclose').onclick = () => $('sh').close();
  $('sh').addEventListener('close', () => { asked++; drawn++; $('shset').disabled = false; });
  $('shcopy').onclick = async () => {
    fail('');
    $('shcopy').disabled = true;
    try {
      const r = await api('POST', 'shared/copy', { file: picked.file, name: $('shname').value.trim() });
      $('sh').close();
      await app.done(r.name);
      status(`「${r.name}」として複製しました。${r.made.length ? `使っているファイル${r.made.length}つも写しました。` : ''}`);
      const notes = [];
      if (r.renamed.length) notes.push(`同じ名前で中身の違うファイルがあったので、${r.renamed.map(([a, b]) => `${a} を ${b}`).join('、')} にしました。`);
      if (r.missing.length) notes.push(`共有フォルダに見つからなかったファイルがあります: ${r.missing.join('、')}`);
      if (notes.length) notice(notes.join(' '));
    } catch (e) {
      fail(e.message);
    } finally {
      $('shcopy').disabled = false;
    }
  };
}
