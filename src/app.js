import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { indentWithTab } from '@codemirror/commands';
import { StreamLanguage } from '@codemirror/language';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { planInsert } from './insert.mjs';
import { lineAt, placeOf, refineLine, textAt } from './sync.mjs';
import { prepareImage } from './image.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.mjs';
const DELAY = 800;
const $ = (id) => document.getElementById(id);
const token = new URLSearchParams(location.search).get('token') || '';

let current = null; // { name, rev }
let variant = 'mondai';
let timer = 0;
let dirty = false;
let saving = Promise.resolve();
let compileSeq = 0;

async function api(method, route, body) {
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

function status(text, bad = false) {
  $('status').textContent = text;
  $('status').title = text;
  $('status').className = bad ? 'bad' : '';
}
const guard = (f) => async (...a) => { try { await f(...a); } catch (e) { status(e.message, true); } };

// ---- エディタ ----
const extensions = [
  basicSetup, keymap.of([indentWithTab, { key: 'F8', run: () => { showInPdf(); return true; } }]), StreamLanguage.define(stex), lintGutter(), EditorView.lineWrapping,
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
      if (plan.moved) { $('notice').textContent = 'カーソルが本文の外にあったので、画像は本文の最後に入れました。'; $('notice').hidden = false; }
    }
    view.focus();
  }));
}
// 編集画面の外に落としたとき、ブラウザがそのファイルを開いて画面が消えるのを防ぐ。
window.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) ev.preventDefault(); });
window.addEventListener('drop', (ev) => {
  if (ev.defaultPrevented || !ev.dataTransfer.files.length) return;
  ev.preventDefault();
  status('画像は、左の編集画面の入れたい行に落としてください。', true);
});

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    // 日本語の変換中は組版しない。確定してから改めて待つ。
    if (view.composing) return schedule();
    update();
  }, DELAY);
}

// 保存は順番に行い、あとから来た保存が古い rev を使わないようにする。
function save() {
  const doc = current;
  saving = saving.catch(() => {}).then(async () => {
    if (!dirty || !doc || doc !== current) return;
    const source = text();
    dirty = false;
    try {
      doc.rev = (await api('PUT', `documents/${encodeURIComponent(doc.name)}`, { source, rev: doc.rev })).rev;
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
  let saveError = null;
  await save().catch((e) => { saveError = e; });
  status('組版しています…');
  const r = await api('POST', 'compile', { name: doc.name, source: text(), variant });
  if (r.superseded || seq !== compileSeq || doc !== current) return;
  showErrors(r.errors);
  if (r.pdf) await showPdf(Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0)), seq, r.sync);
  $('preview').classList.toggle('stale', !r.pdf);
  if (seq !== compileSeq) return;
  if (saveError) status(saveError.message, true);
  else if (r.errors.length) status(`エラーが${r.errors.length}件あります`, true);
  else status(`保存しました・${(r.ms / 1000).toFixed(1)}秒で更新`);
});

function showErrors(errors) {
  const doc = view.state.doc;
  const lineOf = (e) => doc.line(Math.min(Math.max(e.line, 1), doc.lines));
  view.dispatch(setDiagnostics(view.state, errors.filter((e) => e.line).map((e) => {
    const l = lineOf(e);
    return { from: l.from, to: l.to, severity: 'error', message: e.message };
  }).sort((a, b) => a.from - b.from)));
  $('errors').hidden = !errors.length;
  $('errors').replaceChildren(...errors.map((e) => {
    const b = document.createElement('button');
    b.textContent = (e.line ? `${e.line}行目: ` : '') + e.message;
    b.title = e.detail || '';
    b.onclick = () => {
      if (!e.line) return;
      view.dispatch({ selection: { anchor: lineOf(e).from }, scrollIntoView: true });
      view.focus();
    };
    const li = document.createElement('li');
    li.append(b);
    return li;
  }));
}

