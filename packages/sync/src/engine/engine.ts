/**
 * Motor de sincronización con Supabase, entidad a entidad.
 *
 * Cada ciclo: detecta lo que ha cambiado en local, aplica lo nuevo de la nube y sube los cambios
 * locales que no entran en conflicto con cambios de otros dispositivos.
 */

import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { SharedSet, SyncRemoteChanges, SyncSnapshot, SyncSnapshotOptions } from '@xpm/core';
import { DecryptionError, keyedHash, unwrapPrivateKey } from '../crypto';
import { fetchUserKeys } from '../encryption';
import { fetchSharedSet } from './shared';
import { stableStringify } from './hash';
import { ImageSync } from './images';
import type { ImageResizer } from './images';
import { getSupabase } from '../client';
import { registerDevice } from '../device';
import type { DevicePlatform } from '../device';
import { buildKinds } from './kinds';
import type { Item, Kind, KindContext, KindKey, Row } from './kinds';
import { canPushOverRemote, loadState, saveState } from './state';
import type { KindState, SyncState } from './state';

export interface LocalApi {
  getSnapshot(options?: SyncSnapshotOptions): Promise<SyncSnapshot>;
  applyRemote(changes: SyncRemoteChanges): Promise<void>;
  applyShared(shared: SharedSet): Promise<void>;
  readImage(path: string): Promise<Uint8Array | null>;
  saveImage(fileName: string, data: Uint8Array): Promise<string>;
}

export interface SyncEngineOptions {
  userId: string;
  device: { name: string; platform: DevicePlatform };
  local: LocalApi;
  /** Clave de datos de la cuenta, si este dispositivo la tiene: sin ella contraseñas y correos no se sincronizan */
  dek?: Uint8Array | null;
  /** Reduce las imágenes de perfil antes de subirlas, para ahorrar cuota. Sin él se suben tal cual */
  resizeImage?: ImageResizer;
  /** Se llama tras aplicar en local cambios que vienen de la nube, para que la UI se recargue */
  onLocalDataChanged?: () => void;
  /** Se llama cuando cambian los repartos (alguien comparte, acepta, revoca...) para refrescar sus listas */
  onSharesChanged?: () => void;
}

export type SyncStep = 'preparing' | 'downloading' | 'uploading';

/** Qué ha movido un ciclo de sincronización, por tipo de dato. */
export interface SyncActivity {
  at: number;
  pushed: Partial<Record<KindKey | 'images' | 'shared', number>>;
  pulled: Partial<Record<KindKey | 'images' | 'shared', number>>;
}

interface StatusBase {
  lastSyncedAt: number | null;
  /** Último ciclo que subió o bajó algo (los ciclos sin cambios no lo sustituyen) */
  lastActivity: SyncActivity | null;
  /** Imágenes de perfil que no se sincronizan (fichero ausente o que no se ha podido convertir) */
  skippedImages: number;
  /** Perfiles que otras personas te han compartido y aún no has aceptado */
  pendingShares: number;
}

export type SyncStatus = StatusBase &
  (
    | { state: 'idle' }
    | { state: 'syncing'; step: SyncStep }
    | { state: 'offline' }
    | { state: 'error'; message: string }
  );

const PAGE_SIZE = 1000;
const PUSH_CHUNK = 100;
/** Cada cuánto se miran los datos locales para ver si hay algo que subir (no usa red) */
const LOCAL_CHECK_MS = 2_000;
/** Cada cuánto se pregunta a la nube por cambios de otros dispositivos si no hay conexión en vivo */
const REMOTE_CHECK_MS = 60_000;
/** Con la conexión en vivo activa, el sondeo es solo una red de seguridad */
const REMOTE_CHECK_LIVE_MS = 5 * 60_000;
/**
 * Lo que comparten otras personas no llega por la conexión en vivo (esas filas son de otro usuario), así que quien
 * recibe perfiles compartidos los comprueba con más frecuencia para ver los cambios del dueño.
 */
