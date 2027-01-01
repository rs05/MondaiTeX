// 設定の窓と、覚えておく設定（サーバーの config/settings.json）。
import { $, api, guard, status } from './ui.js';

const SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28]; // app/settings.js と同じ

// app: { resized() }
export function settings(app) {
  let now = {};
  async function change(some) {
    now = { ...now, ...some };
    now = await api('PUT', 'settings', some);
  }

  // ---- 原稿の文字の大きさ ----
  function showSize() {
    $('editor').style.setProperty('--edit-size', `${now.fontSize}px`);
    $('smaller').disabled = now.fontSize <= SIZES[0];
    $('larger').disabled = now.fontSize >= SIZES.at(-1);
    app.resized();
  }
  const resize = (step) => guard(async () => {
    const i = SIZES.indexOf(now.fontSize) + step;
    if (!SIZES[i]) return;
    now.fontSize = SIZES[i];
    showSize();
    status(`原稿の文字の大きさ: ${now.fontSize}`);
    await change({ fontSize: now.fontSize });
  });
  $('smaller').onclick = resize(-1);
  $('larger').onclick = resize(1);

  // ---- 設定の窓 ----
  function showShortcut({ possible, exists }, made = false) {
    $('shortcut').textContent = exists ? '作り直す' : '作る';
    $('shortcut').disabled = !possible;
    $('shortcutnote').textContent = made ? 'デスクトップに「MondaiTeX」を作りました。'
      : exists ? 'デスクトップにあります。要らなくなったら、ふつうに消してかまいません。'
        : possible ? 'デスクトップから start.bat を開けるようにします。' : 'デスクトップの場所がわからないので、ここでは作れません。';
  }
  $('settings').onclick = guard(async () => {
    showShortcut(await api('GET', 'shortcut'));
    $('set').showModal();
  });
  $('shortcut').onclick = async () => {
    try { showShortcut(await api('POST', 'shortcut'), true); } catch (e) { $('shortcutnote').textContent = e.message; }
  };
  $('setclose').onclick = () => $('set').close();

  return {
    change,
    get: (k) => now[k],
    async load() {
      now = await api('GET', 'settings');
      showSize();
    },
  };
}
