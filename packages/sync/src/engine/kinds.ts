/**
 * Entidades que se sincronizan y cómo se traducen entre los datos locales y las tablas de Supabase.
 *
 * Cada entidad se reduce a un `Item`: `row` (columnas que cuentan para detectar cambios), `extra` (columnas
 * que se suben pero no cuentan, como `created_at`) y `children` (filas hijas que se reemplazan en bloque).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { getSidebarLinks } from '@xpm/core';
import type {
  AppSettings,
  BrowserProfile,
  FCCharacterInfo,
  PostDraft,
  ProfileFolder,
  SidebarLink,
  SyncedNotification,
  SyncRemoteChanges,
  SyncSnapshot,
  SyncedProfile,
} from '@xpm/core';
import { hash, stableStringify } from './hash';
import { keyedHash, openSecret, sealSecret } from '../crypto';

export type KindKey = 'folders' | 'passwords' | 'mails' | 'profiles' | 'notifications' | 'drafts' | 'sidebarLinks' | 'userSettings' | 'deviceSettings';
export type Row = Record<string, any>;

export interface Item {
  id: string;
  row: Row;
  extra: Row;
  children: Row[];
  /** Datos que acompañan al elemento pero no se suben ni cuentan para detectar cambios */
  meta?: Row;
  h: string;
  c: string;
}

export interface KindContext {
  userId: string;
  deviceId: string;
  /** `image_path` que corresponde a un perfil (la imagen local ya subida, o lo último que hay en la nube) */
  imagePathFor?: (profile: BrowserProfile) => string | null;
}

export interface Kind {
  key: KindKey;
  table: string;
  /** Columna que identifica la fila en la tabla */
  pk: string;
  /** Si se borra con `deleted_at`. Los ajustes no se borran nunca */
  softDelete: boolean;
  /** Columnas de la clave primaria cuando no basta `pk` (p. ej. el id solo es único por usuario) */
  onConflict?: string;
  /** Entidad única por cuenta o dispositivo: la primera vez gana lo que ya haya en la nube */
  singleton: boolean;
  /** Restringe las filas que se descargan (los ajustes de dispositivo solo traen los de este dispositivo) */
  scope?(ctx: KindContext): { column: string; value: string };
  fromSnapshot(snapshot: SyncSnapshot, ctx: KindContext): Item[];
  /** Fila de la nube (y sus hijas) a `Item`. Puede lanzar si no se puede descifrar */
  fromRemote(row: Row, children: Row[]): Item | Promise<Item>;
  /** Fila tal como se sube. Por defecto `row` + `extra`; lo cifrado se cifra aquí */
  toDbRow?(item: Item): Row | Promise<Row>;
  /** Vuelca los elementos que vienen de la nube en el paquete de cambios locales */
  addToChanges(changes: SyncRemoteChanges, upserts: Item[], removeIds: string[]): void;
  /** Hijas de las filas descargadas, por id del padre */
  fetchChildren?(sb: SupabaseClient, ctx: KindContext, ids: string[]): Promise<Map<string, Row[]>>;
  /** Sustituye las hijas de un elemento ya subido */
  replaceChildren?(sb: SupabaseClient, ctx: KindContext, item: Item): Promise<void>;
}

type HashFn = (value: unknown) => string;

const makeItem =
  (hashRow: HashFn) =>
  (id: string, row: Row, extra: Row = {}, children: Row[] = []): Item => ({
    id,
    row,
    extra,
    children,
    h: hashRow(row),
    c: hash(children),
  });

const item = makeItem(hash);

const iso = (value: number): string => new Date(Number.isFinite(value) ? value : Date.now()).toISOString();
const ms = (value: unknown, fallback = Date.now()): number => {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? fallback : parsed;
};

const throwIfError = (error: { message: string } | null): void => {
  if (error) throw new Error(error.message);
};

// ───────────────────────── Carpetas ─────────────────────────

