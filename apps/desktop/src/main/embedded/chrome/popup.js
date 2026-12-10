(function () {
  const api = window.xpmPopup;
  const $ = (id) => document.getElementById(id);

  api.onState((state) => {
    document.documentElement.dataset.theme = state.theme;
    $('title').textContent = state.title;
    $('btnUpdate').textContent = state.updating ? state.labels.searching : state.labels.update;
    $('btnUpdate').disabled = state.updating;
    $('btnClose').textContent = state.labels.close;
  });

  $('btnUpdate').onclick = () => api.send('update');
  $('btnClose').onclick = () => api.send('close');
  document.onkeydown = (event) => {
    if (event.key === 'Escape') api.send('close');
  };
})();
