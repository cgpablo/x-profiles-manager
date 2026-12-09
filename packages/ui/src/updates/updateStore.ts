/**
 * Estado compartido de las actualizaciones: lo usan el aviso superior y la sección About de Settings.
 * La comprobación automática se hace como mucho una vez cada pocas horas (GitHub limita las consultas sin cuenta).
 */

import { useSyncExternalStore } from 'react';
import { getPlatformAPI } from '../platform';
import { checkForUpdate } from './updateCheck';
import type { UpdateInfo } from './updateCheck';

const CACHE_KEY = 'rpbuddy.update.check';
const DISMISSED_KEY = 'rpbuddy.update.dismissed';
const AUTO_CHECK_MS = 6 * 60 * 60 * 1000;

export interface UpdateState {
  /** Versión instalada. `null` si la plataforma no la informa */
  current: string | null;
  update: UpdateInfo | null;
  checking: boolean;
  checkedAt: number | null;
  error: string | null;
  /** El aviso de esta versión se ha descartado ("Later") */
  dismissed: boolean;
}

let state: UpdateState = { current: null, update: null, checking: false, checkedAt: null, error: null, dismissed: false };
const listeners = new Set<() => void>();

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function loadCache(): { at: number; update: UpdateInfo | null; current: string } | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

const isDismissed = (update: UpdateInfo | null) => !!update && localStorage.getItem(DISMISSED_KEY) === update.version;

/** Comprueba si hay versión nueva. Sin `force`, se reutiliza el último resultado si es reciente. */
export async function runUpdateCheck(force = false): Promise<void> {
  if (state.checking) return;
  const api = getPlatformAPI();
  const info = await api.system.getInfo().catch(() => ({}));
  const current: string | undefined = (info as { appVersion?: string }).appVersion;
  if (!current) return;

  const cached = loadCache();
  if (!force && cached && cached.current === current && Date.now() - cached.at < AUTO_CHECK_MS) {
    set({ current, update: cached.update, checkedAt: cached.at, error: null, dismissed: isDismissed(cached.update) });
    return;
  }

  set({ current, checking: true, error: null });
  try {
    const update = await checkForUpdate(current, api.platform);
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), update, current }));
    set({ update, checking: false, checkedAt: Date.now(), dismissed: isDismissed(update) });
  } catch (error) {
    // Sin conexión o sin cuota de GitHub: no es un problema de la app, se reintentará más tarde
    set({ checking: false, error: error instanceof Error ? error.message : String(error) });
  }
}

/** Descarta el aviso de esta versión: no volverá a salir hasta que haya otra más nueva. */
export function dismissUpdate(): void {
  if (state.update) localStorage.setItem(DISMISSED_KEY, state.update.version);
  set({ dismissed: true });
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state
  );
}