const folders: Kind = {
  key: 'folders',
  table: 'folders',
  pk: 'id',
  softDelete: true,
  singleton: false,
  fromSnapshot: (snapshot) =>
    snapshot.folders.map((f) =>
      item(
        f.id,
        { id: f.id, name: f.name, color: f.color, icon: f.icon, sort_order: f.order ?? 0, label: f.label ?? 'active' },
        { created_at: iso(f.createdAt) }
      )
    ),
  fromRemote: (r) =>
    item(
      r.id,
      { id: r.id, name: r.name, color: r.color, icon: r.icon, sort_order: r.sort_order ?? 0, label: r.label ?? 'active' },
      { created_at: r.created_at }
    ),
  addToChanges(changes, upserts, removeIds) {
    changes.folders.upsert.push(
      ...upserts.map(
        (i): ProfileFolder => ({
          id: i.id,
          name: i.row.name,
          color: i.row.color,
          icon: i.row.icon,
          order: i.row.sort_order,
          label: i.row.label,
          createdAt: ms(i.extra.created_at),
        })
      )
    );
    changes.folders.removeIds.push(...removeIds);
  },
};

// ───────────────────────── Perfiles ─────────────────────────

const FC_ORDER: Record<string, number> = { ig: 0, x: 1, tiktok: 2, sc: 3 };

function fcToChildren(fc: FCCharacterInfo | undefined): Row[] {
  if (!fc) return [];
  const links: Row[] = [];
  (fc.ig ?? []).forEach((value, position) => links.push({ kind: 'ig', value, url: null, position }));
  (fc.x ?? []).forEach((value, position) => links.push({ kind: 'x', value, url: null, position }));
  (fc.tiktok ?? []).forEach((value, position) => links.push({ kind: 'tiktok', value, url: null, position }));
  (fc.sc ?? []).forEach((link, position) => links.push({ kind: 'sc', value: link.text, url: link.url, position }));
  return links;
}

function childrenToFc(children: Row[]): FCCharacterInfo | undefined {
  if (children.length === 0) return undefined;
  const sorted = [...children].sort((a, b) => FC_ORDER[a.kind] - FC_ORDER[b.kind] || a.position - b.position);
  const fc: FCCharacterInfo = {};
  for (const link of sorted) {
    if (link.kind === 'ig') (fc.ig ??= []).push(link.value);
    else if (link.kind === 'x') (fc.x ??= []).push(link.value);
    else if (link.kind === 'tiktok') (fc.tiktok ??= []).push(link.value);
    else (fc.sc ??= []).push({ text: link.value, url: link.url });
  }
  return fc;
}

const canonicalFc = (children: Row[]): Row[] =>
  [...children]
    .sort((a, b) => FC_ORDER[a.kind] - FC_ORDER[b.kind] || a.position - b.position)
    .map((l) => ({ kind: l.kind, value: l.value, url: l.url ?? null, position: l.position }));

/** El PIN solo se sube si apunta a una contraseña que existe: una referencia rota rompería la clave foránea. */
const pinFor = (p: BrowserProfile, snapshot: SyncSnapshot): string | null => {
  if (!p.pinPasswordId) return null;
  const known = snapshot.secrets?.passwords.some((pw) => pw.id === p.pinPasswordId);
  return known ? p.pinPasswordId : null;
};