const REMOTE_CHECK_SHARED_MS = 20_000;
/** Los avisos en vivo que llegan juntos (p. ej. un perfil y sus enlaces) provocan un único ciclo */
const REALTIME_DEBOUNCE_MS = 800;
/** Los avisos de hijas que llegan justo tras nuestra propia subida son nuestros */
const OWN_ECHO_MS = 3_000;
const REALTIME_TABLES = [
  'folders',
  'profiles',
  'profile_fc_links',
  'profile_notifications',
  'user_settings',
  'user_sidebar_items',
  'device_settings',
  'post_drafts',
  'user_sidebar_links',
  'passwords',
  'mails',
  'profile_passwords',
  'profile_mails',
];
const CHILD_TABLES = new Set(['profile_fc_links', 'user_sidebar_items', 'profile_passwords', 'profile_mails']);

const isoOf = (ms: number): string => new Date(ms).toISOString();
const parseMs = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
};

interface Applied {
  upserts: Item[];
  removeIds: string[];
}

interface ChildJob {
  kind: Kind;
  item: Item;
  ts: number;
}

export class SyncEngine {
  private readonly sb: SupabaseClient = getSupabase();
  private readonly ctx: KindContext;
  private readonly images: ImageSync;
  private imagesChecked = false;
  private kinds: Kind[];
  private dek: Uint8Array | null;
  /** Elementos de la nube que no se han podido descifrar en el último ciclo */
  private undecryptable = 0;
  private state: SyncState;
  private status: SyncStatus = { state: 'idle', lastSyncedAt: null, lastActivity: null, skippedImages: 0, pendingShares: 0 };
  private activity: Omit<SyncActivity, 'at'> = { pushed: {}, pulled: {} };
  private listeners = new Set<(status: SyncStatus) => void>();
  private running: Promise<void> | null = null;
  private rerun = false;
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private stopped = true;
  private deviceRegistered = false;
  private channel: RealtimeChannel | null = null;
  private realtimeOk = false;
  private privateKey: Uint8Array | null = null;
  private pendingShares = 0;
  private nextShareExpiry: number | null = null;
  /** Huella de lo compartido que se aplicó la última vez: si no cambia, no se vuelve a aplicar */
  private lastSharedKey: string | null = null;
  private receivingShares = false;
  private sharedHashes = new Map<string, string>();
  /** Carpeta/orden de cada compartido tal como se sabe que está en la nube (o se aplicó aquí), para detectar cambios locales */
  private placementKnown = new Map<string, string>();
  private realtimeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Lo que acabamos de subir: sus avisos en vivo son eco nuestro y no hace falta reaccionar */
  private pushed = new Map<string, { ts: number; at: number }>();
  private lastPushAt = 0;
  /** Elementos locales de la última detección, por tipo */
  private localItems = new Map<KindKey, Map<string, Item>>();

  constructor(private readonly options: SyncEngineOptions) {
    this.state = loadState(options.userId);
    this.images = new ImageSync(this.sb, options.userId, options.local, options.resizeImage);
    this.ctx = { userId: options.userId, deviceId: '', imagePathFor: (profile) => this.images.imagePathFor(profile) };
    this.dek = options.dek ?? null;
    this.kinds = buildKinds(this.dek);
  }

