// Se carga en las páginas de cada perfil. X avisa de las notificaciones con la API de badges, que Electron enlaza con el
// icono de la app (todos los perfiles sumarían ahí sin distinguir de quién son): se anula, y la app cuenta por perfil
// con el número que X pone en el título de la pestaña, `(3) Home / X`.
const { webFrame } = require('electron');

// `webFrame.executeJavaScript` corre en el mundo de la página, antes de que ejecute sus propios scripts
webFrame.executeJavaScript(`(() => {
  const noop = () => Promise.resolve();
  for (const name of ['setAppBadge', 'clearAppBadge']) {
    try {
      Object.defineProperty(Navigator.prototype, name, { value: noop, configurable: true, writable: true });
    } catch (e) {}
  }
})()`);
