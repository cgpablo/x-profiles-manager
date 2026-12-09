/**
 * Retorno del login OAuth en desktop: un servidor HTTP en 127.0.0.1 que recibe la redirección
 * del navegador del sistema. Funciona igual en desarrollo y empaquetado, sin registrar protocolos.
 */

import * as http from 'http';
import { BrowserWindow, shell } from 'electron';

const PORT = 51789;
const CALLBACK_PATH = '/auth/callback';
const TIMEOUT_MS = 5 * 60 * 1000;

export const OAUTH_REDIRECT_URL = `http://127.0.0.1:${PORT}${CALLBACK_PATH}`;

const DONE_PAGE = `<!doctype html><meta charset="utf-8"><title>RP Buddy</title>
<body style="font-family:system-ui;background:#15202b;color:#fff;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><h2>Listo</h2><p>Ya puedes volver a RP Buddy y cerrar esta pestaña.</p></div></body>`;

interface Pending {
  server: http.Server;
  result: Promise<string>;
  cancel: (reason: Error) => void;
}

let pending: Pending | null = null;

function cancelPending(reason: Error): void {
  pending?.cancel(reason);
  pending = null;
}

/** Abre el puerto de retorno. Cancela cualquier inicio de sesión anterior que siguiera esperando. */
export function beginOAuth(): Promise<{ redirectTo: string }> {
  cancelPending(new Error('Inicio de sesión cancelado'));

  return new Promise((resolveBegin, rejectBegin) => {
    let resolveResult!: (url: string) => void;
    let rejectResult!: (error: Error) => void;
    const result = new Promise<string>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    result.catch(() => {});

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(DONE_PAGE);
      resolveResult(url.toString());
      BrowserWindow.getAllWindows()[0]?.focus();
    });

    const timer = setTimeout(() => cancelPending(new Error('El inicio de sesión ha caducado')), TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(timer);
      server.close();
      if (pending?.server === server) pending = null;
    };
    result.then(cleanup, cleanup);

    server.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      rejectBegin(
        new Error(
          error.code === 'EADDRINUSE'
            ? `El puerto ${PORT} está ocupado; cierra lo que lo use e inténtalo de nuevo`
            : error.message
        )
      );
    });

    server.listen(PORT, '127.0.0.1', () => {
      pending = { server, result, cancel: rejectResult };
      resolveBegin({ redirectTo: OAUTH_REDIRECT_URL });
    });
  });
}

/** Abre la URL de autorización en el navegador del sistema y espera a la URL de retorno. */
export async function completeOAuth(authUrl: string): Promise<string> {
  if (!pending) throw new Error('El inicio de sesión no está preparado');
  if (!/^https:\/\//i.test(authUrl)) throw new Error('URL de autorización no válida');
  const { result } = pending;
  await shell.openExternal(authUrl);
  return result;
}
