/**
 * Aviso de nuevas versiones: se consulta la última release de GitHub y, si es posterior a la instalada, se
 * ofrece descargarla. No se instala nada solo: macOS sin firmar, el .exe portable de Windows y Android exigen
 * que lo haga la persona, así que lo honesto es avisar y llevarla a la descarga.
 */

import type { PlatformId } from '@xpm/core';
import { t } from '../i18n';

export const RELEASES_API = 'https://api.github.com/repos/cgpablo/x-profiles-manager/releases/latest';

export interface UpdateInfo {
  version: string;
  /** Página de la release (notas de la versión) */
  url: string;
  /** Fichero para esta plataforma, si la release lo trae */
  downloadUrl: string | null;
  publishedAt: string | null;
}

interface GithubAsset {
  name: string;
  browser_download_url: string;
}

interface GithubRelease {
  tag_name: string;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  assets?: GithubAsset[];
}

/** Partes numéricas de una versión: "v3.1.0" → [3, 1, 0]. `null` si no es una versión. */
export function parseVersion(raw: string): number[] | null {
  const match = raw.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Negativo si `a` < `b`, 0 si iguales, positivo si `a` > `b`. */
export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

const ASSET_PATTERNS: Partial<Record<PlatformId, RegExp>> = {
  darwin: /\.dmg(\.zip)?$/i,
  win32: /\.exe(\.(zip|7z))?$/i,
  linux: /\.(appimage|deb)$/i,
  android: /\.apk$/i,
};

export function pickAsset(assets: GithubAsset[] | undefined, platform: PlatformId): GithubAsset | null {
  const pattern = ASSET_PATTERNS[platform];
  if (!pattern || !assets) return null;
  const matches = assets.filter((asset) => pattern.test(asset.name));
  return matches.find((asset) => !/setup/i.test(asset.name)) ?? matches[0] ?? null;
}

/** La release más reciente si es posterior a `current`; `null` si ya se tiene la última. Lanza si no se puede consultar. */
export async function checkForUpdate(
  current: string,
  platform: PlatformId,
  fetchFn: typeof fetch = fetch
): Promise<UpdateInfo | null> {
  const installed = parseVersion(current);
  if (!installed) return null;

  const response = await fetchFn(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
  if (!response.ok) throw new Error(t('GitHub responded {status}', { status: response.status }));
  const release = (await response.json()) as GithubRelease;
  if (release.draft || release.prerelease) return null;

  const latest = parseVersion(release.tag_name);
  if (!latest || compareVersions(latest, installed) <= 0) return null;

  return {
    version: latest.join('.'),
    url: release.html_url,
    downloadUrl: pickAsset(release.assets, platform)?.browser_download_url ?? null,
    publishedAt: release.published_at ?? null,
  };
}
