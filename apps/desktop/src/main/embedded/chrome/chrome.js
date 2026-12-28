(function () {
  const api = window.xpmBrowser;
  const PANEL_DEFAULT = 360;
  const PANEL_MIN = 300;
  const store = {
    get: (key) => { try { return localStorage.getItem('xpm.' + key); } catch { return null; } },
    set: (key, value) => { try { localStorage.setItem('xpm.' + key, String(value)); } catch {} },
  };
  const $ = (id) => document.getElementById(id);

  const STRINGS = {
    en: {
      managerTip: 'Back to the manager', postHelper: 'Post Helper', panelTip: 'Profiles panel', menuTip: 'Menu',
      newTab: 'New tab', back: 'Back', forward: 'Forward', reload: 'Reload', stop: 'Stop',
      url: 'Search Google or type an address', search: 'Search profiles', favorites: 'Favorites',
      none: 'No profiles', noLinks: 'No links', miniClose: 'Close player', miniWindow: 'Open in a window', miniFull: 'Full screen', closeProfile: 'Close profile', folders: 'Folders', profiles: 'Profiles', links: 'External links', clear: 'Clear search',
      mainTab: 'Main', closeTab: 'Close tab', closeAll: 'Close actives', collapseAll: 'Collapse all folders', expandAll: 'Expand all folders', sortAz: 'Sort A→Z', sortedAsc: 'Sorted A→Z (click for Z→A)', sortedDesc: 'Sorted Z→A (click to reset)', labels: 'Labels', showLabels: 'Show profiles & folders', active: 'Active', inactive: 'Inactive', newTabLabel: 'NEW TAB', newTabHint: 'Address or search', cancel: 'Cancel', open: 'Open',
    },
    es: {
      managerTip: 'Volver al gestor', postHelper: 'Asistente de posts', panelTip: 'Panel de perfiles', menuTip: 'Menú',
      newTab: 'Pestaña nueva', back: 'Atrás', forward: 'Adelante', reload: 'Recargar', stop: 'Detener',
      url: 'Busca en Google o escribe una dirección', search: 'Buscar perfiles', favorites: 'Favoritos',
      none: 'Sin perfiles', noLinks: 'Sin enlaces', miniClose: 'Cerrar reproductor', miniWindow: 'Abrir en una ventana', miniFull: 'Pantalla completa', closeProfile: 'Cerrar perfil', folders: 'Carpetas', profiles: 'Perfiles', links: 'Enlaces externos', clear: 'Borrar búsqueda',
      mainTab: 'Principal', closeTab: 'Cerrar pestaña', closeAll: 'Cerrar activos', collapseAll: 'Contraer todas las carpetas', expandAll: 'Expandir todas las carpetas', sortAz: 'Ordenar A→Z', sortedAsc: 'Ordenado A→Z (clic para Z→A)', sortedDesc: 'Ordenado Z→A (clic para quitar)', labels: 'Etiquetas', showLabels: 'Mostrar perfiles y carpetas', active: 'Activo', inactive: 'Inactivo', newTabLabel: 'NUEVA PESTAÑA', newTabHint: 'Dirección o búsqueda', cancel: 'Cancelar', open: 'Abrir',
    },
  };
  let tr = STRINGS.en;

  function applyStrings() {
    $('btnManager').title = tr.managerTip;
    $('btnPanel').title = tr.panelTip;
    $('btnPostHelper').title = tr.postHelper;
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
    $('btnCloseAll').title = tr.closeAll;
    $('miniClose').title = tr.miniClose;
    $('miniWindow').title = tr.miniWindow;
    $('miniFull').title = tr.miniFull;
    $('btnLabels').title = tr.labels;
    $('newTabLabel').textContent = tr.newTabLabel;
    $('newTabInput').placeholder = tr.newTabHint;
    $('newTabCancel').textContent = tr.cancel;
    $('newTabOpen').textContent = tr.open;
  }

  let state = null;
  let panelOpen = store.get('panelOpen') === '1';
  let panelWidth = Number(store.get('panelWidth')) || PANEL_DEFAULT;
  let onlyFavorites = false;
  let mode = 'folders'; // folders | profiles | links
  let dashCount = 1;
  // Orden por nombre de los perfiles: sin orden -> A→Z -> Z→A (igual que el botón AZ de la vista de carpetas)
  let sortOrder = null;
  // Carpetas que se están mostrando (para contraer o expandir todas de una vez)
  let shownGroupIds = [];
  const sorted = (profiles) => (sortOrder === null ? profiles : [...profiles].sort((a, b) => (sortOrder === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name))));
  // Etiquetas que se muestran (por defecto solo las activas, como en el gestor)
  const labelOf = (item) => item.label || 'active';
  let visibleLabels = new Set(['active']);
  try {
    const saved = JSON.parse(store.get('labels') || 'null');
    if (Array.isArray(saved)) visibleLabels = new Set(saved.filter((l) => l === 'active' || l === 'inactive'));
  } catch {}
  const OTHERS_ID = '__others__';
  const expanded = new Set();

  const maxPanel = () => Math.max(PANEL_MIN, Math.round(window.innerWidth * 0.7));
  const clampPanel = (width) => Math.max(PANEL_MIN, Math.min(maxPanel(), width));
  const MINI_BAR = 36;
  function applyPanelWidth() {
    panelWidth = clampPanel(panelWidth);
    document.documentElement.style.setProperty('--panel', panelWidth + 'px');
    // Alto del reproductor de YouTube del panel: 16:9 más su barra (la app usa la misma cuenta)
    document.documentElement.style.setProperty('--mini-h', Math.round((panelWidth - 1) * 9 / 16) + MINI_BAR + 'px');
    api.send('panelWidth', panelOpen ? panelWidth : 0);
  }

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

  /**
   * Arrastrar para reordenar: `list` son los datos en su orden actual, `kind` evita mezclar pestañas con chips y
   * `send` recibe la posición final del elemento movido. `minIndex` deja fijo lo que va delante (la pestaña principal).
   */
  let dragging = null;
  function sortable(node, kind, list, index, send, minIndex) {
    node.draggable = index >= minIndex;
    node.ondragstart = (event) => {
      dragging = { kind, from: index };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', kind);
    };
    node.ondragend = () => { dragging = null; clearDropMarks(); };
    node.ondragover = (event) => {
      if (!dragging || dragging.kind !== kind) return;
      event.preventDefault();
      const after = event.offsetX > node.clientWidth / 2;
      clearDropMarks();
      node.classList.add(after ? 'drop-after' : 'drop-before');
    };
    node.ondrop = (event) => {
      if (!dragging || dragging.kind !== kind) return;
      event.preventDefault();
      const position = index + (event.offsetX > node.clientWidth / 2 ? 1 : 0);
      const to = dragging.from < position ? position - 1 : position;
      const from = dragging.from;
      dragging = null;
      clearDropMarks();
      if (to !== from) send(list[from].id, Math.max(minIndex, to));
    };
  }
  function clearDropMarks() {
    for (const node of document.querySelectorAll('.drop-before, .drop-after')) node.classList.remove('drop-before', 'drop-after');
  }

  function renderChips() {
    const box = $('chips');
    box.replaceChildren();
    state.open.forEach((profile, index) => {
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
      sortable(chip, 'chip', state.open, index, (id, to) => api.send('moveProfile', { id, index: to }), 0);
      box.append(chip);
    });
  }

  function renderTabs() {
    const box = $('tabs');
    box.replaceChildren();
    state.tabs.forEach((tab, index) => {
      const node = el('div', 'tab' + (tab.active ? ' active' : ''));
      if (tab.main) {
        // Chincheta: la pestaña principal no se cierra ni se mueve
        const NS = 'http://www.w3.org/2000/svg';
        const pin = document.createElementNS(NS, 'svg');
        pin.setAttribute('viewBox', '0 0 24 24');
        pin.setAttribute('class', 'pin-icon');
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', 'M16 9V4H17V2H7V4H8V9C8 10.66 6 12 6 14V16H11.2V22H12.8V16H18V14C18 12 16 10.66 16 9Z');
        pin.append(path);
        node.append(pin, el('span', 'main-label', tr.mainTab));
      } else {
        if (tab.favicon) {
          const icon = el('img');
          icon.src = tab.favicon;
          node.append(icon);
        }
        node.append(el('span', 'title', tab.title));
        const close = el('span', 'x', '✕');
        close.title = tr.closeTab;
        close.onclick = (event) => {
          event.stopPropagation();
          api.send('closeTab', tab.id);
        };
        node.append(close);
        node.onauxclick = (event) => {
          if (event.button === 1) api.send('closeTab', tab.id);
        };
      }
      node.onclick = () => api.send('selectTab', tab.id);
      sortable(node, 'tab', state.tabs, index, (id, to) => api.send('moveTab', { id, index: to }), 1);
      box.append(node);
    });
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
    $('btnPostHelper').hidden = state.showPostHelper === false;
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
    row.oncontextmenu = (event) => {
      event.preventDefault();
      api.send('profileMenu', { id: profile.id, x: event.clientX, y: event.clientY });
    };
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
    renderPanelBody();
    // Con las carpetas ya calculadas: el botón contrae si alguna está abierta y, si no, expande
    const anyExpanded = shownGroupIds.some((id) => expanded.has(id));
    $('btnToggleAll').textContent = anyExpanded ? '−' : '+';
    $('btnToggleAll').title = anyExpanded ? tr.collapseAll : tr.expandAll;
    $('btnToggleAll').disabled = mode !== 'folders' || shownGroupIds.length === 0;
  }

  function renderPanelBody() {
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
    $('btnSort').textContent = sortOrder === null ? 'AZ' : sortOrder === 'asc' ? 'A↓' : 'Z↓';
    $('btnSort').title = sortOrder === null ? tr.sortAz : sortOrder === 'asc' ? tr.sortedAsc : tr.sortedDesc;
    $('btnSort').classList.toggle('on', sortOrder !== null);
    $('btnLabels').classList.toggle('on', !(visibleLabels.size === 1 && visibleLabels.has('active')));
    if (!panelOpen) return;

    const query = $('search').value.trim().toLowerCase();
    shownGroupIds = [];

    if (mode === 'links') {
      const list = $('list');
      list.replaceChildren();
      const shownLinks = state.links.filter((link) => !query || link.label.toLowerCase().includes(query));
      if (shownLinks.length === 0) list.append(el('div', 'empty', tr.noLinks));
      for (const link of shownLinks) list.append(linkRow(link));
      return;
    }

    const hiddenFolders = new Set(state.directory.folders.filter((folder) => !visibleLabels.has(labelOf(folder))).map((folder) => folder.id));
    const matches = state.directory.profiles.filter((profile) => {
      if (!visibleLabels.has(labelOf(profile)) || (profile.folderId && hiddenFolders.has(profile.folderId))) return false;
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
      for (const profile of sorted(matches)) list.append(profileRow(profile));
      return;
    }

    // Carpetas con sus perfiles; los que no tienen carpeta van en OTHERS, como en Android
    const visibleFolders = state.directory.folders.filter((folder) => !hiddenFolders.has(folder.id));
    const folderIds = new Set(state.directory.folders.map((folder) => folder.id));
    const groups = [{ folder: { id: OTHERS_ID, name: 'OTHERS' }, profiles: matches.filter((profile) => !profile.folderId || !folderIds.has(profile.folderId)) }];
    for (const folder of visibleFolders) {
      groups.push({ folder, profiles: matches.filter((profile) => profile.folderId === folder.id) });
    }

    for (const group of groups) {
      if (!group.profiles.length && (query || onlyFavorites || group.folder.id === OTHERS_ID)) continue;
      shownGroupIds.push(group.folder.id);
      const box = el('div', 'folder');
      const isCollapsed = !(query || onlyFavorites || expanded.has(group.folder.id));
      const head = el('div', 'folder-head');
      head.append(el('span', '', isCollapsed ? '▸' : '▾'), dot(group.folder.color), el('span', 'folder-name', group.folder.name), el('span', 'count', String(group.profiles.length)));
      head.onclick = () => {
        if (expanded.has(group.folder.id)) expanded.delete(group.folder.id);
        else expanded.add(group.folder.id);
        renderPanel();
      };
      box.append(head);
      if (!isCollapsed) for (const profile of sorted(group.profiles)) box.append(profileRow(profile));
      list.append(box);
    }
  }

  function renderMini() {
    const open = !!state.mini && panelOpen;
    document.body.classList.toggle('mini-open', open);
    $('miniBar').hidden = !open;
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
    renderMini();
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
  $('btnPostHelper').onclick = () => api.send('postHelper');
  $('btnMenu').onclick = () => api.send('menu');
  $('btnNewTab').onclick = () => {
    if (newTabLongPressed) {
      newTabLongPressed = false;
      return;
    }
    api.send('newTab');
  };
  // Pulsación larga en el +: pide la dirección de la pestaña nueva
  let newTabTimer;
  let newTabLongPressed = false;
  $('btnNewTab').onmousedown = () => {
    newTabLongPressed = false;
    clearTimeout(newTabTimer);
    newTabTimer = setTimeout(() => {
      newTabLongPressed = true;
      showNewTabBar();
    }, 500);
  };
  for (const name of ['onmouseup', 'onmouseleave']) $('btnNewTab')[name] = () => clearTimeout(newTabTimer);

  function showNewTabBar() {
    if (!state || !state.currentProfileId) return;
    $('newTabBar').hidden = false;
    $('newTabInput').value = 'https://x.com';
    $('newTabInput').focus();
    $('newTabInput').select();
  }
  function hideNewTabBar() {
    $('newTabBar').hidden = true;
  }
  function submitNewTab() {
    const value = $('newTabInput').value;
    if (!value.trim()) return;
    hideNewTabBar();
    api.send('newTabUrl', value);
  }
  $('newTabCancel').onclick = hideNewTabBar;
  $('newTabOpen').onclick = submitNewTab;
  $('newTabInput').onkeydown = (event) => {
    if (event.key === 'Enter') submitNewTab();
    if (event.key === 'Escape') hideNewTabBar();
  };
  api.onNewTabDialog(showNewTabBar);

  $('btnBack').onclick = () => api.send('back');
  $('btnForward').onclick = () => api.send('forward');
  $('btnReload').onclick = () => api.send('reload');
  $('btnPanel').onclick = () => {
    panelOpen = !panelOpen;
    store.set('panelOpen', panelOpen ? 1 : 0);
    applyPanelWidth();
    render();
  };

  // Arrastrar el borde izquierdo del panel cambia su ancho; se recuerda entre sesiones
  $('panelDivider').onmousedown = (event) => {
    event.preventDefault();
    $('panelDivider').classList.add('dragging');
    const move = (e) => {
      panelWidth = clampPanel(window.innerWidth - e.clientX);
      applyPanelWidth();
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      $('panelDivider').classList.remove('dragging');
      store.set('panelWidth', panelWidth);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  window.addEventListener('resize', () => { if (panelOpen) applyPanelWidth(); });

  $('btnToggleAll').onclick = () => {
    if (shownGroupIds.some((id) => expanded.has(id))) shownGroupIds.forEach((id) => expanded.delete(id));
    else shownGroupIds.forEach((id) => expanded.add(id));
    renderPanel();
  };
  $('btnSort').onclick = () => {
    sortOrder = sortOrder === null ? 'asc' : sortOrder === 'asc' ? 'desc' : null;
    renderPanel();
  };
  $('btnCloseAll').onclick = () => api.send('closeAll');
  $('miniClose').onclick = () => api.send('miniClose');
  $('miniWindow').onclick = () => api.send('miniWindow');
  $('miniFull').onclick = () => api.send('miniFull');
  // Al abrir un enlace de YouTube en el panel, se abre el panel si estaba cerrado
  api.onShowPanel(() => {
    if (panelOpen) return;
    panelOpen = true;
    store.set('panelOpen', 1);
    applyPanelWidth();
    render();
  });

  // Elegir qué etiquetas se muestran (perfiles y carpetas), con cuántos hay de cada una
  function renderLabelMenu() {
    const menu = $('labelMenu');
    menu.replaceChildren(el('div', 'lm-title', tr.showLabels));
    for (const [id, face, name] of [['active', ':)', tr.active], ['inactive', ':(', tr.inactive]]) {
      const row = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = visibleLabels.has(id);
      box.onchange = () => {
        if (box.checked) visibleLabels.add(id);
        else visibleLabels.delete(id);
        store.set('labels', JSON.stringify([...visibleLabels]));
        renderPanel();
      };
      const count = state ? state.directory.profiles.filter((profile) => labelOf(profile) === id).length : 0;
      row.append(box, el('span', '', face), el('span', '', name), el('span', 'lm-count', String(count)));
      menu.append(row);
    }
  }
  const closeLabelMenu = () => { $('labelMenu').hidden = true; };
  $('btnLabels').onclick = () => {
    if (!$('labelMenu').hidden) return closeLabelMenu();
    renderLabelMenu();
    const panelTop = $('panel').getBoundingClientRect().top;
    $('labelMenu').style.top = ($('btnLabels').getBoundingClientRect().bottom - panelTop + 4) + 'px';
    $('labelMenu').hidden = false;
  };
  document.addEventListener('mousedown', (event) => {
    if (!$('labelMenu').contains(event.target) && !$('btnLabels').contains(event.target)) closeLabelMenu();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeLabelMenu(); });
  const setDash = (value) => {
    dashCount = Math.max(1, Math.min(6, value));
    $('dashCount').textContent = String(dashCount);
  };
  $('dashMinus').onclick = () => setDash(dashCount - 1);
  $('dashPlus').onclick = () => setDash(dashCount + 1);
  $('dashCopy').onclick = () => {
    navigator.clipboard.writeText('—'.repeat(dashCount)).catch(() => {});
    $('dashCopy').textContent = '✓';
    setTimeout(() => { $('dashCopy').textContent = '—'; }, 1200);
  };
  applyPanelWidth();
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
