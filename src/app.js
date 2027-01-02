import { basicSetup } from 'codemirror';
import { snippet } from '@codemirror/autocomplete';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { indentWithTab } from '@codemirror/commands';
import { StreamLanguage } from '@codemirror/language';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { hasPackage, planInsert, planSnippet } from './insert.mjs';
import { latexMode } from './latex.mjs';
import { autoMode, DEFAULT_SPLIT, splitAt } from './layout.mjs';
import { complete, SNIPPETS } from './snippets.mjs';
import { lineAt, placeOf, refineLine, textAt } from './sync.mjs';
import { prepareImage } from './image.js';
import { $, api, button, el, guard, notice, status } from './ui.js';
import { library } from './library.js';
import { settings } from './settings.js';
import { points } from './points.js';
import { printing } from './print.js';
import { openPdf } from './pdfview.js';
import { stock } from './stock.js';
import { figures } from './figures.js';
import { similar } from './similar.js';
import { shared } from './shared.js';

const DELAY = 800;

let current = null; // { name, rev }
let variant = 'mondai';
let timer = 0;
let dirty = false;
let saving = Promise.resolve();
let compileSeq = 0;

// ---- エディタ ----
const latex = StreamLanguage.define(latexMode);
// 部品を入れる。足りない \usepackage があれば先に足す。
function insertItem(v, item, range, opts, completion) {
  const plan = planSnippet(v.state.doc.toString(), range, item, opts);
  let { from, to } = plan;
  if (plan.pkg) {
    const tr = v.state.update({ changes: plan.pkg, userEvent: 'input.complete' });
    v.dispatch(tr);
    [from, to] = [tr.changes.mapPos(from, 1), tr.changes.mapPos(to, 1)];
  }
  snippet(plan.template)(v, completion, from, to);
  v.focus();
  return plan;
}
const extensions = [
  basicSetup, keymap.of([indentWithTab, { key: 'F8', run: () => { showInPdf(); return true; } }]), latex, latex.data.of({ autocomplete: (ctx) => complete(ctx, insertItem) }), lintGutter(), EditorView.lineWrapping,
  EditorView.updateListener.of((u) => {
    if (!u.docChanged) return;
    dirty = true;
    schedule();
  }),
  EditorView.domEventHandlers({
    paste(ev) {
      // Excel や Word は文字と一緒に画像も渡してくる。文字があるときは普通の貼り付けにする。
      const files = [...ev.clipboardData.files];
      if (!files.length || ev.clipboardData.getData('text/plain')) return false;
      ev.preventDefault();
      addImages(files);
      return true;
    },
    drop(ev, v) {
      const files = [...ev.dataTransfer.files];
      if (!files.length) return false;
      ev.preventDefault();
      const pos = v.posAtCoords({ x: ev.clientX, y: ev.clientY });
      if (pos !== null) v.dispatch({ selection: { anchor: pos } });
      addImages(files);
      return true;
    },
  }),
];
const view = new EditorView({ parent: $('editor'), state: EditorState.create({ extensions: [EditorState.readOnly.of(true)] }) });
const text = () => view.state.doc.toString();

// ---- 画像 ----
let adding = Promise.resolve();
function addImages(files) {
  const doc = current;
  adding = adding.then(guard(async () => {
    if (!doc) return;
    for (const f of files) {
      status('画像を入れています…');
      const { file } = await api('POST', `images?name=${encodeURIComponent(f.name || '')}`, await prepareImage(f));
      if (doc !== current) throw new Error(`教材を切り替えたので、画像は保存だけしました（documents/${file}）。`);
      const plan = planInsert(text(), view.state.selection.main.head, `\\includegraphics[width=.5\\linewidth]{${file}}`);
      view.dispatch({ changes: plan.changes, selection: { anchor: plan.cursor }, scrollIntoView: true, userEvent: 'input.paste' });
      if (plan.moved) notice('カーソルが本文の外にあったので、画像は本文の最後に入れました。');
    }
    view.focus();
  }));
}
// 編集画面の外に落としたとき、ブラウザがそのファイルを開いて画面が消えるのを防ぐ。
window.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) ev.preventDefault(); });
window.addEventListener('drop', (ev) => {
  if (ev.defaultPrevented || !ev.dataTransfer.files.length) return;
  ev.preventDefault();
  status('画像は、編集画面の入れたい行に落としてください。', true);
});

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    // 日本語の変換中は組版しない。確定してから改めて待つ。
    if (view.composing) return schedule();
    update();
  }, DELAY);
}