// ---- プレビュー。全ページを裏で描き終えてから差し替え、スクロール位置を保つ ----
let shown = { sync: [], widths: [], texts: [] }; // いま右に出ているPDFの、行との対応・ページの幅（pt）・文字の場所
async function showPdf(data, seq, sync) {
  const box = $('preview');
  const task = pdfjs.getDocument({ data, isEvalSupported: false, cMapUrl: '/cmaps/', cMapPacked: true });
  const pdf = await task.promise;
  try {
    const ratio = window.devicePixelRatio || 1;
    const canvases = [];
    const widths = [];
    const texts = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const width = Math.max(box.clientWidth - 32, 200);
      widths.push(page.getViewport({ scale: 1 }).width);
      const scale = width / widths[i - 1];
      const top = page.view[3];
      texts.push((await page.getTextContent()).items.filter((t) => t.str.trim() && t.width > 0)
        .map((t) => [t.str, t.transform[4], top - t.transform[5] - t.height, t.width, t.height * 1.3]));
      const viewport = page.getViewport({ scale: scale * ratio });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${width}px`;
      await page.render({ canvas, viewport }).promise;
      if (seq !== compileSeq) return;
      canvases.push(canvas);
    }
    const { scrollTop, scrollLeft } = box;
    box.replaceChildren(...canvases);
    box.scrollTo(scrollLeft, scrollTop);
    shown = { sync, widths, texts };
  } finally {
    await task.destroy();
  }
}

// ---- PDFと原稿の行き来 ----
$('preview').addEventListener('dblclick', (ev) => {
  const canvases = [...$('preview').querySelectorAll('canvas')];
  const page = canvases.indexOf(ev.target);
  if (page < 0) return;
  const k = shown.widths[page] / canvases[page].clientWidth;
  const [x, y] = [ev.offsetX * k, ev.offsetY * k];
  const line = lineAt(shown.sync, page, x, y);
  if (!line) return status('この場所に対応する行が見つかりません。', true);
  const { doc } = view.state;
  const l = doc.line(refineLine(doc.toString().split('\n'), line, textAt(shown.texts[page], x, y)));
  view.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
  view.focus();
});

function showInPdf() {
  const at = placeOf(shown.sync, view.state.doc.lineAt(view.state.selection.main.head).number);
  const canvas = at && $('preview').querySelectorAll('canvas')[at.page];
  if (!canvas) return status('PDFの中に対応する場所が見つかりません。', true);
  const box = $('preview');
  const k = canvas.clientWidth / shown.widths[at.page];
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

// ---- 教材 ----
async function refreshList() {
  const docs = await api('GET', 'documents');
  $('docs').replaceChildren(...docs.map((d) => new Option(d.name, d.name)));
  if (current) $('docs').value = current.name;
  return docs;
}

async function open(name) {
  await save();
  const d = await api('GET', `documents/${encodeURIComponent(name)}`);
  current = { name: d.name, rev: d.rev };
  view.setState(EditorState.create({ doc: d.source, extensions }));
  dirty = false;
  $('notice').hidden = !d.converted;
  if (d.converted) $('notice').textContent = `${d.converted.from} のファイルだったので UTF-8 に変換しました。元のファイルは「${d.converted.backup}」として documents フォルダに残してあります。`;
  $('docs').value = name;
  $('preview').replaceChildren();
  $('preview').scrollTo(0, 0);
  await update();
}

async function newDoc() {
  const tpls = await api('GET', 'templates');
  $('tpls').replaceChildren($('tpls').querySelector('legend'), ...tpls.map((t, i) => {
    const label = document.createElement('label');
    const r = Object.assign(document.createElement('input'), { type: 'radio', name: 'tpl', value: t.id, checked: i === 0 });
    const note = document.createElement('small');
    note.textContent = t.note;
    label.append(r, ` ${t.title} `, note);
    return label;
  }));
  $('name').value = '';
  $('dlgerr').textContent = '';
  $('dlg').showModal();
  $('name').focus();
}

$('dlg').querySelector('form').addEventListener('submit', async (ev) => {
  if (ev.submitter && ev.submitter.value === 'cancel') return;
  ev.preventDefault();
  $('create').disabled = true;
  try {
    const name = $('name').value.trim();
    await save();
    await api('POST', 'documents', { name, template: document.querySelector('input[name=tpl]:checked').value });
    $('dlg').close();
    await refreshList();
    await open(name);
  } catch (e) {
    $('dlgerr').textContent = e.message;
  } finally {
    $('create').disabled = false;
  }
});

$('new').onclick = guard(newDoc);
$('docs').onchange = guard(async () => {
  try { await open($('docs').value); } catch (e) { if (current) $('docs').value = current.name; throw e; }
});
for (const v of ['mondai', 'kaitou']) {
  $(`v-${v}`).onclick = () => {
    variant = v;
    for (const o of ['mondai', 'kaitou']) $(`v-${o}`).setAttribute('aria-pressed', String(o === v));
    update();
  };
}
$('print').onclick = guard(async () => {
  if (!current) return;
  $('print').disabled = true;
  try {
    await save();
    status('印刷用PDFを作っています…');
    const r = await api('POST', 'print', { name: current.name });
    if (r.errors.length) { showErrors(r.errors); status('エラーがあるため、印刷用PDFは作っていません', true); } else status(`documents フォルダに保存しました: ${r.files.join('、')}`);
  } finally {
    $('print').disabled = false;
  }
});
$('quit').onclick = guard(async () => {
  await save();
  await api('POST', 'quit');
  document.body.textContent = 'MondaiTeX を終了しました。このタブは閉じてかまいません。';
});
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

guard(async () => {
  const docs = await refreshList();
  if (docs.length) await open(docs[0].name); else await newDoc();
})();
