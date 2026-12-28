/**
 * Imágenes de perfil en Supabase Storage.
 *
 * Los objetos se nombran por su contenido (`{usuario}/{sha256}.{ext}`): cambiar la imagen de un perfil es un
 * objeto nuevo, nunca se sobrescribe uno que otro dispositivo pueda estar leyendo, y la misma imagen usada en
 * varios perfiles se guarda una sola vez. El perfil guarda la ruta del objeto en `image_path`, así que la
 * imagen viaja con las mismas reglas que el resto del perfil (el último cambio gana).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { BrowserProfile, SyncedProfile } from '@xpm/core';
import type { Item } from './kinds';

export const IMAGES_BUCKET = 'profile-images';
/** Debe coincidir con el límite del bucket (5 MiB) y con sus tipos MIME permitidos */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export interface ResizedImage {
  bytes: Uint8Array;
  mime: string;
}

/**
 * Reduce o convierte una imagen antes de subirla. Devuelve `null` si hay que usar la original tal cual
 * (ya es pequeña, no mejora, o no se puede decodificar). Lo aporta la plataforma, que es quien tiene el decodificador.
 */
export type ImageResizer = (bytes: Uint8Array, mime: string) => Promise<ResizedImage | null>;

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export interface ImageLocalApi {
  readImage(path: string): Promise<Uint8Array | null>;
  saveImage(fileName: string, data: Uint8Array): Promise<string>;
}

interface LocalEntry {
  /** Ruta del objeto en la nube. `null` si no se pudo subir y no hay nada que sincronizar */
  remote: string | null;
  /** La imagen no es subible (formato o tamaño): se deja el estado de la nube como esté */
  skipped?: boolean;
}

export interface ImageIndex {
  /** Ruta local de la imagen → su objeto en la nube */
  byLocal: Record<string, LocalEntry>;
  /** Ruta del objeto → ruta local donde está descargado en este dispositivo */
  byRemote: Record<string, string>;
  /** Último `image_path` conocido en la nube de cada perfil */
  byProfile: Record<string, string | null>;
}

const keyFor = (userId: string) => `rpbuddy.sync.images.v1.${userId}`;

export function loadImageIndex(userId: string): ImageIndex {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (raw) return { byLocal: {}, byRemote: {}, byProfile: {}, ...(JSON.parse(raw) as Partial<ImageIndex>) };
  } catch {
    /* índice dañado: se reconstruye */
  }
  return { byLocal: {}, byRemote: {}, byProfile: {} };
}

