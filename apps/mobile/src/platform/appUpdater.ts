import { registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

/** Plugin propio (Kotlin: AppUpdaterPlugin.kt): descarga el APK de la release e instala la actualización. */
interface AppUpdaterPlugin {
  /** Se rechaza con code `needs-permission` si hay que permitir antes "instalar apps desconocidas". */
  install(options: { url: string }): Promise<void>;
  addListener(event: 'progress', handler: (data: { percent: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'installResult', handler: (data: { status: number; message?: string }) => void): Promise<PluginListenerHandle>;
}

const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

export async function installUpdate(url: string, onProgress?: (percent: number) => void): Promise<void> {
  const handles: PluginListenerHandle[] = [];
  if (onProgress) handles.push(await AppUpdater.addListener('progress', ({ percent }) => onProgress(percent)));
  // Si la instalación falla (p. ej. firma distinta a la instalada), Android lo avisa un momento después
  let fail: (error: Error) => void = () => {};
  const failure = new Promise<void>((_, reject) => (fail = reject));
  failure.catch(() => {});
  handles.push(await AppUpdater.addListener('installResult', ({ message }) => fail(new Error(message ?? 'Install failed'))));
  try {
    await AppUpdater.install({ url });
    await Promise.race([failure, new Promise<void>((resolve) => setTimeout(resolve, 20_000))]);
  } catch (error) {
    const err = error as { code?: string; message?: string };
    throw err.code === 'needs-permission' ? new Error('needs-permission') : new Error(err.message ?? String(error));
  } finally {
    handles.forEach((handle) => void handle.remove());
  }
}
