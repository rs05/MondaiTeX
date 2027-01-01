// 画面の共通の道具。通信、案内の表示、ボタン、小さなメニューと確認の窓。
export const $ = (id) => document.getElementById(id);
const token = new URLSearchParams(location.search).get('token') || '';

export async function api(method, route, body) {
  let res;
  try {
    res = await fetch(`/api/${route}`, {
      method, headers: { 'X-MondaiTeX-Token': token, 'Content-Type': body instanceof Blob ? 'application/octet-stream' : 'application/json' },
      body: body instanceof Blob ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new Error('MondaiTeX につながりません。start.bat の黒い画面が開いているか確かめてください。');
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

export function status(text, bad = false) {
  $('status').textContent = text;
  $('status').title = text;
  $('status').className = bad ? 'bad' : '';
}
export function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}
export const guard = (f) => async (...a) => { try { return await f(...a); } catch (e) { status(e.message, true); } };

// el('li', { className: 'x' }, '文字', 子, …)
export function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter((c) => c !== null && c !== undefined));
  return e;
}
export const button = (label, onclick, title = '') => el('button', { type: 'button', textContent: label, title, onclick: guard(onclick) });
export const when = (t) => new Date(t).toLocaleString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// anchor の下に出す小さなメニュー。items は [[表示, 押したときの関数], …]
let closeMenu = null;
export function menu(anchor, items) {
  if (closeMenu) { const same = closeMenu.anchor === anchor; closeMenu(); if (same) return; }
  const box = el('div', { className: 'menu' }, ...items.map(([label, f]) => button(label, () => { closeMenu(); return f(); })));
  box.setAttribute('role', 'menu');
  for (const b of box.children) b.setAttribute('role', 'menuitem');
  const r = anchor.getBoundingClientRect();
  document.body.append(box);
  box.style.left = `${Math.max(4, Math.min(r.right - box.offsetWidth, window.innerWidth - box.offsetWidth - 4))}px`;
  box.style.top = `${r.bottom + box.offsetHeight + 4 > window.innerHeight ? r.top - box.offsetHeight - 2 : r.bottom + 2}px`;
  const outside = (ev) => { if (!box.contains(ev.target) && !anchor.contains(ev.target)) closeMenu(); };
  const key = (ev) => {
    const list = [...box.children];
    const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (step) { ev.preventDefault(); list[(list.indexOf(document.activeElement) + step + list.length) % list.length].focus(); }
    if (ev.key === 'Escape') { ev.preventDefault(); closeMenu(); anchor.focus(); }
  };
  closeMenu = () => {
    box.remove();
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', key, true);
    closeMenu = null;
  };
  closeMenu.anchor = anchor;
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', key, true);
  box.firstElementChild.focus();
}

// はい・いいえを聞く。押したボタンが「はい」なら true
export function confirmBox(message, yes) {
  const dlg = el('dialog', { className: 'confirm' }, el('p', { textContent: message }));
  const ok = el('button', { type: 'button', className: 'primary', textContent: yes });
  const no = el('button', { type: 'button', textContent: 'やめる' });
  dlg.append(el('menu', {}, no, ok));
  document.body.append(dlg);
  return new Promise((resolve) => {
    let answer = false;
    ok.onclick = () => { answer = true; dlg.close(); };
    no.onclick = () => dlg.close();
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    dlg.showModal();
    no.focus();
  });
}