// 保存と入れちがいにならないように、いまの内容を保存してから f を行う（名前の変更など）
async function exclusive(f) {
  await save();
  const run = saving.catch(() => {}).then(f);
  saving = run.catch(() => {});
  return run;
}

// 保存は順番に行い、あとから来た保存が古い rev を使わないようにする。
function save() {
  const doc = current;
  saving = saving.catch(() => {}).then(async () => {
    if (!dirty || !doc || doc !== current) return;
    const source = text();
    dirty = false;
    try {
      const r = await api('PUT', `documents/${encodeURIComponent(doc.name)}`, { source, rev: doc.rev });
      doc.rev = r.rev;
      if (r.historyFailed) notice('保存はできましたが、前の版を履歴に残せませんでした。ディスクの空きを確かめてください。');
    } catch (e) {
      dirty = true;
      throw e;
    }
  });
  return saving;
}

const update = guard(async () => {
  if (!current) return;
  clearTimeout(timer);
  const seq = ++compileSeq;
  const doc = current;
  showOwnButtons();
  pointsPanel.refresh();
  let saveError = null;
  await save().catch((e) => { saveError = e; });
  status('組版しています…');
  const r = await api('POST', 'compile', { name: doc.name, source: text(), variant });
  if (r.superseded || seq !== compileSeq || doc !== current) return;
  showErrors(r.errors, r.warnings);
  if (r.pdf) await showPdf(r, seq);
  $('preview').classList.toggle('stale', !r.pdf);
  if (seq !== compileSeq) return;
  if (saveError) status(saveError.message, true);
  else if (r.errors.length) status(`エラーが${r.errors.length}件あります${shownMode() === 'pdf' ? '（「左右」か「上下」にすると説明が出ます）' : ''}`, true);
  else status(`保存しました・${(r.ms / 1000).toFixed(1)}秒で更新${r.warnings.length ? `（確かめたい所が${r.warnings.length}件）` : ''}`);
});

// 下の一覧と、行の印。warnings は、PDFはできるが思った通りに出ていないかもしれないもの。
function showErrors(errors, warnings = []) {
  const doc = view.state.doc;
  const items = [...errors, ...warnings.map((w) => ({ ...w, warning: true }))];
  const lineOf = (e) => doc.line(Math.min(Math.max(e.at, 1), doc.lines));
  const place = (e) => (e.line ? `${e.file ? `${e.file} の` : ''}${e.line}行目: ` : '');
  view.dispatch(setDiagnostics(view.state, items.filter((e) => e.at).map((e) => {
    const l = lineOf(e);
    return { from: l.from, to: l.to, severity: e.warning ? 'warning' : 'error', message: `${e.file ? place(e) : ''}${e.message}${e.fix ? `\n${e.fix}` : ''}` };
  }).sort((a, b) => a.from - b.from)));
  $('errors').hidden = !items.length;
  $('errors').replaceChildren(...items.map((e) => {
    const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const b = document.createElement('button');
    b.append(el('b', place(e) + e.message));
    if (e.fix) b.append(el('span', e.fix));
    b.onclick = () => {
      if (!e.at) return;
      view.dispatch({ selection: { anchor: lineOf(e).from }, scrollIntoView: true });
      view.focus();
    };
    const li = document.createElement('li');
    li.className = e.warning ? 'warning' : '';
    li.append(b);
    if (e.detail) {
      const d = document.createElement('details');
      d.open = !!e.unknown;
      d.append(el('summary', 'TeX の元の文'), el('pre', e.detail));
      li.append(d);
    }
    return li;
  }));
}

// ---- プレビュー。変わったページを裏で描き終えてから差し替え、スクロール位置を保つ ----
// いま右に出ているもの。sync は行との対応、pages はページごとの { mark, canvas, width・height（pt）, texts（文字の場所） }
let shown = { sync: [], pages: [], full: 0, ratio: 0 };
let latest = null; // いちばん新しいPDF { data, sync, marks }。幅が変わったときに、組み直さずに描き直す
let drawing = 0;
let drawnWidth = 0;
function showPdf({ pdf, sync, pages }, seq) {
  latest = { data: pdf, sync, marks: pages };
  return draw(seq);
}

