// Ventanas de YouTube de la app: una barra fina arriba con un botón para devolver el vídeo al reproductor del panel
// lateral. Va en un shadow DOM cerrado y no expone ninguna función a la página. Se construye con la API del DOM:
// YouTube prohíbe `innerHTML` (Trusted Types). La app deja libre el sitio de la barra (YOUTUBE_BAR_HEIGHT).
const { ipcRenderer } = require('electron');

if (window === window.top && /(^|\.)youtube\.com$/i.test(location.hostname)) {
  const es = /^es/i.test(navigator.language);
  const label = es ? 'Enviar al panel lateral' : 'Send to the side panel';
  const SVG = 'http://www.w3.org/2000/svg';

  const ensure = () => {
    if (document.getElementById('xpm-bar')) return;
    const parent = document.body || document.documentElement;
    if (!parent) return;

    const host = document.createElement('div');
    host.id = 'xpm-bar';
    host.style.cssText = 'position:fixed;top:0;left:0;right:0;height:30px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .bar { box-sizing: border-box; height: 30px; display: flex; align-items: center; justify-content: space-between; padding: 0 8px 0 12px;
        background: #1b2430; border-bottom: 1px solid #2f3b4a; color: #f7f9f9; font: 600 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
      button { all: unset; box-sizing: border-box; width: 26px; height: 22px; display: flex; align-items: center; justify-content: center; border-radius: 11px;
        background: #28323d; color: #f7f9f9; border: 1px solid #3b4a5b; cursor: pointer; font: 600 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
      button:hover { background: #3a82f7; border-color: #3a82f7; }
      svg { fill: currentColor; }
    `;

    const bar = document.createElement('div');
    bar.className = 'bar';
    const title = document.createElement('span');
    title.textContent = 'YouTube';

    const button = document.createElement('button');
    button.title = label;
    button.setAttribute('aria-label', label);
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', 'M3 3h18a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm12 2v14h6V5h-6z');
    svg.append(path);
    button.append(svg);
    button.addEventListener('click', () => ipcRenderer.send('xpm-youtube-window', 'toPanel'));

    bar.append(title, button);
    root.append(style, bar);
    parent.append(host);
  };
  window.addEventListener('DOMContentLoaded', ensure);
  // YouTube cambia de página sin recargar: se comprueba de vez en cuando que la barra sigue ahí
  setInterval(ensure, 2000);
}
