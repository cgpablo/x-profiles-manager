/**
 * Auto-actualización de la versión instalada en Windows (NSIS). El .exe portable, macOS y desarrollo no se
 * tocan: ahí sigue el aviso manual de la interfaz.
 */

import { app, dialog } from 'electron';
import { autoUpdater } from 'electron-updater';

const isInstalledWindows = () =>
  process.platform === 'win32' && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE;

export function setupAutoUpdate(): void {
  if (!isInstalledWindows()) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('error', (err) => console.error('[autoUpdate]', err));

  autoUpdater.on('update-downloaded', async (info) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Reiniciar ahora', 'Más tarde'],
      defaultId: 0,
      cancelId: 1,
      title: 'Actualización lista',
      message: `RP Buddy ${info.version} está listo para instalarse.`,
      detail: 'Tus perfiles y sesiones se conservan. Si eliges "Más tarde" se instalará al cerrar la app.',
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });

  autoUpdater.checkForUpdates().catch((err) => console.error('[autoUpdate]', err));
}