const MAX_ZOOM = 1.5 * 96 / 72; // 広い画面でも、実物の1.5倍より大きくしない
// seq は、あとから次の組版が始まっていたらやめるための番号（描き直しでは null）
async function draw(seq = null) {
  const { data, sync, marks } = latest;
  const mine = ++drawing;
  const late = () => mine !== drawing || (seq !== null && seq !== compileSeq);
  const box = $('preview');
  const ratio = window.devicePixelRatio || 1;
  const fit = () => Math.max(box.clientWidth - 32, 200);
  let full = fit();
  // 印（app/pages.js）が前と同じページは、描いてあるものをそのまま使う
  const old = !opened && shown.full === full && shown.ratio === ratio ? shown.pages.filter((p) => p.mark && p.canvas.parentNode === box) : [];
  const pages = marks.map((m) => { const i = m ? old.findIndex((p) => p.mark === m) : -1; return i < 0 ? null : old.splice(i, 1)[0]; });
  if (!pages.length || pages.includes(null)) {
    const task = openPdf(data);
    const pdf = await task.promise;
    try {
      const known = pdf.numPages === marks.length;
      if (!known) pages.splice(0, pages.length, ...Array(pdf.numPages).fill(null));
      for (let i = 0; i < pdf.numPages; i++) {
        if (pages[i]) continue;
        const page = await pdf.getPage(i + 1);
        const size = page.getViewport({ scale: 1 });
        if (late()) return;
        if (!i) {
          firstPage(size);
          full = fit();
        }
        const top = page.view[3];
        const texts = (await page.getTextContent()).items.filter((t) => t.str.trim() && t.width > 0)
          .map((t) => [t.str, t.transform[4], top - t.transform[5] - t.height, t.width, t.height * 1.3]);
        const viewport = page.getViewport({ scale: Math.min(full / size.width, MAX_ZOOM) * ratio });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `min(100%, ${size.width * MAX_ZOOM}px)`;
        await page.render({ canvas, viewport }).promise;
        if (late()) return;
        pages[i] = { mark: known ? marks[i] : null, canvas, width: size.width, height: size.height, texts };
      }
    } finally {
      await task.destroy();
    }
  }
  if (late()) return;
  drawnWidth = full;
  const { scrollTop, scrollLeft } = box;
  box.querySelector('.mark')?.remove();
  pages.forEach(({ canvas }, i) => {
    const now = box.children[i];
    if (now === canvas) return;
    if (now && !pages.some((p) => p.canvas === now)) now.replaceWith(canvas); else box.insertBefore(canvas, now || null);
  });
  while (box.children.length > pages.length) box.lastChild.remove();
  box.scrollTo(scrollLeft, scrollTop);
  shown = { sync, pages, full, ratio };
}

// ---- 並べ方 ----
let layout = {}; // この教材で覚えているもの { mode, side, stack }。mode は自分で選んだときだけ
let opened = false; // 開いたばかりで、用紙の向きがまだわからない
let editMode = 'side'; // 編集画面が出ている並べ方のうち、最後に使ったもの
const shownMode = () => $('work').dataset.mode;

function applyMode(mode) {
  $('work').dataset.mode = mode;
  for (const m of ['side', 'stack', 'pdf']) $(`m-${m}`).setAttribute('aria-pressed', String(m === mode));
  if (mode === 'pdf') return;
  editMode = mode;
  const split = layout[mode] || DEFAULT_SPLIT[mode];
  $('work').style.setProperty('--split', split);
  $('split').setAttribute('aria-orientation', mode === 'side' ? 'vertical' : 'horizontal');
  $('split').setAttribute('aria-valuenow', Math.round(split * 100));
}
function restoreLayout(saved) {
  layout = { ...saved };
  opened = true;
  applyMode(layout.mode || editMode);
}
function firstPage({ width, height }) {
  if (!opened) return;
  opened = false;
  if (!layout.mode) applyMode(autoMode(width, height));
  else if (layout.mode === 'pdf') editMode = autoMode(width, height);
}
const saveLayout = guard(async () => {
  if (current) await api('PUT', `documents/${encodeURIComponent(current.name)}/layout`, layout);
});
for (const m of ['side', 'stack', 'pdf']) {
  $(`m-${m}`).onclick = () => {
    layout.mode = m;
    applyMode(m);
    saveLayout();
  };
}

