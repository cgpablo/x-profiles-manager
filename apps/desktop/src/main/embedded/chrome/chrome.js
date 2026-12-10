(function () {
  const api = window.xpmBrowser;
  const PANEL_WIDTH = 280;
  const $ = (id) => document.getElementById(id);

  const STRINGS = {
    en: {
      manager: '‹ Manager', managerTip: 'Back to the manager', panelTip: 'Profiles panel', menuTip: 'Menu',
      newTab: 'New tab', back: 'Back', forward: 'Forward', reload: 'Reload', stop: 'Stop',
      url: 'Search X or type an address', search: 'Search profiles', favorites: 'Favorites',
      none: 'No profiles', noLinks: 'No links', closeProfile: 'Close profile', folders: 'Folders', profiles: 'Profiles', links: 'External links', clear: 'Clear search',
    },
    es: {
      manager: '‹ Gestor', managerTip: 'Volver al gestor', panelTip: 'Panel de perfiles', menuTip: 'Menú',
      newTab: 'Pestaña nueva', back: 'Atrás', forward: 'Adelante', reload: 'Recargar', stop: 'Detener',
      url: 'Busca en X o escribe una dirección', search: 'Buscar perfiles', favorites: 'Favoritos',
      none: 'Sin perfiles', noLinks: 'Sin enlaces', closeProfile: 'Cerrar perfil', folders: 'Carpetas', profiles: 'Perfiles', links: 'Enlaces externos', clear: 'Borrar búsqueda',
    },
  };
  let tr = STRINGS.en;

  function applyStrings() {
    $('btnManager').textContent = tr.manager;
    $('btnManager').title = tr.managerTip;
    $('btnPanel').title = tr.panelTip;
    $('btnMenu').title = tr.menuTip;
    $('btnNewTab').title = tr.newTab;
    $('btnBack').title = tr.back;
    $('btnForward').title = tr.forward;
    $('url').placeholder = tr.url;
    $('search').placeholder = tr.search;
    $('btnFavorites').title = tr.favorites;
    $('btnFolders').title = tr.folders;
    $('btnProfiles').title = tr.profiles;
    $('btnLinks').title = tr.links;
    $('searchClear').title = tr.clear;
  }

  let state = null;
  let panelOpen = false;
  let onlyFavorites = false;
  let mode = 'folders'; // folders | profiles | links
  const OTHERS_ID = '__others__';
  const collapsed = new Set();

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function dot(color) {
    const node = el('span', 'dot');
    node.style.background = color || '#6b7280';
    return node;
  }

  function badge(count) {
    return el('span', 'badge', count > 99 ? '99+' : String(count));
  }

  function renderChips() {
    const box = $('chips');
    box.replaceChildren();
    for (const profile of state.open) {
      const chip = el('div', 'chip' + (profile.id === state.currentProfileId ? ' current' : ''));
      chip.append(dot(profile.color), el('span', '', profile.name));
      if (profile.badge) chip.append(badge(profile.badge));
      const close = el('span', 'x', '✕');
      close.title = tr.closeProfile;
      close.onclick = (event) => {
        event.stopPropagation();
        api.send('closeProfile', profile.id);
      };
      chip.append(close);
      chip.onclick = () => api.send('switchProfile', profile.id);
      box.append(chip);
    }
  }

  function renderTabs() {
    const box = $('tabs');
    box.replaceChildren();
    for (const tab of state.tabs) {
      const node = el('div', 'tab' + (tab.active ? ' active' : ''));
      if (tab.favicon) {
        const icon = el('img');
        icon.src = tab.favicon;
        node.append(icon);
      }
      node.append(el('span', 'title', tab.title));
      const close = el('span', 'x', '✕');
      close.onclick = (event) => {
        event.stopPropagation();
        api.send('closeTab', tab.id);
      };
      node.append(close);
      node.onclick = () => api.send('selectTab', tab.id);
      node.onauxclick = (event) => {
        if (event.button === 1) api.send('closeTab', tab.id);
      };
      box.append(node);
    }
  }

  function renderNav() {
    $('btnBack').disabled = !state.canGoBack;
    $('btnForward').disabled = !state.canGoForward;
    $('btnReload').textContent = state.loading ? '✕' : '↻';
    $('btnReload').title = state.loading ? tr.stop : tr.reload;
    if (document.activeElement !== $('url')) $('url').value = state.url;
    const hasProfile = !!state.currentProfileId;
    $('btnNewTab').disabled = !hasProfile;
    $('btnMenu').disabled = !hasProfile;
  }

  function profileRow(profile) {
    const row = el('div', 'profile' + (profile.id === state.currentProfileId ? ' current' : ''));
    const names = el('div', 'names');
    names.append(el('div', 'name', profile.name));
    if (profile.account) names.append(el('div', 'account', '@' + profile.account.replace(/^@/, '')));
    row.append(dot(profile.color), names);
    if (profile.badge) row.append(badge(profile.badge));
    if (profile.starred) row.append(el('span', 'star', '★'));
    if (profile.active) row.append(el('span', 'live'));
    row.onclick = () => api.send(profile.active ? 'switchProfile' : 'launchProfile', profile.id);
    return row;
  }

  function linkRow(link) {
    const row = el('div', 'profile');
    row.title = link.url;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'link-icon');
    for (const d of ['M15.7285 3.88396C17.1629 2.44407 19.2609 2.41383 20.4224 3.57981C21.586 4.74798 21.5547 6.85922 20.1194 8.30009L17.6956 10.7333C17.4033 11.0268 17.4042 11.5017 17.6976 11.794C17.9911 12.0863 18.466 12.0854 18.7583 11.7919L21.1821 9.35869C23.0934 7.43998 23.3334 4.37665 21.4851 2.5212C19.6346 0.663551 16.5781 0.905664 14.6658 2.82536L9.81817 7.69182C7.90688 9.61053 7.66692 12.6739 9.51519 14.5293C9.80751 14.8228 10.2824 14.8237 10.5758 14.5314C10.8693 14.2391 10.8702 13.7642 10.5779 13.4707C9.41425 12.3026 9.44559 10.1913 10.8809 8.75042L15.7285 3.88396Z', 'M14.4851 9.47074C14.1928 9.17728 13.7179 9.17636 13.4244 9.46868C13.131 9.76101 13.1301 10.2359 13.4224 10.5293C14.586 11.6975 14.5547 13.8087 13.1194 15.2496L8.27178 20.1161C6.83745 21.556 4.73937 21.5863 3.57791 20.4203C2.41424 19.2521 2.44559 17.1408 3.88089 15.6999L6.30473 13.2667C6.59706 12.9732 6.59614 12.4984 6.30268 12.206C6.00922 11.9137 5.53434 11.9146 5.24202 12.2081L2.81818 14.6413C0.906876 16.5601 0.666916 19.6234 2.51519 21.4789C4.36567 23.3365 7.42221 23.0944 9.33449 21.1747L14.1821 16.3082C16.0934 14.3895 16.3334 11.3262 14.4851 9.47074Z']) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    row.append(svg, el('div', 'link-name', link.label));
    row.onclick = () => api.send('openLink', link.url);
    return row;
  }

  function renderPanel() {
    $('panel').hidden = !panelOpen;
    document.body.classList.toggle('panel-open', panelOpen);
    $('btnPanel').classList.toggle('on', panelOpen);
    $('btnFavorites').classList.toggle('on', onlyFavorites);
    // Sin enlaces (o con la sección oculta en el gestor) no hay modo de enlaces
    $('btnLinks').hidden = state.links.length === 0;
    if (mode === 'links' && state.links.length === 0) mode = 'folders';
    $('btnFolders').classList.toggle('on', mode === 'folders');
    $('btnProfiles').classList.toggle('on', mode === 'profiles');
    $('btnLinks').classList.toggle('on', mode === 'links');
    if (!panelOpen) return;

    const query = $('search').value.trim().toLowerCase();

    if (mode === 'links') {
      const list = $('list');
      list.replaceChildren();
      const shownLinks = state.links.filter((link) => !query || link.label.toLowerCase().includes(query));
      if (shownLinks.length === 0) list.append(el('div', 'empty', tr.noLinks));
      for (const link of shownLinks) list.append(linkRow(link));
      return;
    }

    const matches = state.directory.profiles.filter((profile) => {
      if (onlyFavorites && !profile.starred) return false;
      return !query || profile.name.toLowerCase().includes(query) || (profile.account || '').toLowerCase().includes(query);
    });

    const list = $('list');
    list.replaceChildren();
    if (matches.length === 0) {
      list.append(el('div', 'empty', tr.none));
      return;
    }

    if (mode === 'profiles') {
      for (const profile of matches) list.append(profileRow(profile));
      return;
    }

    // Carpetas con sus perfiles; los que no tienen carpeta van en OTHERS, como en Android
    const folderIds = new Set(state.directory.folders.map((folder) => folder.id));
    const groups = [{ folder: { id: OTHERS_ID, name: 'OTHERS' }, profiles: matches.filter((profile) => !profile.folderId || !folderIds.has(profile.folderId)) }];
    for (const folder of state.directory.folders) {
      groups.push({ folder, profiles: matches.filter((profile) => profile.folderId === folder.id) });
    }

    for (const group of groups) {
      if (!group.profiles.length) continue;
      const box = el('div', 'folder');
      const isCollapsed = !query && !onlyFavorites && collapsed.has(group.folder.id);
      const head = el('div', 'folder-head');
      head.append(el('span', '', isCollapsed ? '▸' : '▾'), dot(group.folder.color), el('span', '', group.folder.name), el('span', 'count', String(group.profiles.length)));
      head.onclick = () => {
        if (collapsed.has(group.folder.id)) collapsed.delete(group.folder.id);
        else collapsed.add(group.folder.id);
        renderPanel();
      };
      box.append(head);
      if (!isCollapsed) for (const profile of group.profiles) box.append(profileRow(profile));
      list.append(box);
    }
  }

  function render() {
    if (!state) return;
    document.documentElement.dataset.theme = state.theme;
    tr = STRINGS[state.language] || STRINGS.en;
    applyStrings();
    renderChips();
    renderTabs();
    renderNav();
    renderPanel();
  }

  api.onState((next) => {
    state = next;
    render();
  });
  let toastTimer;
  api.onToast((message) => {
    const toast = $('toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
  });
  api.onFocusUrl(() => {
    $('url').focus();
    $('url').select();
  });

  $('btnManager').onclick = () => api.send('manager');
  $('btnMenu').onclick = () => api.send('menu');
  $('btnNewTab').onclick = () => api.send('newTab');
  $('btnBack').onclick = () => api.send('back');
  $('btnForward').onclick = () => api.send('forward');
  $('btnReload').onclick = () => api.send('reload');
  $('btnPanel').onclick = () => {
    panelOpen = !panelOpen;
    api.send('panelWidth', panelOpen ? PANEL_WIDTH : 0);
    render();
  };
  $('btnFavorites').onclick = () => {
    onlyFavorites = !onlyFavorites;
    renderPanel();
  };
  $('btnFolders').onclick = () => { mode = 'folders'; renderPanel(); };
  $('btnProfiles').onclick = () => { mode = 'profiles'; renderPanel(); };
  $('btnLinks').onclick = () => { mode = 'links'; renderPanel(); };
  $('search').oninput = () => {
    $('searchClear').hidden = !$('search').value;
    renderPanel();
  };
  // Esc sale del buscador y borra lo escrito, como en el buscador de la app
  $('search').onkeydown = (event) => {
    if (event.key !== 'Escape') return;
    $('search').value = '';
    $('searchClear').hidden = true;
    $('search').blur();
    renderPanel();
  };
  // mousedown + preventDefault: el campo no pierde el foco al pulsar la X, igual que en el buscador de la app
  $('searchClear').onmousedown = (event) => {
    event.preventDefault();
    $('search').value = '';
    $('searchClear').hidden = true;
    renderPanel();
  };
  $('url').onkeydown = (event) => {
    if (event.key === 'Enter') api.send('navigate', $('url').value);
    if (event.key === 'Escape' && state) {
      $('url').value = state.url;
      $('url').blur();
    }
  };
  $('url').onfocus = () => $('url').select();
})();
