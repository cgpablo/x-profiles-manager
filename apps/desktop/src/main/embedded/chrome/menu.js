(function () {
  const api = window.xpmMenu;
  const NS = 'http://www.w3.org/2000/svg';
  const ICONS = window.XPM_ICONS || {};

  const ROW = 38;
  const SECTION_ROW = 32;
  const DIVIDER = 9;
  const SECTION_LIST_MAX = 165;
  const PADDING = 14;
  let items = [];
  const expanded = new Set();

  function icon(entry) {
    if (entry.face) {
      const face = document.createElement('span');
      face.className = 'face';
      face.textContent = entry.face;
      return face;
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.innerHTML = ICONS[entry.icon] || '';
    return svg;
  }

  function render() {
    const menu = document.getElementById('menu');
    menu.replaceChildren();
    let height = PADDING;
    for (const entry of items) {
      if (entry.section) {
        const divider = document.createElement('div');
        divider.className = 'divider';
        menu.append(divider);
        const head = document.createElement('button');
        head.className = 'section';
        const open = expanded.has(entry.id);
        const chevron = document.createElementNS(NS, 'svg');
        chevron.setAttribute('viewBox', '0 0 24 24');
        chevron.setAttribute('fill', 'none');
        chevron.setAttribute('class', 'chevron' + (open ? ' open' : ''));
        chevron.innerHTML = '<path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
        head.append(chevron, document.createTextNode(entry.label));
        head.onclick = () => {
          if (open) expanded.delete(entry.id);
          else expanded.add(entry.id);
          render();
        };
        menu.append(head);
        height += DIVIDER + SECTION_ROW;
        if (open) {
          const list = document.createElement('div');
          list.className = 'section-items';
          for (const child of entry.children) {
            const sub = document.createElement('button');
            sub.className = 'item' + (child.current ? ' current' : '');
            sub.append(icon(child), document.createTextNode(child.label));
            sub.onclick = () => api.send('select', child.id);
            list.append(sub);
          }
          menu.append(list);
          height += Math.min(entry.children.length * ROW, SECTION_LIST_MAX);
        }
        continue;
      }
      const button = document.createElement('button');
      button.className = 'item';
      button.append(icon(entry), document.createTextNode(entry.label));
      height += ROW;
      if (entry.children) {
        const arrow = document.createElement('span');
        arrow.className = 'arrow';
        arrow.textContent = expanded.has(entry.id) ? '▾' : '▸';
        button.append(arrow);
        button.onclick = () => {
          if (expanded.has(entry.id)) expanded.delete(entry.id);
          else expanded.add(entry.id);
          render();
        };
      } else {
        button.onclick = () => api.send('select', entry.id);
      }
      menu.append(button);
      if (entry.children && expanded.has(entry.id)) {
        for (const child of entry.children) {
          const sub = document.createElement('button');
          sub.className = 'item sub' + (child.current ? ' current' : '');
          sub.append(icon(child), document.createTextNode(child.label));
          sub.onclick = () => api.send('select', child.id);
          menu.append(sub);
          height += ROW;
        }
      }
    }
    api.send('size', height);
  }

  api.onState((state) => {
    document.documentElement.dataset.theme = state.theme;
    items = state.items;
    expanded.clear();
    render();
  });

  document.onkeydown = (event) => {
    if (event.key === 'Escape') api.send('close');
  };
  // Al pulsar fuera (la página, otra barra) la ventana pierde el foco y el menú se cierra
  window.onblur = () => api.send('close');
})();
