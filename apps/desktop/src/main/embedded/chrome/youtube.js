(function () {
  const api = window.xpmYoutube;
  const $ = (id) => document.getElementById(id);

  // La página dice cuánto mide, para que la app deje el resto de la pestaña a Control Panel for YouTube
  let lastHeight = 0;
  function reportHeight() {
    const card = document.querySelector('.card');
    const height = Math.ceil(card.getBoundingClientRect().bottom + 12);
    if (height === lastHeight) return;
    lastHeight = height;
    api.call('height', height);
  }

  function render(state) {
    if (!state) return;
    document.documentElement.dataset.theme = state.theme;
    const l = state.labels;
    $('modeTitle').textContent = l.modeTitle;
    $('modeWindow').textContent = l.modeWindow;
    $('modePip').textContent = l.modePip;
    $('modePanel').textContent = l.modePanel;
    $('modeTab').textContent = l.modeTab;
    for (const button of document.querySelectorAll('.seg-btn')) {
      const on = button.dataset.mode === state.mode;
      button.classList.toggle('on', on);
      button.setAttribute('aria-checked', String(on));
    }
    $('modeHint').textContent = l.modeHint[state.mode];
    $('modeBody').hidden = state.collapsed;
    $('collapse').classList.toggle('collapsed', state.collapsed);
    $('collapse').setAttribute('aria-expanded', String(!state.collapsed));
    $('collapse').title = l.collapse;
    reportHeight();
  }

  for (const button of document.querySelectorAll('.seg-btn')) {
    button.onclick = async () => render(await api.call('setMode', button.dataset.mode));
  }
  $('collapse').onclick = async () => render(await api.call('setCollapsed', !$('modeBody').hidden));
  api.call('status').then(render);
})();