const profilesKind = (withPin: boolean): Kind => ({
  key: 'profiles',
  table: 'profiles',
  pk: 'id',
  softDelete: true,
  singleton: false,
  fromSnapshot: (snapshot, ctx) =>
    snapshot.profiles.map((p: BrowserProfile) => {
      const folderIds = new Set(snapshot.folders.map((f) => f.id));
      return item(
        p.id,
        {
          id: p.id,
          name: p.name,
          color: p.color,
          icon: p.icon,
          x_account: p.xAccount || null,
          image_path: ctx.imagePathFor?.(p) ?? null,
          // Una carpeta que ya no existe no se puede referenciar en la nube
          folder_id: p.folderId && folderIds.has(p.folderId) ? p.folderId : null,
          sort_order: p.orderIndex ?? null,
          starred: !!p.starred,
          label: p.label ?? 'active',
          // `undefined` significa bloqueado: es el valor por defecto
          locked: p.locked ?? true,
          ...(withPin ? { pin_password_id: pinFor(p, snapshot) } : {}),
        },
        { created_at: iso(p.createdAt) },
        canonicalFc(fcToChildren(p.fcInfo))
      );
    }),
  fromRemote: (r, children) =>
    item(
      r.id,
      {
        id: r.id,
        name: r.name,
        color: r.color,
        icon: r.icon,
        x_account: r.x_account ?? null,
        image_path: r.image_path ?? null,
        folder_id: r.folder_id ?? null,
        sort_order: r.sort_order ?? null,
        starred: !!r.starred,
        label: r.label ?? 'active',
        locked: r.locked ?? true,
        ...(withPin ? { pin_password_id: r.pin_password_id ?? null } : {}),
      },
      { created_at: r.created_at },
      canonicalFc(children)
    ),
  addToChanges(changes, upserts, removeIds) {
    changes.profiles.upsert.push(
      ...upserts.map(
        (i): SyncedProfile => ({
          id: i.id,
          name: i.row.name,
          color: i.row.color,
          icon: i.row.icon,
          createdAt: ms(i.extra.created_at),
          xAccount: i.row.x_account ?? undefined,
          folderId: i.row.folder_id ?? undefined,
          orderIndex: i.row.sort_order ?? undefined,
          starred: i.row.starred,
          label: i.row.label,
          locked: i.row.locked,
          fcInfo: childrenToFc(i.children),
          // Sin la clave de cifrado en este dispositivo no se toca el PIN que haya en local
          ...('pin_password_id' in i.row ? { pinPasswordId: i.row.pin_password_id ?? undefined } : {}),
          // La imagen ya está descargada en este dispositivo; si no se pudo descargar, se deja la que hubiera
          ...('localImagePath' in i.extra ? { imagePath: i.extra.localImagePath ?? undefined } : {}),
        })
      )
    );
    changes.profiles.removeIds.push(...removeIds);
  },
  async fetchChildren(sb, ctx, ids) {
    const out = new Map<string, Row[]>();
    if (ids.length === 0) return out;
    const { data, error } = await sb
      .from('profile_fc_links')
      .select('profile_id, kind, value, url, position')
      .eq('user_id', ctx.userId)
      .is('deleted_at', null)
      .in('profile_id', ids);
    throwIfError(error);
    for (const row of data ?? []) {
      const list = out.get(row.profile_id) ?? [];
      list.push(row);
      out.set(row.profile_id, list);
    }
    return out;
  },
  async replaceChildren(sb, ctx, it) {
    const removed = await sb.from('profile_fc_links').delete().eq('user_id', ctx.userId).eq('profile_id', it.id);
    throwIfError(removed.error);
    if (it.children.length === 0) return;
    const inserted = await sb
      .from('profile_fc_links')
      .insert(it.children.map((c) => ({ ...c, user_id: ctx.userId, profile_id: it.id })));
    throwIfError(inserted.error);
  },
});

// ───────────────────────── Notificaciones de los perfiles ─────────────────────────

/** La hora de lectura va por tramos de 30 min: así un número que no cambia no se sube a cada lectura. */
const OBSERVED_BUCKET_MS = 30 * 60 * 1000;
const bucketOf = (value: number): string => iso(Math.floor(value / OBSERVED_BUCKET_MS) * OBSERVED_BUCKET_MS);

const notificationRow = (profileId: string, count: number, observedAt: string): Row => ({
  profile_id: profileId,
  notif_count: count,
  observed_at: observedAt,
});

const notificationsKind: Kind = {
  key: 'notifications',
  table: 'profile_notifications',
  pk: 'profile_id',
  softDelete: true,
  singleton: false,
  fromSnapshot: (snapshot) =>
    // Los perfiles compartidos contigo no son tuyos en la nube: sus notificaciones no se suben
    snapshot.profiles
      .filter((p: BrowserProfile) => p.notificationsAt !== undefined && !p.sharedFrom)
      .map((p) => item(p.id, notificationRow(p.id, p.notificationCount ?? 0, bucketOf(p.notificationsAt!)))),
  // La nube devuelve la fecha con otro formato: se normaliza para que el hash coincida con el local
  fromRemote: (r) => item(r.profile_id, notificationRow(r.profile_id, r.notif_count ?? 0, iso(ms(r.observed_at)))),
  addToChanges(changes, upserts, removeIds) {
    const target = (changes.notifications ??= { upsert: [], removeIds: [] });
    target.upsert.push(
      ...upserts.map(
        (i): SyncedNotification => ({ profileId: i.id, count: i.row.notif_count, observedAt: ms(i.row.observed_at) })
      )
    );
    target.removeIds.push(...removeIds);
  },
};

