/**
 * Extensiones del navegador integrado. Se usan las versiones de Chrome (el motor es Chromium): se descargan
 * una vez de la tienda, se descomprimen en `userData` y se cargan en la sesión de cada perfil.
 */

import { app, net, Session } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import AdmZip from 'adm-zip';

const CONTROL_PANEL_ID = 'kpmjjdhbcfebfjgdnpjagcndoelnidfj';
const FETCHED_MARKER = '.fetched';
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export interface LoadedExtension {
  id: string;
  name: string;
  version: string;
  /** URL de su página de opciones, si tiene. */
  optionsUrl?: string;
  /** URL de su popup (el panel del icono de la barra), si tiene. */
  popupUrl?: string;
}

const extensionsDir = () => path.join(app.getPath('userData'), 'embedded-extensions');

async function downloadCrx(extensionId: string, dest: string): Promise<void> {
  const url =
    'https://clients2.google.com/service/update2/crx?response=redirect&prodversion=130.0.0.0' +
    `&acceptformat=crx2,crx3&x=id%3D${extensionId}%26uc`;
  const response = await net.fetch(url);
  if (!response.ok) throw new Error(`Extension download failed (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.toString('utf8', 0, 4) !== 'Cr24') throw new Error('The downloaded extension is not a CRX');

  // CRX2: cabecera con clave y firma; CRX3: cabecera protobuf. Después de la cabecera viene un zip normal.
  const version = bytes.readUInt32LE(4);
  const zipStart = version === 2 ? 16 + bytes.readUInt32LE(8) + bytes.readUInt32LE(12) : 12 + bytes.readUInt32LE(8);

  const staging = `${dest}.tmp`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  new AdmZip(bytes.subarray(zipStart)).extractAllTo(staging, true);
  // La fecha de los ficheros del zip es la de la publicación: se anota aparte cuándo se descargó
  fs.writeFileSync(path.join(staging, FETCHED_MARKER), String(Date.now()));
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(staging, dest);
}

/** Carpeta de la extensión lista para cargar: la guardada, o la recién descargada si no la había o está vieja. */
async function ensureExtension(extensionId: string): Promise<string | null> {
  const dest = path.join(extensionsDir(), extensionId);
  const manifest = path.join(dest, 'manifest.json');
  const cached = fs.existsSync(manifest);
  const fetchedAt = Number(fs.existsSync(path.join(dest, FETCHED_MARKER)) ? fs.readFileSync(path.join(dest, FETCHED_MARKER), 'utf8') : 0);
  const stale = cached && Date.now() - fetchedAt > REFRESH_AFTER_MS;
  if (cached && !stale) return dest;

  try {
    fs.mkdirSync(extensionsDir(), { recursive: true });
    await downloadCrx(extensionId, dest);
    return dest;
  } catch (error) {
    console.error(`[Embedded] Could not download extension ${extensionId}:`, error);
    return cached ? dest : null;
  }
}

/** Carga Control Panel for Twitter en la sesión. Devuelve null si no está disponible (sin conexión la primera vez). */
export async function loadControlPanelExtension(session: Session): Promise<LoadedExtension | null> {
  const dir = await ensureExtension(CONTROL_PANEL_ID);
  if (!dir) return null;

  try {
    const extension = await (session.extensions ?? session).loadExtension(dir, { allowFileAccess: true });
    const manifest = extension.manifest as {
      options_page?: string;
      options_ui?: { page?: string };
      action?: { default_popup?: string };
    };
    const page = manifest.options_ui?.page ?? manifest.options_page;
    const popup = manifest.action?.default_popup;
    return {
      id: extension.id,
      name: extension.name,
      version: extension.version,
      optionsUrl: page ? `chrome-extension://${extension.id}/${page}` : undefined,
      popupUrl: popup ? `chrome-extension://${extension.id}/${popup}` : undefined,
    };
  } catch (error) {
    console.error('[Embedded] Could not load the extension:', error);
    return null;
  }
}

/** Borra las extensiones descargadas (se vuelven a bajar al abrir un perfil). */
export function clearExtensionsCache(): void {
  fs.rmSync(extensionsDir(), { recursive: true, force: true });
}

/**
 * Busca una versión nueva de Control Panel for Twitter y, si la hay, la vuelve a cargar en la sesión.
 * Devuelve la extensión cargada y la versión resultante, o `version: null` si no se pudo comprobar.
 */