// 境目。ドラッグか矢印キーで動かし、ダブルクリックで初めの割合に戻す。
const MIN_PANE = { side: 260, stack: 150 };
function moveSplit(pos) {
  const mode = shownMode();
  const box = $('work').getBoundingClientRect();
  const bar = $('split').getBoundingClientRect();
  const total = mode === 'side' ? box.width - bar.width : box.height - bar.height;
  layout[mode] = splitAt(pos, total, MIN_PANE[mode]);
  applyMode(mode);
}
const leftSize = () => { const r = $('left').getBoundingClientRect(); return shownMode() === 'side' ? r.width : r.height; };
$('split').addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  ev.preventDefault();
  const at = (e) => (shownMode() === 'side' ? e.clientX : e.clientY);
  const offset = leftSize() - at(ev);
  let moved = false;
  const move = (e) => { moved = true; moveSplit(at(e) + offset); };
  const end = () => {
    $('split').removeEventListener('pointermove', move);
    $('split').removeEventListener('pointerup', end);
    $('split').removeEventListener('pointercancel', end);
    if (moved) saveLayout();
  };
  $('split').setPointerCapture(ev.pointerId);
  $('split').addEventListener('pointermove', move);
  $('split').addEventListener('pointerup', end);
  $('split').addEventListener('pointercancel', end);
});
$('split').addEventListener('keydown', (ev) => {
  const step = { ArrowLeft: -24, ArrowUp: -24, ArrowRight: 24, ArrowDown: 24 }[ev.key];
  if (!step) return;
  ev.preventDefault();
  moveSplit(leftSize() + step);
  saveLayout();
});
$('split').addEventListener('dblclick', () => {
  delete layout[shownMode()];
  applyMode(shownMode());
  saveLayout();
});

// PDFの欄の幅が変わったら、見ている場所を保って伸び縮みさせ、落ち着いてからくっきり描き直す。
let paneWidth = 0;
let redrawTimer = 0;
new ResizeObserver(([e]) => {
  const width = e.contentRect.width;
  const box = e.target;
  if (!box.isConnected) return; // 終了したあと
  if (paneWidth && box.firstElementChild) box.scrollTop *= width / paneWidth;
  paneWidth = width;
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(() => {
    if (latest && box.isConnected && Math.abs(box.clientWidth - 32 - drawnWidth) > 1) guard(draw)();
  }, 200);
}).observe($('preview'));

// ---- PDFと原稿の行き来 ----
$('preview').addEventListener('dblclick', (ev) => {
  const canvases = [...$('preview').querySelectorAll('canvas')];
  const page = canvases.indexOf(ev.target);
  if (page < 0) return;
  const k = shown.pages[page].width / canvases[page].clientWidth;
  const [x, y] = [ev.offsetX * k, ev.offsetY * k];
  const line = lineAt(shown.sync, page, x, y);
  if (!line) return status('この場所に対応する行が見つかりません。', true);
  const { doc } = view.state;
  const n = refineLine(doc.toString().split('\n'), line, textAt(shown.pages[page].texts, x, y));
  if (shownMode() === 'pdf') applyMode(editMode); // 原稿が隠れていたら出す。覚えた並べ方は変えない
  goLine(n);
});

function showInPdf() {
  const at = placeOf(shown.sync, view.state.doc.lineAt(view.state.selection.main.head).number);
  const canvas = at && $('preview').querySelectorAll('canvas')[at.page];
  if (!canvas) return status('PDFの中に対応する場所が見つかりません。', true);
  const box = $('preview');
  const k = canvas.clientWidth / shown.pages[at.page].width;
  const mark = document.createElement('div');
  mark.className = 'mark';
  mark.style.left = `${canvas.offsetLeft + at.x * k - 4}px`;
  mark.style.top = `${canvas.offsetTop + at.y * k - 4}px`;
  mark.style.width = `${at.w * k + 8}px`;
  mark.style.height = `${at.h * k + 8}px`;
  box.querySelector('.mark')?.remove();
  box.append(mark);
  box.scrollTo({ top: canvas.offsetTop + at.y * k - box.clientHeight / 3 });
  setTimeout(() => mark.remove(), 2000);
}
$('locate').onclick = showInPdf;

// ---- 入力ボタン ----
const MONDAITEX = 'mondaitex';
for (const item of SNIPPETS.filter((s) => s.button)) {
  const own = (item.needs || []).includes(MONDAITEX);
  const b = button(item.button, () => {
    if (!current) return;
    const { from, to } = view.state.selection.main;
    const plan = insertItem(view, item, { from, to });
    if (plan.moved) notice('カーソルが本文の外にあったので、本文の最後に入れました。');
  }, `${item.detail}を入れる。Tab で次の欄に移ります`);
  $(own ? 'ownbuttons' : 'buttons').append(b);
}
$('image').onclick = () => $('imagefile').click();
$('imagefile').onchange = () => {
  addImages([...$('imagefile').files]);
  $('imagefile').value = '';
};
// 大問・解答などは、mondaitex を読み込んでいる教材でだけ使える。
const showOwnButtons = () => { $('ownbuttons').hidden = !hasPackage(text(), MONDAITEX); };

