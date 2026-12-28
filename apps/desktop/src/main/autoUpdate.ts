/**
 * Auto-actualización de la versión instalada en Windows (NSIS). El .exe portable, macOS y desarrollo no se
 * tocan: ahí sigue el aviso manual de la interfaz.
 *
 * El estado del updater se guarda aquí y se emite a la interfaz, que muestra el progreso y el botón de reinicio.
 */

import { app, BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { AutoUpdateState } from '@xpm/core';

const RECHECK_MS = 6 * 60 * 60 * 1000;

const isInstalledWindows = () =>
  process.platform === 'win32' && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE;

let state: AutoUpdateState = { enabled: false, phase: 'idle' };

function setState(patch: Partial<AutoUpdateState>): void {
  state = { ...state, ...patch };
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('xpm:app-update', state);
  }
}

export const getAutoUpdateState = (): AutoUpdateState => state;

/** Busca una versión nueva (descarga sola si la hay). No hace nada si la actualización automática no está activa. */
export async function checkForAppUpdate(): Promise<AutoUpdateState> {
  if (!state.enabled) return state;
  // Ya descargada o en curso: no se reinicia la comprobación
  if (state.phase === 'checking' || state.phase === 'downloading' || state.phase === 'ready') return state;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    console.error('[autoUpdate]', err);
    setState({ phase: 'error', error: err instanceof Error ? err.message : String(err) });
  }
  return state;
}

export function installAppUpdate(): void {
  if (state.enabled && state.phase === 'ready') autoUpdater.quitAndInstall();
}

export function setupAutoUpdate(): void {
  if (!isInstalledWindows()) return;

  state = { enabled: true, phase: 'idle' };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => setState({ phase: 'checking', error: undefined }));
  autoUpdater.on('update-available', (info) => setState({ phase: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => setState({ phase: 'none', version: undefined }));
  autoUpdater.on('download-progress', (progress) => setState({ phase: 'downloading', percent: Math.round(progress.percent) }));
  autoUpdater.on('update-downloaded', (info) => setState({ phase: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', (err) => {
    console.error('[autoUpdate]', err);
    setState({ phase: 'error', error: err?.message ?? String(err) });
  });

  void checkForAppUpdate();
  setInterval(() => void checkForAppUpdate(), RECHECK_MS);
}