export async function updateControlPanelExtension(
  session: Session,
  current: LoadedExtension | null
): Promise<{ extension: LoadedExtension | null; version: string | null }> {
  const dest = path.join(extensionsDir(), CONTROL_PANEL_ID);
  try {
    fs.mkdirSync(extensionsDir(), { recursive: true });
    await downloadCrx(CONTROL_PANEL_ID, dest);
  } catch (error) {
    console.error('[Embedded] Could not check for extension updates:', error);
    return { extension: current, version: null };
  }

  const version: string = JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8')).version;
  if (current && current.version === version) return { extension: current, version };

  if (current) {
    try { await (session.extensions ?? session).removeExtension(current.id); } catch {}
  }
  return { extension: await loadControlPanelExtension(session), version };
}

// ---------------------------------------------------------------------------------------------------------------------
// Control Panel for YouTube (https://github.com/insin/control-panel-for-youtube). No está en la tienda de Chrome con un
// identificador estable que podamos usar aquí: se baja el .zip MV3 de la última versión publicada en GitHub.
// ---------------------------------------------------------------------------------------------------------------------

const YOUTUBE_CP_DIR = 'control-panel-for-youtube';
const YOUTUBE_CP_RELEASE = 'https://api.github.com/repos/insin/control-panel-for-youtube/releases/latest';

async function downloadYoutubeCp(dest: string): Promise<void> {
  const release = await net.fetch(YOUTUBE_CP_RELEASE, { headers: { Accept: 'application/vnd.github+json' } });
  if (!release.ok) throw new Error(`Release lookup failed (${release.status})`);
  const asset = ((await release.json()) as { assets?: { name: string; browser_download_url: string }[] }).assets?.find((a) => /\.mv3\.zip$/.test(a.name));
  if (!asset) throw new Error('No MV3 build in the latest release');
  const response = await net.fetch(asset.browser_download_url);
  if (!response.ok) throw new Error(`Extension download failed (${response.status})`);

  const staging = `${dest}.tmp`;
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  new AdmZip(Buffer.from(await response.arrayBuffer())).extractAllTo(staging, true);
  fs.writeFileSync(path.join(staging, FETCHED_MARKER), String(Date.now()));
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(staging, dest);
}

async function ensureYoutubeCp(): Promise<string | null> {
  const dest = path.join(extensionsDir(), YOUTUBE_CP_DIR);
  const cached = fs.existsSync(path.join(dest, 'manifest.json'));
  const fetchedAt = Number(fs.existsSync(path.join(dest, FETCHED_MARKER)) ? fs.readFileSync(path.join(dest, FETCHED_MARKER), 'utf8') : 0);
  if (cached && Date.now() - fetchedAt <= REFRESH_AFTER_MS) return dest;
  try {
    fs.mkdirSync(extensionsDir(), { recursive: true });
    await downloadYoutubeCp(dest);
    return dest;
  } catch (error) {
    console.error('[Embedded] Could not download Control Panel for YouTube:', error);
    return cached ? dest : null;
  }
}

/** Carga Control Panel for YouTube en la sesión. Devuelve null si no está disponible (sin conexión la primera vez). */
export async function loadControlPanelForYoutube(session: Session): Promise<LoadedExtension | null> {
  const dir = await ensureYoutubeCp();
  if (!dir) return null;
  try {
    const extension = await (session.extensions ?? session).loadExtension(dir, { allowFileAccess: true });
    const manifest = extension.manifest as { options_page?: string; options_ui?: { page?: string } };
    const page = manifest.options_ui?.page ?? manifest.options_page;
    return {
      id: extension.id,
      name: extension.name,
      version: extension.version,
      optionsUrl: page ? `chrome-extension://${extension.id}/${page}` : undefined,
    };
  } catch (error) {
    console.error('[Embedded] Could not load Control Panel for YouTube:', error);
    return null;
  }
}

/** Busca una versión nueva de Control Panel for YouTube y, si la hay, la vuelve a cargar. `version: null` si no se pudo. */
export async function updateControlPanelForYoutube(
  session: Session,
  current: LoadedExtension | null
): Promise<{ extension: LoadedExtension | null; version: string | null }> {
  const dest = path.join(extensionsDir(), YOUTUBE_CP_DIR);
  try {
    fs.mkdirSync(extensionsDir(), { recursive: true });
    await downloadYoutubeCp(dest);
  } catch (error) {
    console.error('[Embedded] Could not check for Control Panel for YouTube updates:', error);
    return { extension: current, version: null };
  }
  const version: string = JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8')).version;
  if (current && current.version === version) return { extension: current, version };
  if (current) {
    try { await (session.extensions ?? session).removeExtension(current.id); } catch {}
  }
  return { extension: await loadControlPanelForYoutube(session), version };
}
