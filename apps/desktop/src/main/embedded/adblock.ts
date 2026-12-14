/**
 * Ghostblock: bloqueador de anuncios y rastreadores del navegador integrado. Electron no puede ejecutar la extensión
 * uBlock Origin (le falta `webNavigation`), así que se usa el motor de Ghostery, que entiende los filtros de uBlock
 * Origin, con las mismas listas que uBlock Origin trae activadas por defecto. Va aparte de las extensiones: se activa
 * en cada sesión.
 */

import { app, ipcMain, net, Session } from 'electron';
import { ElectronBlocker } from '@ghostery/adblocker-electron';
import * as fs from 'fs';
import * as path from 'path';
import { addPreload } from './preloads';

const PRELOAD_PATH = path.resolve(require.resolve('@ghostery/adblocker-electron-preload'));

export const FILTER_LISTS = [
  { name: 'uBlock filters', url: 'https://ublockorigin.github.io/uAssets/filters/filters.min.txt' },
  { name: 'uBlock filters – Badware risks', url: 'https://ublockorigin.github.io/uAssets/filters/badware.min.txt' },
  { name: 'uBlock filters – Privacy', url: 'https://ublockorigin.github.io/uAssets/filters/privacy.min.txt' },
  { name: 'uBlock filters – Quick fixes', url: 'https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt' },
  { name: 'uBlock filters – Unbreak', url: 'https://ublockorigin.github.io/uAssets/filters/unbreak.min.txt' },
  { name: 'EasyList', url: 'https://easylist.to/easylist/easylist.txt' },
  { name: 'EasyPrivacy', url: 'https://easylist.to/easylist/easyprivacy.txt' },
];
/**
 * Dominios donde no se bloquea nada: X (ya lo cubre Control Panel for Twitter) y YouTube, que detecta el bloqueador y
 * recarga el reproductor (la canción se reinicia a medias).
 */
export const EXEMPT_DOMAINS = ['x.com', 'twitter.com', 'twimg.com', 't.co', 'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com', 'ytimg.com'];
const REFRESH_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

const dir = () => path.join(app.getPath('userData'), 'embedded-adblock');
const cacheFile = () => path.join(dir(), 'engine.bin');
const configFile = () => path.join(dir(), 'config.json');

function isExempt(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname;
    return EXEMPT_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/** Una petición no se toca si la página que la pide, o la propia petición, es de un dominio excluido. */
function skip(details: { url: string; webContents?: { getURL(): string; isDestroyed(): boolean } | null }): boolean {
  const wc = details.webContents;
  const page = wc && !wc.isDestroyed() ? wc.getURL() : undefined;
  return isExempt(page) || isExempt(details.url);
}

let engine: ElectronBlocker | null = null;
let loading: Promise<ElectronBlocker | null> | null = null;
let ipcReady = false;
/** Dónde se abre YouTube: ventana normal, ventana pequeña flotante, reproductor en el panel lateral o pestaña del perfil activo. */
export type YoutubeMode = 'window' | 'pip' | 'panel' | 'tab';

interface Config {
  enabled: boolean;
  youtubeMode: YoutubeMode;
  youtubeCollapsed: boolean;
}
let config: Config | null = null;
const wired = new WeakSet<Session>();

function readConfig(): Config {
  if (config === null) {
    let saved: Partial<Config> & { youtubePip?: boolean } = {};
    try {
      saved = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    } catch {}
    config = {
      enabled: saved.enabled !== false,
      youtubeCollapsed: saved.youtubeCollapsed === true,
      youtubeMode: saved.youtubeMode === 'pip' || saved.youtubeMode === 'panel' || saved.youtubeMode === 'window' || saved.youtubeMode === 'tab' ? saved.youtubeMode : saved.youtubePip ? 'pip' : 'window',
    };
  }
  return config;
}

function saveConfig(): void {
  try {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(configFile(), JSON.stringify(readConfig()));
  } catch {}
}

/** Si el bloqueo está activo (se recuerda entre sesiones). */
export const isAdblockEnabled = (): boolean => readConfig().enabled;
export function setAdblockEnabled(enabled: boolean): void {
  readConfig().enabled = enabled;
  saveConfig();
}

/** Dónde se abre YouTube. */
export const isYoutubeCollapsed = (): boolean => readConfig().youtubeCollapsed;
export function setYoutubeCollapsed(collapsed: boolean): void {
  readConfig().youtubeCollapsed = collapsed;
  saveConfig();
}
export const youtubeMode = (): YoutubeMode => readConfig().youtubeMode;
export function setYoutubeMode(mode: YoutubeMode): void {
  readConfig().youtubeMode = mode;
  saveConfig();
}
export const youtubeStatus = () => ({
  mode: readConfig().youtubeMode,
  collapsed: readConfig().youtubeCollapsed,
});

export function adblockStatus() {
  let updatedAt: number | null = null;
  try { updatedAt = fs.statSync(cacheFile()).mtimeMs; } catch {}
  return {
    enabled: isAdblockEnabled(),
    ready: engine !== null,
    updatedAt,
    lists: FILTER_LISTS.map((list) => list.name),
  };
}

function loadEngine(): Promise<ElectronBlocker | null> {
  const file = cacheFile();
  try {
    // Las listas cambian a diario: pasados unos días se descarga el motor de nuevo
    if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs > REFRESH_AFTER_MS) fs.rmSync(file, { force: true });
    fs.mkdirSync(dir(), { recursive: true });
  } catch {}

  return ElectronBlocker.fromLists(net.fetch as unknown as typeof fetch, FILTER_LISTS.map((list) => list.url), { enableCompression: true }, {
    path: file,
    read: fs.promises.readFile,
    write: fs.promises.writeFile,
  })
    .then((created) => {
      engine = created;
      return created;
    })
    .catch((error) => {
      console.error('[Embedded] Could not load the ad blocker:', error);
      return null;
    });
}

/** Vuelve a descargar las listas. Los manejadores de las sesiones usan siempre el motor actual. */
export async function updateAdblockLists(): Promise<boolean> {
  fs.rmSync(cacheFile(), { force: true });
  const fresh = await loadEngine();
  loading = Promise.resolve(fresh ?? engine);
  return fresh !== null;
}

/** Activa el bloqueo en la sesión de un perfil. Sin conexión la primera vez (sin listas guardadas), se queda sin bloqueo. */
export async function enableAdblock(session: Session): Promise<void> {
  if (wired.has(session)) return;
  loading ??= loadEngine();
  if (!(await loading)) {
    loading = null;
    return;
  }
  if (wired.has(session)) return;
  wired.add(session);

  // `enableBlockingInSession` registra los manejadores IPC en cada llamada y falla con la segunda sesión: se hace a mano
  if (!ipcReady) {
    ipcReady = true;
    ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) =>
      isAdblockEnabled() && !isExempt(event.sender.getURL()) && !isExempt(url) ? engine?.onInjectCosmeticFilters(event, url, msg) : undefined);
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (event) =>
      isAdblockEnabled() && !isExempt(event.sender.getURL()) ? engine?.onIsMutationObserverEnabled(event) : false);
  }
  addPreload(session, PRELOAD_PATH);
  session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) =>
    isAdblockEnabled() && engine && !skip(details) ? engine.onHeadersReceived(details, callback) : callback({}));
  session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) =>
    isAdblockEnabled() && engine && !skip(details) ? engine.onBeforeRequest(details, callback) : callback({}));
}
