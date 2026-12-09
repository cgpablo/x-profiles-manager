/**
 * Motor de sincronización con Supabase. "El último cambio gana", entidad a entidad.
 *
 * Cada ciclo: detecta lo que ha cambiado en local, descarga lo nuevo de la nube (la nube gana si su
 * cambio es más reciente), lo aplica en local y sube los cambios locales que ganan.
 */

import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { SyncRemoteChanges, SyncSnapshot } from '@xpm/core';
import { getSupabase } from '../client';
import { registerDevice } from '../device';
import type { DevicePlatform } from '../device';
import { KINDS } from './kinds';
import type { Item, Kind, KindContext, KindKey, Row } from './kinds';
import { loadState, saveState } from './state';
import type { PendingChange, SyncState } from './state';

export interface LocalApi {
  getSnapshot(): Promise<SyncSnapshot>;
  applyRemote(changes: SyncRemoteChanges): Promise<void>;
}

export interface SyncEngineOptions {
  userId: string;
  device: { name: string; platform: DevicePlatform };
  local: LocalApi;
  /** Se llama tras aplicar en local cambios que vienen de la nube, para que la UI se recargue */
  onLocalDataChanged?: () => void;
}

export type SyncStatus =
  | { state: 'idle'; lastSyncedAt: number | null }
  | { state: 'syncing'; lastSyncedAt: number | null }
  | { state: 'offline'; lastSyncedAt: number | null }
  | { state: 'error'; lastSyncedAt: number | null; message: string };

const PAGE_SIZE = 1000;
const PUSH_CHUNK = 100;
/** Cada cuánto se miran los datos locales para ver si hay algo que subir (no usa red) */
const LOCAL_CHECK_MS = 2_000;
/** Cada cuánto se pregunta a la nube por cambios de otros dispositivos si no hay conexión en vivo */
const REMOTE_CHECK_MS = 60_000;
/** Con la conexión en vivo activa, el sondeo es solo una red de seguridad */
const REMOTE_CHECK_LIVE_MS = 5 * 60_000;
/** Los avisos en vivo que llegan juntos (p. ej. un perfil y sus enlaces) provocan un único ciclo */
const REALTIME_DEBOUNCE_MS = 800;
/** Los avisos de hijas que llegan justo tras nuestra propia subida son nuestros */
const OWN_ECHO_MS = 3_000;
const REALTIME_TABLES = ['folders', 'profiles', 'profile_fc_links', 'user_settings', 'user_sidebar_items', 'device_settings'];
const CHILD_TABLES = new Set(['profile_fc_links', 'user_sidebar_items']);

const isoOf = (ms: number): string => new Date(ms).toISOString();
const parseMs = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
};

interface Applied {
  upserts: Item[];
  removeIds: string[];
}

export class SyncEngine {
  private readonly sb: SupabaseClient = getSupabase();
  private readonly ctx: KindContext;
  private state: SyncState;
  private status: SyncStatus = { state: 'idle', lastSyncedAt: null };
  private listeners = new Set<(status: SyncStatus) => void>();
  private running: Promise<void> | null = null;
  private rerun = false;
  private timers: Array<ReturnType<typeof setInterval>> = [];
  private stopped = true;
  private deviceRegistered = false;
  private channel: RealtimeChannel | null = null;
  private realtimeOk = false;
  private realtimeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Lo que acabamos de subir: sus avisos en vivo son eco nuestro y no hace falta reaccionar */
  private pushed = new Map<string, { ts: number; at: number }>();
  private lastPushAt = 0;
  /** Elementos locales de la última detección, por tipo */
  private localItems = new Map<KindKey, Map<string, Item>>();

  constructor(private readonly options: SyncEngineOptions) {
    this.state = loadState(options.userId);
    this.ctx = { userId: options.userId, deviceId: '' };
  }

