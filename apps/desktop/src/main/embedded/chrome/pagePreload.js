// Se carga en las páginas de cada perfil. X avisa de las notificaciones con la API de badges, que Electron enlaza con el
// icono de la app (todos los perfiles sumarían ahí sin distinguir de quién son): se anula, y la app cuenta por perfil
// con el número que X pone en el título de la pestaña, `(3) Home / X`.
const { webFrame } = require('electron');

// Solo en X: en el resto de webs no hace falta, y alterar funciones nativas del navegador (YouTube lo detecta) hace que
// el reproductor se bloquee o dé error
if (/(^|\.)(x|twitter)\.com$/i.test(location.hostname)) {

// `webFrame.executeJavaScript` corre en el mundo de la página, antes de que ejecute sus propios scripts
webFrame.executeJavaScript(`(() => {
  const noop = () => Promise.resolve();
  for (const name of ['setAppBadge', 'clearAppBadge']) {
    try {
      Object.defineProperty(Navigator.prototype, name, { value: noop, configurable: true, writable: true });
    } catch (e) {}
  }
  // X ofrece llaves de acceso (passkeys) al iniciar sesión y en Windows eso abre el diálogo de "Seguridad de Windows".
  // Sin WebAuthn disponible, X sigue con usuario y contraseña
  try {
    Object.defineProperty(window, 'PublicKeyCredential', { value: undefined, configurable: true, writable: true });
  } catch (e) {}
  for (const method of ['get', 'create']) {
    const original = CredentialsContainer.prototype[method];
    if (typeof original !== 'function') continue;
    try {
      Object.defineProperty(CredentialsContainer.prototype, method, {
        configurable: true,
        writable: true,
        value: function (options) {
          if (options && options.publicKey) return Promise.reject(new DOMException('The operation is not allowed.', 'NotAllowedError'));
          return original.apply(this, arguments);
        },
      });
    } catch (e) {}
  }
})()`);
}
