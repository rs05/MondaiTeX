// 「印刷用PDFを作る」の窓。問題・解答・解答用紙をまとめて作る。選んだものと用紙は覚えておく。
import { fitTo, PAPERS, paperOf } from '../app/paper.mjs';
import { makeSheet } from '../app/sheet.mjs';
import { $, api, el, guard, status } from './ui.js';

const KINDS = [['mondai', '問題'], ['kaitou', '解答'], ['youshi', '解答用紙'], ['youshi-kaitou', '解答用紙_解答', '解答用紙（答え入り）']];

// app: { current(), text(), save(), showErrors(list), settings, page() }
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