// ───────────────────────── Enlaces de la barra lateral ─────────────────────────

const sidebarLinksKind: Kind = {
  key: 'sidebarLinks',
  table: 'user_sidebar_links',
  pk: 'id',
  // El id de un enlace solo es único por usuario
  onConflict: 'user_id,id',
  softDelete: true,
  singleton: false,
  fromSnapshot: (snapshot) =>
    getSidebarLinks(snapshot.settings.platformPreferences).map((l) =>
      item(l.id, { id: l.id, label: l.label, url: l.url, visible: !!l.visible })
    ),
  fromRemote: (r) => item(r.id, { id: r.id, label: r.label, url: r.url, visible: !!r.visible }),
  addToChanges(changes, upserts, removeIds) {
    const target = (changes.sidebarLinks ??= { upsert: [], removeIds: [] });
    target.upsert.push(...upserts.map((i): SidebarLink => ({ id: i.id, label: i.row.label, url: i.row.url, visible: i.row.visible })));
    target.removeIds.push(...removeIds);
  },
};

// ───────────────────────── Ajustes de la cuenta ─────────────────────────

const userSettings: Kind = {
  key: 'userSettings',
  table: 'user_settings',
  pk: 'user_id',
  softDelete: false,
  singleton: true,
  fromSnapshot: ({ settings: s }, ctx) => {
    const pp = s.platformPreferences ?? {};
    const sidebar = (pp.sidebarOrder ?? []).map((item_key, position) => ({ item_key, position }));
    return [
      item(
        ctx.userId,
        {
          user_id: ctx.userId,
          theme: s.theme ?? 'dim',
          backup_icons: !!s.backupIcons,
          show_password_manager: !!pp.showPasswordManager,
          show_mail_manager: !!pp.showMailManager,
          show_character_hub: !!pp.showCharacterHub,
          show_dashboard: pp.showDashboard ?? true,
          show_post_helper: pp.showPostHelper ?? true,
          show_directory: !!pp.showDirectory,
          label_filters: pp.labelFilters ?? {},
          control_panel_config: pp.controlPanelConfig ?? null,
          youtube_config: pp.youtubeConfig ?? null,
          ext_ublock_origin_lite: !!pp.extensionsConfig?.ublockOriginLite,
          ext_twitter_control: !!pp.extensionsConfig?.twitterControl,
        },
        {},
        sidebar
      ),
    ];
  },
  fromRemote: (r, children) =>
    item(
      r.user_id,
      {
        user_id: r.user_id,
        theme: r.theme,
        backup_icons: !!r.backup_icons,
        show_password_manager: !!r.show_password_manager,
        show_mail_manager: !!r.show_mail_manager,
        show_character_hub: !!r.show_character_hub,
        show_dashboard: !!r.show_dashboard,
        show_post_helper: !!r.show_post_helper,
        show_directory: !!r.show_directory,
        label_filters: r.label_filters ?? {},
        control_panel_config: r.control_panel_config ?? null,
        youtube_config: r.youtube_config ?? null,
        ext_ublock_origin_lite: !!r.ext_ublock_origin_lite,
        ext_twitter_control: !!r.ext_twitter_control,
      },
      {},
      [...children].sort((a, b) => a.position - b.position).map((c) => ({ item_key: c.item_key, position: c.position }))
    ),
  addToChanges(changes, upserts) {
    const it = upserts[0];
    if (!it) return;
    const r = it.row;
    changes.settings = {
      ...changes.settings,
      theme: r.theme,
      backupIcons: r.backup_icons,
      platformPreferences: {
        ...changes.settings?.platformPreferences,
        showPasswordManager: r.show_password_manager,
        showMailManager: r.show_mail_manager,
        showCharacterHub: r.show_character_hub,
        showDashboard: r.show_dashboard,
        showPostHelper: r.show_post_helper,
        showDirectory: r.show_directory,
        labelFilters: r.label_filters ?? {},
        controlPanelConfig: r.control_panel_config ?? undefined,
        youtubeConfig: r.youtube_config ?? undefined,
        extensionsConfig: { ublockOriginLite: r.ext_ublock_origin_lite, twitterControl: r.ext_twitter_control },
        ...(it.children.length > 0 ? { sidebarOrder: it.children.map((c) => c.item_key) } : {}),
      },
    };
  },
  async fetchChildren(sb, ctx) {
    const { data, error } = await sb
      .from('user_sidebar_items')
      .select('item_key, position')
      .eq('user_id', ctx.userId)
      .is('deleted_at', null);
    throwIfError(error);
    return new Map([[ctx.userId, data ?? []]]);
  },
  async replaceChildren(sb, ctx, it) {
    const removed = await sb.from('user_sidebar_items').delete().eq('user_id', ctx.userId);
    throwIfError(removed.error);
    if (it.children.length === 0) return;
    const inserted = await sb.from('user_sidebar_items').insert(it.children.map((c) => ({ ...c, user_id: ctx.userId })));
    throwIfError(inserted.error);
  },
};