const extOf = (path: string): string => {
  const name = path.split(/[\\/]/).pop() ?? '';
  const i = name.lastIndexOf('.');
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase();
};

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class ImageSync {
  readonly index: ImageIndex;
  /** Objetos que han dejado de usarse en un perfil: se borran si ningún otro perfil los usa */
  private replaced = new Set<string>();

  constructor(
    private readonly sb: SupabaseClient,
    private readonly userId: string,
    private readonly local: ImageLocalApi,
    private readonly resize?: ImageResizer
  ) {
    this.index = loadImageIndex(userId);
  }

  save(): void {
    localStorage.setItem(keyFor(this.userId), JSON.stringify(this.index));
  }

  /** `image_path` que se sube para un perfil. Si su imagen aún no se ha subido, se conserva lo que haya en la nube. */
  imagePathFor(profile: Pick<BrowserProfile, 'id' | 'imagePath'>): string | null {
    if (!profile.imagePath) return null;
    const entry = this.index.byLocal[profile.imagePath];
    if (entry && !entry.skipped) return entry.remote;
    return this.index.byProfile[profile.id] ?? null;
  }

  /** Perfiles con una imagen que no se puede sincronizar (formato no admitido, más de 5 MB o fichero ausente) */
  countSkipped(profiles: Array<Pick<BrowserProfile, 'imagePath'>>): number {
    return profiles.filter((p) => p.imagePath && this.index.byLocal[p.imagePath]?.skipped).length;
  }

  /** ¿Hay imágenes locales que aún no se han procesado? */
  hasUnprocessed(profiles: Array<Pick<BrowserProfile, 'imagePath'>>): boolean {
    return profiles.some((p) => p.imagePath && !this.index.byLocal[p.imagePath]);
  }

  /** Sube las imágenes locales nuevas. Devuelve cuántas se han subido. */
  async upload(profiles: Array<Pick<BrowserProfile, 'id' | 'imagePath'>>): Promise<number> {
    let uploaded = 0;
    const seen = new Set<string>();
    for (const { imagePath } of profiles) {
      if (!imagePath || this.index.byLocal[imagePath] || seen.has(imagePath)) continue;
      seen.add(imagePath);

      const original = await this.local.readImage(imagePath);
      let ext = extOf(imagePath);
      let mime: string | undefined = MIME_BY_EXT[ext];
      let bytes = original;

      if (bytes && bytes.length > 0 && this.resize) {
        // Reduce lo grande y convierte lo que Storage no admite (p. ej. bmp); `null` = usar la original
        const resized = await this.resize(bytes, mime ?? 'application/octet-stream').catch(() => null);
        if (resized && resized.bytes.length > 0 && EXT_BY_MIME[resized.mime]) {
          bytes = resized.bytes;
          mime = resized.mime;
          ext = EXT_BY_MIME[resized.mime];
        }
      }

      if (!mime || !bytes || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
        // Formato que no se pudo convertir, demasiado grande o fichero que ya no existe: no se sincroniza
        console.warn(`La imagen ${imagePath} no se sincroniza (formato, tamaño o fichero no válidos)`);
        this.index.byLocal[imagePath] = { remote: null, skipped: true };
        continue;
      }

      const remote = `${this.userId}/${(await sha256Hex(bytes)).slice(0, 32)}.${ext}`;
      // Si ese contenido ya está en la nube (otro perfil, u otro dispositivo), no se vuelve a subir
      if (!this.index.byRemote[remote]) {
        const { error } = await this.sb.storage.from(IMAGES_BUCKET).upload(remote, bytes, { contentType: mime, upsert: true });
        if (error) throw new Error(`No se pudo subir la imagen: ${error.message}`);
        uploaded++;
      }
      this.index.byLocal[imagePath] = { remote };
      this.index.byRemote[remote] ??= imagePath;
    }
    return uploaded;
  }

  /**
   * Perfiles cuya imagen ya está en la nube pero cuyo fichero local ya no existe (p. ej. Android vació la caché donde
   * se guardó al elegirla). Se vuelve a descargar y se devuelve el perfil apuntando a la nueva copia.
   */
  async repairMissing(profiles: BrowserProfile[]): Promise<SyncedProfile[]> {
    const repaired: SyncedProfile[] = [];
    for (const profile of profiles) {
      const { imagePath } = profile;
      if (!imagePath) continue;
      const remote = this.index.byLocal[imagePath]?.remote ?? this.index.byProfile[profile.id] ?? null;
      if (!remote) continue;
      if (await this.local.readImage(imagePath)) continue;
      const localPath = await this.ensureLocal(remote);
      if (!localPath || localPath === imagePath) continue;
      repaired.push({
        id: profile.id,
        name: profile.name,
        color: profile.color,
        icon: profile.icon,
        createdAt: profile.createdAt,
        imagePath: localPath,
      });
    }
    return repaired;
  }

  /** Ruta local de una imagen de la nube, descargándola si aún no está en este dispositivo. `null` si no se puede. */
  async ensureLocal(remote: string): Promise<string | null> {
    const known = this.index.byRemote[remote];
    if (known && (await this.local.readImage(known))) return known;
    const { data, error } = await this.sb.storage.from(IMAGES_BUCKET).download(remote);
    if (error || !data) {
      console.warn(`No se pudo descargar la imagen ${remote}: ${error?.message ?? 'sin datos'}`);
      return null;
    }
    const localPath = await this.local.saveImage(remote.split('/').pop()!, new Uint8Array(await data.arrayBuffer()));
    this.index.byRemote[remote] = localPath;
    this.index.byLocal[localPath] = { remote };
    return localPath;
  }

  /** Para cada perfil que llega de la nube con imagen, asegura que esté en este dispositivo y apunta a ella. */
  async materialize(upserts: Item[]): Promise<number> {
    let downloaded = 0;
    for (const it of upserts) {
      const remote: string | null = it.row.image_path ?? null;
      this.index.byProfile[it.id] = remote;
      if (!remote) {
        it.extra.localImagePath = null;
        continue;
      }

      const wasKnown = !!this.index.byRemote[remote];
      const localPath = await this.ensureLocal(remote);
      if (!localPath) continue; // no se bloquea el ciclo por una imagen: el perfil se aplica sin tocar la que tenga
      it.extra.localImagePath = localPath;
      if (!wasKnown) downloaded++;
    }
    return downloaded;
  }

  /** Recuerda lo que acaba de quedar en la nube para un perfil. Si cambió de imagen, la anterior pasa a candidata a borrarse. */
  recordPushed(profileId: string, remote: string | null): void {
    const previous = this.index.byProfile[profileId];
    if (previous && previous !== remote) this.replaced.add(previous);
    this.index.byProfile[profileId] = remote;
  }

  /** Borra de Storage las imágenes que ningún perfil usa ya. Un fallo aquí no debe romper la sincronización. */
  async cleanup(): Promise<void> {
    if (this.replaced.size === 0) return;
    const candidates = [...this.replaced];
    this.replaced.clear();
    for (const path of candidates) {
      try {
        const { data, error } = await this.sb.from('profiles').select('id').eq('user_id', this.userId).eq('image_path', path).limit(1);
        if (error || (data ?? []).length > 0) continue;
        await this.sb.storage.from(IMAGES_BUCKET).remove([path]);
        // Ya no está en la nube: si el mismo contenido vuelve a usarse, habrá que subirlo de nuevo
        delete this.index.byRemote[path];
      } catch {
        /* se reintentará la próxima vez que cambie una imagen */
      }
    }
  }
}