const set = settings({ resized: () => view.requestMeasure() });

// ---- 大問と配点 ----
const edit = (changes) => view.dispatch({ changes, userEvent: 'input' });
async function setTotal(n) {
  if (n) layout.total = n; else delete layout.total;
  await saveLayout();
  pointsPanel.refresh();
}
const pointsPanel = points({ text, edit, goLine, setTotal, total: () => layout.total || 0 });

// ---- 窓から原稿に入れるもの ----
const selection = () => { const { from, to } = view.state.selection.main; return { from, to }; };
function insertPlan({ changes, line }) {
  edit(changes);
  if (line) goLine(line);
}
figures({
  current: () => current, text, selection, insert: insertPlan,
  goTo: (pos) => { view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) }); view.focus(); },
});
similar({ current: () => current, text, selection, insert: insertPlan });
stock({ current: () => current, text, selection, insert: insertPlan, refreshTrash: () => refreshTrash() });

// ---- 教材 ----
const { refresh: refreshList, mark: markCurrent, countTrash: refreshTrash } = library({
  current: () => current, open, newDoc, showHistory, exclusive, closeDoc,
});
shared({
  names: () => [...$('docs').children].map((li) => li.dataset.name),
  async done(name) { await refreshList(); await open(name); },
});
function toggleList(on) {
  $('side').hidden = !on;
  $('list').setAttribute('aria-expanded', String(on));
}
$('list').onclick = () => toggleList($('side').hidden);

// 消した教材を閉じる。次の教材を開くまで書きこめないようにする
function closeDoc() {
  clearTimeout(timer);
  opening++;
  current = null;
  dirty = false;
  latest = null;
  compileSeq++;
  view.setState(EditorState.create({ extensions: [EditorState.readOnly.of(true)] }));
  $('errors').hidden = true;
  $('preview').replaceChildren();
  markCurrent();
}

function goLine(n) {
  const l = view.state.doc.line(Math.min(Math.max(n, 1), view.state.doc.lines));
  view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
  view.focus();
}

// line があれば、その行へ移る
let opening = 0;
async function open(name, line) {
  if (line && current && current.name === name) return goLine(line);
  const mine = ++opening;
  let d;
  do {
    await save();
    d = await api('GET', `documents/${encodeURIComponent(name)}`);
    if (mine !== opening) return; // 読んでいる間に、別の教材が選ばれた
  } while (dirty); // 読んでいる間に、いまの教材が書きかえられた。保存してから開く
  current = { name: d.name, rev: d.rev };
  view.setState(EditorState.create({ doc: d.source, extensions }));
  showErrors([]); // 前の教材のエラーを残さない
  dirty = false;
  notice(!d.converted ? '' : `${d.converted.from} のファイルだったので UTF-8 に変換しました。元のファイルは「${d.converted.backup}」として documents フォルダに残してあります。`);
  markCurrent();
  latest = null;
  drawing++;
  restoreLayout(d.layout);
  $('preview').replaceChildren();
  $('preview').scrollTo(0, 0);
  if (line) goLine(line);
  await update();
}

let copyFrom = null;
async function newDoc(from = null) {
  copyFrom = from;
  $('dlgtitle').textContent = from ? `「${from}」を複製` : '新しい教材';
  $('tpls').hidden = !!from;
  const tpls = await api('GET', 'templates');
  const choice = (t, checked) => {
    const r = el('input', { type: 'radio', name: 'tpl', value: t.id, checked });
    return [el('label', {}, r, ` ${t.title} `, el('small', { textContent: t.note })), r];
  };
  const units = tpls.filter((t) => t.unit);
  const rows = tpls.filter((t) => !t.unit).map((t, i) => choice(t, i === 0)[0]);
  if (units.length) {
    // 単元のあるものは1行にまとめて、単元を選んでもらう。選んだ単元のテンプレートが、その行の値になる
    const [label, r] = choice(units[0], false);
    const pick = el('select', { id: 'tplunit', ariaLabel: '単元' }, ...units.map((t) => el('option', { value: t.id, textContent: t.unit })));
    pick.onchange = pick.onpointerdown = () => { r.value = pick.value; r.checked = true; };
    rows.push(label, pick);
  }
  $('tpls').replaceChildren($('tpls').querySelector('legend'), ...rows);
  $('name').value = from ? `${from.slice(0, 74)}のコピー` : '';
  $('dlgerr').textContent = '';
  $('dlg').showModal();
  $('name').select();
}

