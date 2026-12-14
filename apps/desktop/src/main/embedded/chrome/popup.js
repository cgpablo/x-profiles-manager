(function () {
  const api = window.xpmPopup;
  const $ = (id) => document.getElementById(id);

  api.onState((state) => {
    document.documentElement.dataset.theme = state.theme;
    $('title').textContent = state.title;
    $('btnUpdate').hidden = !state.showUpdate;
    $('btnUpdate').textContent = state.updating ? state.labels.searching : state.labels.update;
    $('btnUpdate').disabled = state.updating;
    $('btnClose').textContent = state.labels.close;
    $('tabCpt').textContent = state.labels.tabCpt;
    $('tabUblock').textContent = state.labels.tabUblock;
    $('tabYoutube').textContent = state.labels.tabYoutube;
    $('tabCpt').classList.toggle('active', state.tab === 'cpt');
    $('tabUblock').classList.toggle('active', state.tab === 'ublock');
    $('tabYoutube').classList.toggle('active', state.tab === 'youtube');
  });

  $('btnUpdate').onclick = () => api.send('update');
  $('btnClose').onclick = () => api.send('close');
  $('tabCpt').onclick = () => api.send('tab', 'cpt');
  $('tabUblock').onclick = () => api.send('tab', 'ublock');
  $('tabYoutube').onclick = () => api.send('tab', 'youtube');
  document.onkeydown = (event) => {
    if (event.key === 'Escape') api.send('close');
  };
})();