// ───────────────────────── Ajustes de este dispositivo ─────────────────────────

const deviceSettings: Kind = {
  key: 'deviceSettings',
  table: 'device_settings',
  pk: 'device_id',
  softDelete: false,
  singleton: true,
  scope: (ctx) => ({ column: 'device_id', value: ctx.deviceId }),
  fromSnapshot: ({ settings: s }, ctx) => {
    const pp = s.platformPreferences ?? {};
    return [
      item(ctx.deviceId, {
        device_id: ctx.deviceId,
        browser_engine: s.browserEngine ?? 'chromium',
        chrome_path: s.chromePath || null,
        edge_path: s.edgePath || null,
        gecko_path: s.geckoPath || null,
        profiles_dir: s.profilesDir || null,
        window_layout: s.windowLayout ?? null,
        auto_launch_on_startup: !!s.autoLaunchOnStartup,
        enable_focus_windows: pp.enableFocusWindows ?? null,
        developer_mode: !!pp.developerMode,
        focus_method_windows: pp.focusMethodWindows ?? null,
        debug_mode: !!pp.debugMode,
      }),
    ];
  },
  fromRemote: (r) =>
    item(r.device_id, {
      device_id: r.device_id,
      browser_engine: r.browser_engine,
      chrome_path: r.chrome_path ?? null,
      edge_path: r.edge_path ?? null,
      gecko_path: r.gecko_path ?? null,
      profiles_dir: r.profiles_dir ?? null,
      window_layout: r.window_layout ?? null,
      auto_launch_on_startup: !!r.auto_launch_on_startup,
      enable_focus_windows: r.enable_focus_windows ?? null,
      developer_mode: !!r.developer_mode,
      focus_method_windows: r.focus_method_windows ?? null,
      debug_mode: !!r.debug_mode,
    }),
  addToChanges(changes, upserts) {
    const r = upserts[0]?.row;
    if (!r) return;
    const settings: NonNullable<SyncRemoteChanges['settings']> = {
      browserEngine: r.browser_engine,
      autoLaunchOnStartup: r.auto_launch_on_startup,
    };
    // Una ruta vacía en la nube no debe borrar la que haya configurada aquí
    if (r.chrome_path) settings.chromePath = r.chrome_path;
    if (r.edge_path) settings.edgePath = r.edge_path;
    if (r.gecko_path) settings.geckoPath = r.gecko_path;
    if (r.profiles_dir) settings.profilesDir = r.profiles_dir;
    if (r.window_layout) settings.windowLayout = r.window_layout as AppSettings['windowLayout'];
    const pp: NonNullable<AppSettings['platformPreferences']> = {
      developerMode: r.developer_mode,
      debugMode: r.debug_mode,
    };
    if (r.enable_focus_windows !== null) pp.enableFocusWindows = r.enable_focus_windows;
    if (r.focus_method_windows) pp.focusMethodWindows = r.focus_method_windows;
    changes.settings = {
      ...changes.settings,
      ...settings,
      platformPreferences: { ...changes.settings?.platformPreferences, ...pp },
    };
  },
};

