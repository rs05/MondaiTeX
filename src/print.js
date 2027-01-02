// 「印刷用PDFを作る」の窓。問題・解答・解答用紙をまとめて作る。選んだものと用紙は覚えておく。
// 開いたときに「配る前の点検」（app/check.mjs）をして、気になる所を並べる。注意だけで、作るのは止めない。
import { fitTo, PAPERS, paperOf } from '../app/paper.mjs';
import { makeSheet } from '../app/sheet.mjs';
import { $, api, button, el, guard, status } from './ui.js';

const KINDS = [['mondai', '問題'], ['kaitou', '解答'], ['youshi', '解答用紙'], ['youshi-kaitou', '解答用紙_解答', '解答用紙（答え入り）']];

// app: { current(), text(), save(), showErrors(list), settings, page(), goLine(n), setTotal(n) }
export function printing(app) {
  const boxes = () => [...$('prkinds').querySelectorAll('input')];

  function names() {
    const size = app.page();
    const paper = $('prpaper').value;
    const fit = size && paper !== 'same' && fitTo(...size, paper);
    const from = size && paperOf(...size);
    $('prscale').textContent = fit ? `${from ? `${from} → ` : ''}${paper}（${Math.round(fit.scale * 100)}%）` : paper === 'same' || !size ? '' : `原稿が${paper}なので、そのまま作ります。`;
    KINDS.forEach(([, label], i) => { $('prkinds').children[i].querySelector('small').textContent = `${app.current().name}_${label}${fit ? `_${paper}` : ''}.pdf`; });
    $('prmake').disabled = !boxes().some((b) => b.checked && !b.disabled);
    showCheck();
  }

  let checked = null; // 点検の結果。まだなら null
  let asked = 0;
  async function check() {
    const mine = ++asked;
    checked = null;
    showCheck();
    const r = await api('POST', 'check', { name: app.current().name, source: app.text() }).catch(() => ({ failed: true }));
    if (mine !== asked) return;
    checked = r;
    showCheck();
  }
  function showCheck() {
    const sheets = boxes().some((b) => b.checked && b.value.startsWith('youshi'));
    const notes = (checked?.notes || []).filter((n) => !n.sheet || sheets);
    const seen = checked && !checked.failed && [checked.daimon && `大問 ${checked.daimon}つ`, checked.total && `配点の合計 ${checked.total}点`, checked.compared.length && `「${checked.compared.join('」「')}」との組`].filter(Boolean).join('、');
    $('prsum').textContent = !checked ? '調べています…' : checked.failed ? '点検できませんでした。PDFは作れます。'
      : notes.length ? `確かめたい所が${notes.length}つあります。このままでよければ、「作る」を押してください。`
        : seen ? `気になる所はありません（${seen}）。` : '大問も配点も見つからないので、確かめるものがありません。';
    $('prnotes').replaceChildren(...notes.map((n) => {
      const place = n.line ? `${n.file ? `${n.file} の` : ''}${n.line}行目: ` : '';
      const words = [el('b', { textContent: place + n.message }), el('span', { textContent: n.fix })];
      const go = n.at ? button('', () => { $('pr').close(); app.goLine(n.at); }, '原稿のこの行へ移る') : el('div');
      go.append(...words);
      return el('li', {}, go, n.goal ? button(`満点を${n.goal}点にする`, async () => { await app.setTotal(n.goal); await check(); }, '次からは、この点数と比べます') : null);
    }));
  }

  $('print').onclick = guard(() => {
    if (!app.current()) return;
    const want = app.settings.get('print');
    const no = (makeSheet(app.text(), 'x').errors || [])[0];
    $('prkinds').replaceChildren(...KINDS.map(([id, label, title = label]) => {
      const sheet = id.startsWith('youshi');
      const box = el('input', { type: 'checkbox', value: id, checked: want.includes(id) && !(sheet && no), disabled: sheet && !!no, onchange: names });
      return el('li', {}, el('label', { className: 'grow' }, box, title, el('small')));
    }));
    $('prnote').textContent = no ? `${no.message}。${no.fix}` : '';
    const size = app.page();
    const from = size && paperOf(...size);
    $('prpaper').replaceChildren(...[['same', `原稿のまま${from ? `（${from}）` : ''}`], ...Object.keys(PAPERS).map((k) => [k, k])]
      .map(([value, textContent]) => el('option', { value, textContent, selected: value === app.settings.get('paper') })));
    $('prerr').textContent = '';
    names();
    check();
    $('pr').showModal();
  });
  $('prpaper').onchange = names;
  $('prclose').onclick = () => $('pr').close();

  $('prmake').onclick = async () => {
    const kinds = boxes().filter((b) => b.checked && !b.disabled).map((b) => b.value);
    const paper = $('prpaper').value;
    $('prmake').disabled = true;
    $('prerr').textContent = '';
    $('prscale').textContent = '作っています…';
    try {
      // 解答用紙を作れない教材では、前に選んだ解答用紙の印を覚えたままにする
      const kept = app.settings.get('print').filter((k) => boxes().some((b) => b.value === k && b.disabled));
      await app.settings.change({ print: [...kinds, ...kept], paper });
      await app.save();
      const r = await api('POST', 'print', { name: app.current().name, kinds, paper });
      $('pr').close();
      if (r.errors.length) {
        app.showErrors(r.errors);
        status('エラーがあるため、印刷用PDFは作っていません', true);
      } else status(`${r.files.length}つのPDFを documents フォルダに保存しました: ${r.files.join('、')}`);
    } catch (e) {
      $('prerr').textContent = e.message;
      names();
    }
  };
}
