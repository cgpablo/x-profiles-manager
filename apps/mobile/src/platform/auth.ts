import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import type { PlatformAPI } from '@xpm/core';

/** Debe coincidir con el intent-filter de AndroidManifest.xml y con las Redirect URLs de Supabase. */
const REDIRECT_URL = 'rpbuddy://auth-callback';
const TIMEOUT_MS = 5 * 60 * 1000;
/** Margen entre que se cierra la pestaña del navegador y llega el deep link, que pueden llegar en cualquier orden. */
const CLOSE_GRACE_MS = 1500;

/** Abre el login en una pestaña del navegador y recoge el retorno por el deep link `rpbuddy://`. */
export function createMobileAuth(): PlatformAPI['auth'] {
  return {
    begin: async () => ({ redirectTo: REDIRECT_URL }),

    complete: (authUrl) =>
      new Promise<string>((resolve, reject) => {
        const handles: Array<{ remove: () => Promise<void> }> = [];
        const timers: Array<ReturnType<typeof setTimeout>> = [];
        let settled = false;

        const finish = (action: () => void) => {
          if (settled) return;
          settled = true;
          timers.forEach(clearTimeout);
          handles.forEach((h) => void h.remove());
          action();
        };

        timers.push(setTimeout(() => finish(() => reject(new Error('El inicio de sesión ha caducado'))), TIMEOUT_MS));

        void (async () => {
          try {
            handles.push(
              await App.addListener('appUrlOpen', ({ url }) => {
                if (!url.startsWith(REDIRECT_URL)) return;
                void Browser.close().catch(() => {});
                finish(() => resolve(url));
              })
            );
            handles.push(
              await Browser.addListener('browserFinished', () => {
                timers.push(setTimeout(() => finish(() => reject(new Error('Inicio de sesión cancelado'))), CLOSE_GRACE_MS));
              })
            );
            await Browser.open({ url: authUrl });
          } catch (error) {
            finish(() => reject(error instanceof Error ? error : new Error(String(error))));
          }
        })();
      }),
  };
}