  // ───────────────────────── Ciclo de vida ─────────────────────────

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.timers.push(setInterval(() => void this.checkLocal(), LOCAL_CHECK_MS));
    this.timers.push(setInterval(() => this.pollRemote(), REMOTE_CHECK_SHARED_MS));
    window.addEventListener('focus', this.onWake);
    window.addEventListener('online', this.onWake);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.subscribeRealtime();
    void this.syncNow();
  }

  stop(): void {
    this.stopped = true;
    if (this.realtimeTimer) clearTimeout(this.realtimeTimer);
    this.realtimeTimer = null;
    if (this.channel) void this.sb.removeChannel(this.channel);
    this.channel = null;
    this.realtimeOk = false;
    this.timers.forEach(clearInterval);
    this.timers = [];
    window.removeEventListener('focus', this.onWake);
    window.removeEventListener('online', this.onWake);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** Pregunta a la nube de vez en cuando; con la conexión en vivo activa basta con hacerlo mucho menos. */
  private pollRemote(): void {
    // Algo de lo compartido contigo caduca ahora: se retira sin esperar al siguiente ciclo
    if (this.nextShareExpiry && Date.now() >= this.nextShareExpiry) {
      this.nextShareExpiry = null;
      void this.syncNow();
      return;
    }
    const last = this.status.lastSyncedAt ?? 0;
    const every = this.receivingShares ? REMOTE_CHECK_SHARED_MS : this.realtimeOk ? REMOTE_CHECK_LIVE_MS : REMOTE_CHECK_MS;
    if (Date.now() - last >= every - 1_000) void this.syncNow();
  }

  // ───────────────────────── Cambios en vivo ─────────────────────────

  private subscribeRealtime(): void {
    // Nombre único por arranque: un canal con el mismo nombre se reutiliza y ya no admite nuevos avisos
    const channel = this.sb.channel(`rpbuddy-sync-${this.options.userId}-${crypto.randomUUID().slice(0, 8)}`);
    for (const table of REALTIME_TABLES) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `user_id=eq.${this.options.userId}` },
        (payload) => this.onRealtime(table, (payload.new ?? {}) as Row)
      );
    }
    // Los repartos no llevan `user_id`: se escucha como dueño y como destinatario
    for (const column of ['owner_id', 'recipient_id']) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profile_shares', filter: `${column}=eq.${this.options.userId}` },
        () => this.onSharesRealtime()
      );
    }
    channel.subscribe((status) => {
      this.realtimeOk = status === 'SUBSCRIBED';
      // Al (re)conectar se pueden haber perdido avisos: se pone al día
      if (this.realtimeOk && !this.stopped) void this.syncNow();
    });
    this.channel = channel;
  }

  private onSharesRealtime(): void {
    if (this.stopped) return;
    this.options.onSharesChanged?.();
    if (this.realtimeTimer) clearTimeout(this.realtimeTimer);
    this.realtimeTimer = setTimeout(() => void this.syncNow(), REALTIME_DEBOUNCE_MS);
  }

  private onRealtime(table: string, row: Row): void {
    if (this.stopped) return;
    if (CHILD_TABLES.has(table)) {
      if (this.running || Date.now() - this.lastPushAt < OWN_ECHO_MS) return;
    } else {
      const kind = this.kinds.find((k) => k.table === table);
      const own = kind ? this.pushed.get(`${table}:${row[kind.pk]}`) : undefined;
      if (own && own.ts === parseMs(row.client_updated_at)) return;
    }
    if (this.realtimeTimer) clearTimeout(this.realtimeTimer);
    this.realtimeTimer = setTimeout(() => void this.syncNow(), REALTIME_DEBOUNCE_MS);
  }

  private rememberPushed(table: string, id: string, ts: number): void {
    const now = Date.now();
    this.lastPushAt = now;
    this.pushed.set(`${table}:${id}`, { ts, at: now });
    if (this.pushed.size > 500) {
      for (const [key, value] of this.pushed) if (now - value.at > 60_000) this.pushed.delete(key);
    }
  }

  private onWake = () => void this.syncNow();
  private onVisibility = () => {
    if (document.visibilityState === 'visible') void this.syncNow();
  };

  /** Activa (o desactiva, con `null`) la sincronización de contraseñas y correos y lanza un ciclo. */
  setDek(dek: Uint8Array | null): void {
    this.dek = dek;
    this.kinds = buildKinds(dek);
    this.privateKey = null;
    this.lastSharedKey = null;
    this.placementKnown.clear();
    if (!this.stopped) void this.syncNow();
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setStatus(next: SyncStatus): void {
    this.status = next;
    this.listeners.forEach((l) => l(next));
  }

  // ───────────────────────── Disparadores ─────────────────────────

  /** Mira solo los datos locales: si hay cambios sin subir, lanza un ciclo completo. */
  private async checkLocal(): Promise<void> {
    if (this.stopped || this.running || !this.deviceRegistered) return;
    try {
      const kinds = this.kinds;
      const snapshot = await this.options.local.getSnapshot({ includeSecrets: kinds.some((k) => k.key === 'passwords') });
      if (this.stopped || this.running || kinds !== this.kinds) return;
      const hasChanges = this.detect(snapshot, kinds) || this.images.hasUnprocessed(snapshot.profiles) || this.placementChanged(snapshot);
      if (hasChanges) void this.syncNow();
    } catch {
      /* el siguiente ciclo lo reintenta */
    }
  }

  syncNow(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.rerun = false;
          await this.cycle();
        } while (this.rerun && !this.stopped);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  // ───────────────────────── Ciclo ─────────────────────────

  private async cycle(): Promise<void> {
    const { lastSyncedAt, lastActivity, skippedImages, pendingShares } = this.status;
    const syncing = (step: SyncStep) =>
      this.setStatus({ state: 'syncing', step, lastSyncedAt, lastActivity, skippedImages, pendingShares });
    syncing('preparing');
    this.activity = { pushed: {}, pulled: {} };
    try {
      if (!this.deviceRegistered) {
        this.ctx.deviceId = await registerDevice(this.options.userId, this.options.device);
        this.deviceRegistered = true;
      }

      // Las instantáneas y los tipos van siempre a la par: si cambia la clave a mitad de ciclo, se usa la de ahora
      const kinds = this.kinds;
      const snap = () => this.options.local.getSnapshot({ includeSecrets: kinds.some((k) => k.key === 'passwords') });
      this.undecryptable = 0;

      let snapshot = await snap();
      // Imágenes que están en la nube pero ya no en este dispositivo: se vuelven a bajar (una vez por sesión)
      if (!this.imagesChecked) {
        this.imagesChecked = true;
        const repaired = await this.images.repairMissing(snapshot.profiles);
        if (repaired.length > 0) {
          await this.options.local.applyRemote({ folders: { upsert: [], removeIds: [] }, profiles: { upsert: repaired, removeIds: [] } });
          this.count('pulled', 'images', repaired.length);
          this.options.onLocalDataChanged?.();
          snapshot = await snap();
        }
      }
      // Las imágenes nuevas se suben antes que la fila del perfil que las referencia
      this.count('pushed', 'images', await this.images.upload(snapshot.profiles));
      this.detect(snapshot, kinds);

      syncing('downloading');
      const applied = new Map<KindKey, Applied>();
      const pulledState = new Map<KindKey, KindState>();
      for (const kind of kinds) {
        const { cursor, base, pending } = this.state[kind.key];
        const st = { cursor, base: { ...base }, pending: { ...pending } };
        applied.set(kind.key, await this.pull(kind, st));
        pulledState.set(kind.key, st);
      }
      await this.applyLocally(applied, kinds);
      // Si falla la descarga o el guardado local, el próximo ciclo debe volver a leer esas filas.
      for (const [key, st] of pulledState) this.state[key] = st;

      snapshot = await snap();
      // Lo que otras personas han compartido contigo (solo con la clave de cifrado de este dispositivo)
      await this.refreshShared(snapshot);
      this.count('pushed', 'images', await this.images.upload(snapshot.profiles));
      this.detect(snapshot, kinds);

      syncing('uploading');
      const rejected = new Map<KindKey, Applied>();
      const childJobs: ChildJob[] = [];
      for (const kind of kinds) rejected.set(kind.key, await this.push(kind, childJobs));
      // Las hijas (enlaces a perfiles, etc.) van al final: ya existen todas las filas a las que apuntan
      await this.pushChildren(childJobs);
      await this.applyLocally(rejected, kinds);
      await this.images.cleanup();

      this.persist();
      const moved = [...Object.values(this.activity.pushed), ...Object.values(this.activity.pulled)].some((n) => (n ?? 0) > 0);
      const now = Date.now();
      const latest = moved ? { at: now, ...this.activity } : lastActivity;
      const skipped = this.images.countSkipped(snapshot.profiles);
      if (this.undecryptable > 0) {
        this.setStatus({
          state: 'error',
          lastSyncedAt: now,
          lastActivity: latest,
          skippedImages: skipped,
          pendingShares: this.pendingShares,
          message: `${this.undecryptable} elemento(s) cifrado(s) no se pueden descifrar con la clave de este dispositivo`,
        });
      } else {
        this.setStatus({ state: 'idle', lastSyncedAt: now, lastActivity: latest, skippedImages: skipped, pendingShares: this.pendingShares });
      }
    } catch (error) {
      this.persist();
      const message = error instanceof Error ? error.message : String(error);
      const offline = !navigator.onLine || /failed to fetch|network|load failed/i.test(message);
      this.setStatus(
        offline
          ? { state: 'offline', lastSyncedAt, lastActivity, skippedImages, pendingShares }
          : { state: 'error', lastSyncedAt, lastActivity, skippedImages, pendingShares, message }
      );
    }
  }

  private async ensurePrivateKey(): Promise<Uint8Array | null> {
    if (this.privateKey) return this.privateKey;
    if (!this.dek) return null;
    const row = await fetchUserKeys(this.options.userId);
    if (!row) return null;
    try {
      this.privateKey = unwrapPrivateKey(this.options.userId, this.dek, row);
    } catch {
      return null;
    }
    return this.privateKey;
  }

  private static placementKey(folderId: string | undefined, orderIndex: number | undefined, label: string | undefined): string {
    return `${folderId ?? ''}|${orderIndex ?? ''}|${label ?? 'active'}`;
  }

  /** ¿Ha movido el usuario algún perfil compartido (de carpeta o de orden) desde la última vez que se sincronizó? */
  private placementChanged(snapshot: SyncSnapshot): boolean {
    const folderIds = new Set(snapshot.folders.map((f) => f.id));
    return snapshot.sharedPlacements.some((l) => {
      const known = this.placementKnown.get(l.id);
      return known !== undefined && known !== SyncEngine.placementKey(l.folderId && folderIds.has(l.folderId) ? l.folderId : undefined, l.orderIndex, l.label);
    });
  }

  /**
   * Carpeta y orden de los perfiles compartidos: si el usuario los ha movido aquí, se suben; si no, manda lo que haya en la nube.
   * Deja en `set` el valor que debe quedar en este dispositivo.
   */
  private async reconcilePlacements(set: SharedSet, snapshot: SyncSnapshot): Promise<void> {
    const folderIds = new Set(snapshot.folders.map((f) => f.id));
    const valid = (id: string | undefined) => (id && folderIds.has(id) ? id : undefined);
    const present = new Set(set.profiles.map((p) => p.id));
    for (const id of [...this.placementKnown.keys()]) if (!present.has(id)) this.placementKnown.delete(id);

    for (const profile of set.profiles) {
      const local = snapshot.sharedPlacements.find((l) => l.id === profile.id);
      const known = this.placementKnown.get(profile.id);
      const localKey = local ? SyncEngine.placementKey(valid(local.folderId), local.orderIndex, local.label) : undefined;
      const remoteEmpty = profile.folderId === undefined && profile.orderIndex === undefined && (profile.label ?? 'active') === 'active';

      if (local && localKey !== undefined && ((known !== undefined && localKey !== known) || (known === undefined && remoteEmpty))) {
        const folderId = valid(local.folderId);
        const { error } = await this.sb.rpc('set_share_placement', {
          p_share_id: profile.sharedFrom.shareId,
          p_folder_id: folderId ?? null,
          p_sort_order: local.orderIndex ?? null,
          p_label: local.label ?? 'active',
        });
        if (!error) {
          profile.folderId = folderId;
          profile.orderIndex = local.orderIndex;
          profile.label = local.label ?? 'active';
          this.placementKnown.set(profile.id, localKey);
          this.count('pushed', 'shared', 1);
          continue;
        }
      }
      profile.folderId = valid(profile.folderId);
      this.placementKnown.set(profile.id, SyncEngine.placementKey(profile.folderId, profile.orderIndex, profile.label));
    }
  }

  /** Pone al día en este dispositivo los perfiles que otras personas han compartido con este usuario. */
  private async refreshShared(snapshot: SyncSnapshot): Promise<void> {
    const dek = this.dek;
    if (!dek) return;
    const privateKey = await this.ensurePrivateKey();
    if (!privateKey) return;

    const result = await fetchSharedSet(this.sb, this.options.userId, privateKey, this.images);
    const sharesChanged = result.pending !== this.pendingShares;
    this.pendingShares = result.pending;
    this.nextShareExpiry = result.nextExpiry;
    this.undecryptable += result.undecryptable;

    const { set } = result;
    await this.reconcilePlacements(set, snapshot);
    this.receivingShares = set.profiles.length > 0;
    const keyOf = (localIds: string[]) => keyedHash(dek, stableStringify({ set, local: [...localIds].sort() }));
    if (keyOf(snapshot.sharedProfileIds) === this.lastSharedKey) {
      if (sharesChanged) this.options.onSharesChanged?.();
      return;
    }

    // Cuántos perfiles compartidos han cambiado (nuevos, modificados o retirados), para el resumen
    const next = new Map<string, string>();
    for (const profile of set.profiles) {
      const linked = (ids: string[]) => ids.includes(profile.id);
      next.set(
        profile.id,
        keyedHash(dek, stableStringify([profile, set.passwords.filter((p) => linked(p.profileIds) || p.id === profile.pinPasswordId), set.mails.filter((m) => linked(m.profileIds))]))
      );
    }
    const gone = snapshot.sharedProfileIds.filter((id) => !next.has(id));
    const changed = [...next].filter(([id, hash]) => this.sharedHashes.get(id) !== hash || !snapshot.sharedProfileIds.includes(id)).length;
    this.sharedHashes = next;

    await this.options.local.applyShared(set);
    this.lastSharedKey = keyOf(set.profiles.map((p) => p.id));
    this.count('pulled', 'shared', changed + gone.length);
    this.options.onLocalDataChanged?.();
    this.options.onSharesChanged?.();
  }

  private persist(): void {
    saveState(this.options.userId, this.state);
    this.images.save();
  }

  private count(kind: 'pushed' | 'pulled', key: KindKey | 'images' | 'shared', amount: number): void {
    // Las notificaciones cambian a menudo y no son algo que el usuario deba ver como actividad de sincronización
    if (key === 'notifications') return;
    if (amount > 0) this.activity[kind][key] = (this.activity[kind][key] ?? 0) + amount;
  }

  // ───────────────────────── Detección de cambios locales ─────────────────────────

  /** Compara los datos locales con lo último sincronizado y apunta lo pendiente. Devuelve si hay pendientes. */
  private detect(snapshot: SyncSnapshot, kinds: Kind[]): boolean {
    const now = Date.now();
    let anyPending = false;

    for (const kind of kinds) {
      const { base, pending } = this.state[kind.key];
      const items = new Map(kind.fromSnapshot(snapshot, this.ctx).map((i) => [i.id, i]));
      this.localItems.set(kind.key, items);

      for (const [id, it] of items) {
        const known = base[id];
        if (known && known.h === it.h && known.c === it.c) {
          delete pending[id];
          continue;
        }
        const current = pending[id];
        if (!current || current.deleted || current.h !== it.h || current.c !== it.c) {
          pending[id] = { h: it.h, c: it.c, ts: now, deleted: false };
        }
      }

      for (const id of Object.keys(base)) {
        if (items.has(id) || !kind.softDelete) continue;
        if (!pending[id]?.deleted) pending[id] = { h: '', c: '', ts: now, deleted: true };
      }

      for (const id of Object.keys(pending)) {
        // Algo que se creó y se borró antes de llegar a subirse no hay que subirlo
        if (!items.has(id) && !base[id]) delete pending[id];
      }

      if (Object.keys(pending).length > 0) anyPending = true;
    }
    return anyPending;
  }

  // ───────────────────────── Descarga ─────────────────────────

  private async pull(kind: Kind, st: KindState): Promise<Applied> {
    const applied: Applied = { upserts: [], removeIds: [] };
    const hadCursor = st.cursor !== null;

    for (;;) {
      let query = this.sb
        .from(kind.table)
        .select('*')
        .eq('user_id', this.ctx.userId)
        .order('updated_at', { ascending: true })
        .limit(PAGE_SIZE);
      const scope = kind.scope?.(this.ctx);
      if (scope) query = query.eq(scope.column, scope.value);
      if (st.cursor) query = query.gt('updated_at', st.cursor);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Row[];
      if (rows.length === 0) break;

      await this.resolveRows(kind, st, rows, applied);
      st.cursor = rows[rows.length - 1].updated_at;
      if (rows.length < PAGE_SIZE) break;
    }

    // Una copia antigua puede traer IDs que ya pasaron por el cursor (p. ej. borrados). Antes de
    // subirlos como nuevos, comprueba si existen en la nube, incluidas las marcas de borrado.
    if (hadCursor && !kind.singleton) {
      const unknownIds = Object.keys(st.pending).filter((id) => !st.base[id]);
      for (let i = 0; i < unknownIds.length; i += PUSH_CHUNK) {
        const { data, error } = await this.sb.from(kind.table).select('*').eq('user_id', this.ctx.userId).in(kind.pk, unknownIds.slice(i, i + PUSH_CHUNK));
        if (error) throw new Error(error.message);
        await this.resolveRows(kind, st, (data ?? []) as Row[], applied);
      }
    }
    return applied;
  }

  /** Decide, fila a fila, si gana lo de la nube (se aplica en local) o lo local (se queda pendiente de subir). */
  private async resolveRows(kind: Kind, st: KindState, rows: Row[], applied: Applied): Promise<void> {
    const items = this.localItems.get(kind.key) ?? new Map<string, Item>();

    const live = rows.filter((r) => !(kind.softDelete && r.deleted_at));
    const children = kind.fetchChildren
      ? await kind.fetchChildren(
          this.sb,
          this.ctx,
          live.map((r) => r[kind.pk])
        )
      : new Map<string, Row[]>();

    for (const row of rows) {
      const id = row[kind.pk] as string;
      const remoteTs = parseMs(row.client_updated_at);
      const known = st.base[id];

      // Una copia local no debe resucitar un elemento borrado en otro dispositivo.
      if (kind.softDelete && row.deleted_at) {
        if (items.has(id)) applied.removeIds.push(id);
        delete st.base[id];
        delete st.pending[id];
        continue;
      }

      let remote: Item;
      try {
        remote = await kind.fromRemote(row, children.get(id) ?? []);
      } catch (error) {
        if (error instanceof DecryptionError) {
          this.undecryptable++;
          continue;
        }
        throw error;
      }
      const remoteVersion = { h: remote.h, c: remote.c, ts: remoteTs };
      const isNewDefault = kind.singleton && row.updated_at === row.created_at;
      if (canPushOverRemote(known, st.pending[id], remoteVersion, isNewDefault)) continue;
      delete st.pending[id];
      st.base[id] = remoteVersion;
      if (kind.key === 'profiles') this.images.index.byProfile[id] = remote.row.image_path ?? null;
      const local = items.get(id);
      if (!local || local.h !== remote.h || local.c !== remote.c) applied.upserts.push(remote);
    }
  }

  private async applyLocally(applied: Map<KindKey, Applied>, kinds: Kind[]): Promise<void> {
    const changes: SyncRemoteChanges = {
      folders: { upsert: [], removeIds: [] },
      profiles: { upsert: [], removeIds: [] },
    };
    const touched = kinds.filter((kind) => {
      const a = applied.get(kind.key);
      return a && (a.upserts.length > 0 || a.removeIds.length > 0);
    });
    if (touched.length === 0) return;

    // Las imágenes de los perfiles que llegan se descargan antes de aplicarlos (y de construir los cambios)
    const profileUpserts = applied.get('profiles')?.upserts;
    if (profileUpserts?.length) this.count('pulled', 'images', await this.images.materialize(profileUpserts));

    for (const kind of touched) {
      const a = applied.get(kind.key)!;
      kind.addToChanges(changes, a.upserts, a.removeIds);
      this.count('pulled', kind.key, a.upserts.length + a.removeIds.length);
    }
    await this.options.local.applyRemote(changes);
    this.options.onLocalDataChanged?.();
  }

  // ───────────────────────── Subida ─────────────────────────

  /** Sube lo pendiente. Devuelve lo que la nube ha rechazado por tener algo más reciente, ya descargado. */
  private async push(kind: Kind, childJobs: ChildJob[]): Promise<Applied> {
    const st = this.state[kind.key];
    const items = this.localItems.get(kind.key) ?? new Map<string, Item>();
    const entries = Object.entries(st.pending);
    const rejectedIds: string[] = [];

    const upserts = entries.filter(([id, p]) => !p.deleted && items.has(id));
    for (let i = 0; i < upserts.length; i += PUSH_CHUNK) {
      const chunk = upserts.slice(i, i + PUSH_CHUNK);
      const rows: Row[] = [];
      for (const [id, p] of chunk) {
        const it = items.get(id)!;
        rows.push({
          ...(kind.toDbRow ? await kind.toDbRow(it) : { ...it.row, ...it.extra }),
          user_id: this.ctx.userId,
          client_updated_at: isoOf(p.ts),
          ...(kind.softDelete ? { deleted_at: null } : {}),
        });
      }
      const { data, error } = await this.sb.from(kind.table).upsert(rows, { onConflict: kind.onConflict ?? kind.pk }).select(kind.pk);
      if (error) throw new Error(error.message);
      const accepted = new Set((data ?? []).map((r) => (r as unknown as Row)[kind.pk] as string));

      for (const [id, p] of chunk) {
        if (!accepted.has(id)) {
          rejectedIds.push(id);
          continue;
        }
        const it = items.get(id)!;
        const known = st.base[id];
        const childrenChanged = !!kind.replaceChildren && (!known || known.c !== it.c);
        // Si las hijas no llegan a subirse, `c` queda desfasado y el siguiente ciclo lo reintenta
        st.base[id] = { h: it.h, c: childrenChanged ? (known?.c ?? '') : it.c, ts: p.ts };
        delete st.pending[id];
        this.rememberPushed(kind.table, id, p.ts);
        this.count('pushed', kind.key, 1);
        if (kind.key === 'profiles') this.images.recordPushed(id, it.row.image_path ?? null);
        if (childrenChanged) childJobs.push({ kind, item: it, ts: p.ts });
      }
    }

    for (const [id, p] of entries.filter(([, p]) => p.deleted)) {
      const { data, error } = await this.sb
        .from(kind.table)
        .update({ deleted_at: isoOf(p.ts), client_updated_at: isoOf(p.ts) })
        .eq('user_id', this.ctx.userId)
        .eq(kind.pk, id)
        .select(kind.pk);
      if (error) throw new Error(error.message);
      if ((data ?? []).length === 0) rejectedIds.push(id);
      else {
        delete st.base[id];
        delete st.pending[id];
        this.rememberPushed(kind.table, id, p.ts);
        this.count('pushed', kind.key, 1);
      }
    }

    const applied: Applied = { upserts: [], removeIds: [] };
    if (rejectedIds.length > 0) {
      const { data, error } = await this.sb.from(kind.table).select('*').eq('user_id', this.ctx.userId).in(kind.pk, rejectedIds);
      if (error) throw new Error(error.message);
      // Lo rechazado es porque la nube tiene algo más reciente: se aplica esa versión
      for (const id of rejectedIds) delete st.pending[id];
      await this.resolveRows(kind, st, (data ?? []) as Row[], applied);
    }
    return applied;
  }

  /** Sustituye las hijas de lo subido y toca la fila padre para que otros dispositivos relean las hijas. */
  private async pushChildren(jobs: ChildJob[]): Promise<void> {
    for (const { kind, item, ts } of jobs) {
      await kind.replaceChildren!(this.sb, this.ctx, item);
      const touched = await this.sb.from(kind.table).update({ client_updated_at: isoOf(ts) }).eq('user_id', this.ctx.userId).eq(kind.pk, item.id);
      if (touched.error) throw new Error(touched.error.message);
      const known = this.state[kind.key].base[item.id];
      if (known) known.c = item.c;
      this.rememberPushed(kind.table, item.id, ts);
    }
  }
}
