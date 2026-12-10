(function () {
  const api = window.xpmMenu;
  const NS = 'http://www.w3.org/2000/svg';
  // Mismos iconos que el menú de Android (ic_login, ic_chat, ic_tune)
  const ICONS = {
    login: 'M11,7L9.6,8.4l2.6,2.6H2v2h10.2l-2.6,2.6L11,17l5,-5 -5,-5zM20,19h-8v2h8c1.1,0 2,-0.9 2,-2V5c0,-1.1 -0.9,-2 -2,-2h-8v2h8V19z',
    chat: 'M20,2H4C2.9,2 2,2.9 2,4v18l4,-4h14c1.1,0 2,-0.9 2,-2V4C22,2.9 21.1,2 20,2zM20,16H5.17L4,17.17V4h16V16z',
    tune: 'M3,17v2h6v-2H3zM3,5v2h10V5H3zM13,21v-2h8v-2h-8v-2h-2v6h2zM7,9v2H3v2h4v2h2V9H7zM21,13v-2H11v2h10zM15,9h2V7h4V5h-4V3h-2v6z',
  };

  api.onState((state) => {
    document.documentElement.dataset.theme = state.theme;
    const menu = document.getElementById('menu');
    menu.replaceChildren();
    for (const entry of state.items) {
      const button = document.createElement('button');
      button.className = 'item';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', ICONS[entry.icon] || '');
      svg.append(path);
      button.append(svg, document.createTextNode(entry.label));
      button.onclick = () => api.send('select', entry.id);
      menu.append(button);
    }
  });

  document.onkeydown = (event) => {
    if (event.key === 'Escape') api.send('close');
  };
  // Al pulsar fuera (la página, otra barra) la ventana pierde el foco y el menú se cierra
  window.onblur = () => api.send('close');
})();