  // ───────────────────────── Ciclo de vida ─────────────────────────

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.timers.push(setInterval(() => void this.checkLocal(), LOCAL_CHECK_MS));
    this.timers.push(setInterval(() => this.pollRemote(), REMOTE_CHECK_MS));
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
    const last = this.status.lastSyncedAt ?? 0;
    const every = this.realtimeOk ? REMOTE_CHECK_LIVE_MS : REMOTE_CHECK_MS;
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
    channel.subscribe((status) => {
      this.realtimeOk = status === 'SUBSCRIBED';
      // Al (re)conectar se pueden haber perdido avisos: se pone al día
      if (this.realtimeOk && !this.stopped) void this.syncNow();
    });
    this.channel = channel;
  }

  private onRealtime(table: string, row: Row): void {
    if (this.stopped) return;
    if (CHILD_TABLES.has(table)) {
      if (this.running || Date.now() - this.lastPushAt < OWN_ECHO_MS) return;
    } else {
      const kind = KINDS.find((k) => k.table === table);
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
      const snapshot = await this.options.local.getSnapshot();
      const hasChanges = this.detect(snapshot);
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
    const lastSyncedAt = this.status.lastSyncedAt;
    this.setStatus({ state: 'syncing', lastSyncedAt });
    try {
      if (!this.deviceRegistered) {
        this.ctx.deviceId = await registerDevice(this.options.userId, this.options.device);
        this.deviceRegistered = true;
      }

      let snapshot = await this.options.local.getSnapshot();
      this.detect(snapshot);

      const applied = new Map<KindKey, Applied>();
      for (const kind of KINDS) applied.set(kind.key, await this.pull(kind));
      await this.applyLocally(applied);

      snapshot = await this.options.local.getSnapshot();
      this.detect(snapshot);

      const rejected = new Map<KindKey, Applied>();
      for (const kind of KINDS) rejected.set(kind.key, await this.push(kind));
      await this.applyLocally(rejected);

      saveState(this.options.userId, this.state);
      this.setStatus({ state: 'idle', lastSyncedAt: Date.now() });
    } catch (error) {
      saveState(this.options.userId, this.state);
      const message = error instanceof Error ? error.message : String(error);
      const offline = !navigator.onLine || /failed to fetch|network|load failed/i.test(message);
      this.setStatus(offline ? { state: 'offline', lastSyncedAt } : { state: 'error', lastSyncedAt, message });
    }
  }

  // ───────────────────────── Detección de cambios locales ─────────────────────────

  /** Compara los datos locales con lo último sincronizado y apunta lo pendiente. Devuelve si hay pendientes. */
  private detect(snapshot: SyncSnapshot): boolean {
    const now = Date.now();
    let anyPending = false;

    for (const kind of KINDS) {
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

  private async pull(kind: Kind): Promise<Applied> {
    const applied: Applied = { upserts: [], removeIds: [] };
    const st = this.state[kind.key];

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

      await this.resolveRows(kind, rows, applied);
      st.cursor = rows[rows.length - 1].updated_at;
      if (rows.length < PAGE_SIZE) break;
    }
    return applied;
  }

  /** Decide, fila a fila, si gana lo de la nube (se aplica en local) o lo local (se queda pendiente de subir). */
  private async resolveRows(kind: Kind, rows: Row[], applied: Applied): Promise<void> {
    const st = this.state[kind.key];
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
      let pending: PendingChange | undefined = st.pending[id];

      // Un ajuste único que nunca se ha sincronizado desde aquí: si la nube ya tiene valores propios
      // (la fila se ha modificado desde que se creó), esos mandan. Si es la fila por defecto, manda lo local.
      if (kind.singleton && !known && pending && row.updated_at !== row.created_at) pending = undefined;

      if (pending && pending.ts >= remoteTs) continue;
      delete st.pending[id];

      if (kind.softDelete && row.deleted_at) {
        if (items.has(id)) applied.removeIds.push(id);
        delete st.base[id];
        continue;
      }

      const remote = kind.fromRemote(row, children.get(id) ?? []);
      st.base[id] = { h: remote.h, c: remote.c, ts: remoteTs };
      const local = items.get(id);
      if (!local || local.h !== remote.h || local.c !== remote.c) applied.upserts.push(remote);
    }
  }

  private async applyLocally(applied: Map<KindKey, Applied>): Promise<void> {
    const changes: SyncRemoteChanges = {
      folders: { upsert: [], removeIds: [] },
      profiles: { upsert: [], removeIds: [] },
    };
    let any = false;
    for (const kind of KINDS) {
      const a = applied.get(kind.key);
      if (!a || (a.upserts.length === 0 && a.removeIds.length === 0)) continue;
      kind.addToChanges(changes, a.upserts, a.removeIds);
      any = true;
    }
    if (!any) return;
    await this.options.local.applyRemote(changes);
    this.options.onLocalDataChanged?.();
  }

  // ───────────────────────── Subida ─────────────────────────

  /** Sube lo pendiente. Devuelve lo que la nube ha rechazado por tener algo más reciente, ya descargado. */
  private async push(kind: Kind): Promise<Applied> {
    const st = this.state[kind.key];
    const items = this.localItems.get(kind.key) ?? new Map<string, Item>();
    const entries = Object.entries(st.pending);
    const rejectedIds: string[] = [];

    const upserts = entries.filter(([id, p]) => !p.deleted && items.has(id));
    for (let i = 0; i < upserts.length; i += PUSH_CHUNK) {
      const chunk = upserts.slice(i, i + PUSH_CHUNK);
      const rows = chunk.map(([id, p]) => ({
        ...items.get(id)!.row,
        ...items.get(id)!.extra,
        user_id: this.ctx.userId,
        client_updated_at: isoOf(p.ts),
        ...(kind.softDelete ? { deleted_at: null } : {}),
      }));
      const { data, error } = await this.sb.from(kind.table).upsert(rows, { onConflict: kind.pk }).select(kind.pk);
      if (error) throw new Error(error.message);
      const accepted = new Set((data ?? []).map((r) => (r as unknown as Row)[kind.pk] as string));

      for (const [id, p] of chunk) {
        if (!accepted.has(id)) {
          rejectedIds.push(id);
          continue;
        }
        const it = items.get(id)!;
        const known = st.base[id];
        if (kind.replaceChildren && (!known || known.c !== it.c)) {
          await kind.replaceChildren(this.sb, this.ctx, it);
          // Vuelve a tocar la fila para que otros dispositivos relean las hijas ya actualizadas
          const touched = await this.sb.from(kind.table).update({ client_updated_at: isoOf(p.ts) }).eq(kind.pk, id);
          if (touched.error) throw new Error(touched.error.message);
        }
        st.base[id] = { h: it.h, c: it.c, ts: p.ts };
        delete st.pending[id];
        this.rememberPushed(kind.table, id, p.ts);
      }
    }

    for (const [id, p] of entries.filter(([, p]) => p.deleted)) {
      const { data, error } = await this.sb
        .from(kind.table)
        .update({ deleted_at: isoOf(p.ts), client_updated_at: isoOf(p.ts) })
        .eq(kind.pk, id)
        .select(kind.pk);
      if (error) throw new Error(error.message);
      if ((data ?? []).length === 0) rejectedIds.push(id);
      else {
        delete st.base[id];
        delete st.pending[id];
        this.rememberPushed(kind.table, id, p.ts);
      }
    }

    const applied: Applied = { upserts: [], removeIds: [] };
    if (rejectedIds.length > 0) {
      const { data, error } = await this.sb.from(kind.table).select('*').eq('user_id', this.ctx.userId).in(kind.pk, rejectedIds);
      if (error) throw new Error(error.message);
      // Lo rechazado es porque la nube tiene algo más reciente: se aplica esa versión
      for (const id of rejectedIds) delete st.pending[id];
      await this.resolveRows(kind, (data ?? []) as Row[], applied);
    }
    return applied;
  }
}