// ───────────────────────── Borradores del Post Helper ─────────────────────────

const draftsKind: Kind = {
  key: 'drafts',
  table: 'post_drafts',
  pk: 'id',
  softDelete: true,
  singleton: false,
  fromSnapshot: (snapshot) => {
    const profileIds = new Set(snapshot.profiles.map((p) => p.id));
    return snapshot.drafts.map((d) =>
      item(
        d.id,
        {
          id: d.id,
          title: d.title,
          body: d.body,
          separator: d.separator ?? null,
          marker: d.marker ?? null,
          post_limit: d.postLimit ?? null,
          // Un perfil que ya no existe no se puede referenciar en la nube
          profile_id: d.profileId && profileIds.has(d.profileId) ? d.profileId : null,
        },
        { created_at: iso(d.createdAt) }
      )
    );
  },
  fromRemote: (r) => ({
    ...item(
      r.id,
      {
        id: r.id,
        title: r.title ?? '',
        body: r.body ?? '',
        separator: r.separator ?? null,
        marker: r.marker ?? null,
        post_limit: r.post_limit ?? null,
        profile_id: r.profile_id ?? null,
      },
      { created_at: r.created_at }
    ),
    meta: { updated_at: r.client_updated_at },
  }),
  addToChanges(changes, upserts, removeIds) {
    const target = (changes.drafts ??= { upsert: [], removeIds: [] });
    target.upsert.push(
      ...upserts.map(
        (i): PostDraft => ({
          id: i.id,
          title: i.row.title,
          body: i.row.body,
          separator: i.row.separator ?? undefined,
          marker: i.row.marker ?? undefined,
          postLimit: i.row.post_limit ?? undefined,
          profileId: i.row.profile_id ?? undefined,
          createdAt: ms(i.extra.created_at),
          updatedAt: ms(i.meta?.updated_at),
        })
      )
    );
    target.removeIds.push(...removeIds);
  },
};

// ───────────────────────── Contraseñas y correos (cifrados) ─────────────────────────

interface LinkSpec {
  kind: 'pw' | 'mail';
  table: 'passwords' | 'mails';
  linkTable: 'profile_passwords' | 'profile_mails';
  idColumn: 'password_id' | 'mail_id';
}

const SPECS: Record<'pw' | 'mail', LinkSpec> = {
  pw: { kind: 'pw', table: 'passwords', linkTable: 'profile_passwords', idColumn: 'password_id' },
  mail: { kind: 'mail', table: 'mails', linkTable: 'profile_mails', idColumn: 'mail_id' },
};

const sortedLinks = (profileIds: string[]): Row[] =>
  [...new Set(profileIds)].sort().map((profile_id) => ({ profile_id }));

