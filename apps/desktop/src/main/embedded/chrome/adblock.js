(function () {
  const api = window.xpmAdblock;
  const $ = (id) => document.getElementById(id);

  function render(state) {
    document.documentElement.dataset.theme = state.theme;
    const l = state.labels;
    $('enabledTitle').textContent = l.enabled;
    $('enabledHint').textContent = state.ready ? l.hint : l.notReady;
    $('toggle').classList.toggle('on', state.enabled);
    $('toggle').setAttribute('aria-checked', String(state.enabled));
    $('listsTitle').textContent = l.lists;
    $('updated').textContent = state.updatedAt ? l.updatedAt(new Date(state.updatedAt)) : l.neverUpdated;
    $('lists').replaceChildren(...state.lists.map((name) => {
      const li = document.createElement('li');
      li.textContent = name;
      return li;
    }));
  }

  async function call(action, payload) {
    const state = await api.call(action, payload);
    state.labels.updatedAt = (date) => state.labels.updatedPrefix + ' ' + date.toLocaleString();
    render(state);
    return state;
  }

  $('toggle').onclick = () => call('set', !$('toggle').classList.contains('on'));
  call('status');
  setInterval(() => call('status'), 2000);
})();