$('dlg').querySelector('form').addEventListener('submit', async (ev) => {
  if (ev.submitter && ev.submitter.value === 'cancel') return;
  ev.preventDefault();
  $('create').disabled = true;
  try {
    const name = $('name').value.trim();
    await save();
    await api('POST', 'documents', copyFrom ? { name, from: copyFrom } : { name, template: document.querySelector('input[name=tpl]:checked').value });
    $('dlg').close();
    await refreshList();
    await open(name);
  } catch (e) {
    $('dlgerr').textContent = e.message;
  } finally {
    $('create').disabled = false;
  }
});

$('new').onclick = guard(() => newDoc());

// ---- 履歴。前の版を見て、編集画面に戻す（戻す前の内容も、保存のときに履歴に残る） ----
let picked = null; // { name, source }
async function showHistory(name) {
  await save();
  const url = `documents/${encodeURIComponent(name)}`;
  const list = await api('GET', `${url}/history`);
  const now = new Set(list.length ? (await api('GET', url)).source.split('\n') : []);
  picked = null;
  $('restore').disabled = true;
  $('histitle').textContent = `「${name}」の履歴`;
  $('hisnote').textContent = list.length ? '版を選ぶと中身が出ます。色のついた行は、いまの教材にない行です。' : 'まだ前の版はありません。書きかえて保存されると、ここに残ります。';
  $('hissrc').replaceChildren();
  $('versions').replaceChildren(...list.map((v) => {
    const li = document.createElement('li');
    const b = button(new Date(v.time).toLocaleString('ja-JP'), async () => {
      const { source } = await api('GET', `${url}/history/${v.id}`);
      picked = { name, source };
      for (const o of $('versions').querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b));
      $('hissrc').replaceChildren(...source.split('\n').map((line) => {
        const div = document.createElement('div');
        div.textContent = line || ' ';
        if (!now.has(line)) div.className = 'gone';
        return div;
      }));
      $('hissrc').querySelector('.gone')?.scrollIntoView({ block: 'center' });
      $('restore').disabled = false;
    }, 'この版の中身を見る');
    li.append(b);
    return li;
  }));
  $('his').showModal();
}
$('hisclose').onclick = () => $('his').close();
$('restore').onclick = guard(async () => {
  const { name, source } = picked;
  $('his').close();
  if (!current || current.name !== name) await open(name);
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source }, selection: { anchor: 0 }, scrollIntoView: true });
  await update();
  notice('前の版に戻しました。Ctrl+Z か履歴から、戻す前の内容にもできます。');
  view.focus();
});

function showVariant(v) {
  for (const o of ['mondai', 'kaitou', 'youshi']) $(`v-${o}`).setAttribute('aria-pressed', String(o === v));
  $('sheetbar').hidden = v !== 'youshi';
  variant = v === 'youshi' && $('sheetans').checked ? 'youshi-kaitou' : v;
  update();
}
for (const v of ['mondai', 'kaitou', 'youshi']) $(`v-${v}`).onclick = () => showVariant(v);
$('sheetans').onchange = () => showVariant('youshi');
$('sheetdoc').onclick = guard(async () => {
  if (!current) return;
  await save();
  const from = current.name;
  const names = (await api('GET', 'documents')).map((d) => d.name);
  let name = `${from.slice(0, 70)} 解答用紙`;
  for (let i = 2; names.includes(name); i++) name = `${from.slice(0, 70)} 解答用紙 (${i})`;
  await api('POST', 'documents', { name, from, sheet: true });
  showVariant('mondai');
  await refreshList();
  await open(name);
  notice(`解答用紙を「${name}」にしました。ここを直しても「${from}」は変わりません。「${from}」を直しても、こちらには反映されません。`);
});
printing({
  current: () => current, text, save, showErrors, settings: set, goLine, setTotal,
  page: () => shown.pages[0] && [shown.pages[0].width, shown.pages[0].height],
});
$('quit').onclick = guard(async () => {
  await save();
  await api('POST', 'quit');
  document.body.textContent = 'MondaiTeX を終了しました。このタブは閉じてかまいません。';
});
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

toggleList(window.innerWidth >= 1200);
guard(async () => {
  await set.load();
  const docs = await refreshList();
  if (docs.length) await open(docs[0].name); else await newDoc();
})();