function secretKind(dek: Uint8Array, kind: 'pw' | 'mail'): Kind {
  const spec = SPECS[kind];
  const makeSecretItem = makeItem((row) => keyedHash(dek, stableStringify(row)));
  const isPw = kind === 'pw';

  const requireSecrets = (snapshot: SyncSnapshot) => {
    if (!snapshot.secrets) throw new Error('Faltan los datos secretos en la instantánea local');
    return snapshot.secrets;
  };
  const localProfileIds = (snapshot: SyncSnapshot) => new Set(snapshot.profiles.map((p) => p.id));

  return {
    key: isPw ? 'passwords' : 'mails',
    table: spec.table,
    pk: 'id',
    softDelete: true,
    singleton: false,

    fromSnapshot(snapshot) {
      const secrets = requireSecrets(snapshot);
      const profiles = localProfileIds(snapshot);
      // Un enlace a un perfil que ya no existe rompería la clave foránea de la nube
      const links = (ids: string[]) => sortedLinks(ids.filter((id) => profiles.has(id)));
      return isPw
        ? secrets.passwords.map((p) =>
            makeSecretItem(p.id, { id: p.id, name: p.name, value: p.value }, { created_at: iso(p.createdAt) }, links(p.profileIds))
          )
        : secrets.mails.map((m) =>
            makeSecretItem(m.id, { id: m.id, value: m.email }, { created_at: iso(m.createdAt) }, links(m.profileIds))
          );
    },

    fromRemote(r, children) {
      const value = openSecret(dek, kind, r.id, {
        ciphertext: isPw ? r.ciphertext : r.email_ciphertext,
        nonce: r.nonce,
        wrapped_item_key: r.wrapped_item_key,
        item_key_nonce: r.item_key_nonce,
      });
      return makeSecretItem(
        r.id,
        isPw ? { id: r.id, name: r.name, value } : { id: r.id, value },
        { created_at: r.created_at },
        sortedLinks(children.map((c) => c.profile_id))
      );
    },

    toDbRow(it) {
      const sealed = sealSecret(dek, kind, it.id, it.row.value);
      return {
        id: it.id,
        ...(isPw ? { name: it.row.name, ciphertext: sealed.ciphertext } : { email_ciphertext: sealed.ciphertext }),
        nonce: sealed.nonce,
        wrapped_item_key: sealed.wrapped_item_key,
        item_key_nonce: sealed.item_key_nonce,
        enc_version: 1,
        created_at: it.extra.created_at,
      };
    },

    addToChanges(changes, upserts, removeIds) {
      if (isPw) {
        const target = (changes.passwords ??= { upsert: [], removeIds: [] });
        target.upsert.push(
          ...upserts.map((i) => ({
            id: i.id,
            name: i.row.name,
            value: i.row.value,
            profileIds: i.children.map((c) => c.profile_id),
            createdAt: ms(i.extra.created_at),
          }))
        );
        target.removeIds.push(...removeIds);
      } else {
        const target = (changes.mails ??= { upsert: [], removeIds: [] });
        target.upsert.push(
          ...upserts.map((i) => ({
            id: i.id,
            email: i.row.value,
            profileIds: i.children.map((c) => c.profile_id),
            createdAt: ms(i.extra.created_at),
          }))
        );
        target.removeIds.push(...removeIds);
      }
    },

    async fetchChildren(sb, ctx, ids) {
      const out = new Map<string, Row[]>();
      if (ids.length === 0) return out;
      const { data, error } = await sb
        .from(spec.linkTable)
        .select(`profile_id, ${spec.idColumn}`)
        .eq('user_id', ctx.userId)
        .is('deleted_at', null)
        .in(spec.idColumn, ids);
      throwIfError(error);
      for (const row of (data ?? []) as unknown as Row[]) {
        const list = out.get(row[spec.idColumn]) ?? [];
        list.push(row);
        out.set(row[spec.idColumn], list);
      }
      return out;
    },

    async replaceChildren(sb, ctx, it) {
      const removed = await sb.from(spec.linkTable).delete().eq('user_id', ctx.userId).eq(spec.idColumn, it.id);
      throwIfError(removed.error);
      if (it.children.length === 0) return;
      const inserted = await sb
        .from(spec.linkTable)
        .insert(it.children.map((c) => ({ user_id: ctx.userId, profile_id: c.profile_id, [spec.idColumn]: it.id })));
      throwIfError(inserted.error);
    },
  };
}

/**
 * Entidades a sincronizar, en orden de subida: carpetas y secretos antes que los perfiles, porque los perfiles
 * apuntan a ellos (carpeta, PIN). Sin la clave de cifrado de la cuenta, los secretos se quedan fuera.
 */
export function buildKinds(dek: Uint8Array | null): Kind[] {
  return [
    folders,
    ...(dek ? [secretKind(dek, 'pw'), secretKind(dek, 'mail')] : []),
    profilesKind(!!dek),
    // Después de los perfiles: apunta a ellos con una clave foránea
    notificationsKind,
    draftsKind,
    sidebarLinksKind,
    userSettings,
    deviceSettings,
  ];
}
