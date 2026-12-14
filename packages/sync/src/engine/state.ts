import type { KindKey } from './kinds';

export interface Known {
  /** Hash de la fila y de sus hijas tal como estaban la última vez que coincidieron con la nube */
  h: string;
  c: string;
  ts: number;
}

export interface PendingChange {
  h: string;
  c: string;
  /** Momento en que se detectó el cambio local; no demuestra cuándo se editó en realidad. */
  ts: number;
  deleted: boolean;
}

export interface KindState {
  /** `updated_at` (reloj del servidor) de la última fila descargada */
  cursor: string | null;
  base: Record<string, Known>;
  pending: Record<string, PendingChange>;
}

export type SyncState = Record<KindKey, KindState>;

/** Solo se puede subir una edición si parte de la versión que sigue en la nube. */
export function canPushOverRemote(
  known: Known | undefined,
  pending: PendingChange | undefined,
  remote: Known,
  isNewDefault: boolean
): boolean {
  if (!pending || pending.ts < remote.ts) return false;
  return known ? known.h === remote.h && known.c === remote.c : isNewDefault;
}

const emptyKind = (): KindState => ({ cursor: null, base: {}, pending: {} });

export const emptyState = (): SyncState => ({
  folders: emptyKind(),
  passwords: emptyKind(),
  mails: emptyKind(),
  profiles: emptyKind(),
  notifications: emptyKind(),
  drafts: emptyKind(),
  sidebarLinks: emptyKind(),
  userSettings: emptyKind(),
  deviceSettings: emptyKind(),
});

const keyFor = (userId: string) => `rpbuddy.sync.v1.${userId}`;

export function loadState(userId: string): SyncState {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return emptyState();
    return { ...emptyState(), ...(JSON.parse(raw) as Partial<SyncState>) };
  } catch {
    return emptyState();
  }
}

export function saveState(userId: string, state: SyncState): void {
  localStorage.setItem(keyFor(userId), JSON.stringify(state));
}

/** Olvida lo sincronizado de una cuenta: la próxima vez se trata como si nunca se hubiera sincronizado. */
export function resetSyncState(userId: string): void {
  localStorage.removeItem(keyFor(userId));
}
