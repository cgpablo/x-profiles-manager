(function () {
  const api = window.xpmInfo;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const strip = (tag) => String(tag).replace(/^@/, '');

  api.onState((state) => {
    document.documentElement.dataset.theme = state.theme;
    document.getElementById('title').textContent = state.title;
    const body = document.getElementById('body');
    body.replaceChildren();
    const info = state.info || {};
    const rows = [
      ['ig', info.ig, (tag) => `https://www.instagram.com/${tag}/`],
      ['x', info.x, (tag) => `https://x.com/${tag}`],
      ['tiktok', info.tiktok, (tag) => `https://www.tiktok.com/@${strip(tag)}`],
    ];
    for (const [kind, tags, urlOf] of rows) {
      if (!tags || tags.length === 0) continue;
      const row = el('div', 'row');
      const list = el('div', 'tags');
      for (const tag of tags) {
        const button = el('button', 'tag', tag);
        button.onclick = () => api.send('open', urlOf(tag));
        list.append(button);
      }
      row.append(el('span', 'kind', kind), list);
      body.append(row);
    }
    if (info.sc && info.sc.length > 0) {
      const row = el('div', 'row');
      const list = el('div', 'tags');
      for (const item of info.sc) {
        const button = el('button', 'tag', item.text);
        button.title = item.url;
        button.onclick = () => api.send('open', item.url);
        list.append(button);
      }
      row.append(el('span', 'kind', state.others), list);
      body.append(row);
    }
    // Alto justo al contenido (cabecera + cuerpo)
    api.send('size', document.getElementById('header').offsetHeight + body.offsetHeight + 2);
  });

  document.getElementById('close').onclick = () => api.send('close');
  document.onkeydown = (event) => {
    if (event.key === 'Escape') api.send('close');
  };
  window.onblur = () => api.send('close');
})();
