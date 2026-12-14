import { BrowserProfile } from './types';
import { SharedProfileData, SyncedNotification, SyncedProfile } from './types/sync';
import { CoreDeps } from './ports';
import { SettingsService } from './settingsService';

/** Cada cuánto se renueva la hora de lectura de unas notificaciones que no han cambiado (limita lo que se sincroniza). */
export const NOTIFICATIONS_RENEW_MS = 30 * 60 * 1000;

export class ProfileService {
  constructor(private deps: CoreDeps, private settings: SettingsService) {}

  getAll(): BrowserProfile[] {
    try {
      const profiles = this.deps.documents.read<BrowserProfile[]>('profiles');
      if (profiles === undefined) return [];

      // Only fix profiles that are completely missing orderIndex (first-time migration)
      // Do NOT renormalize existing indices — that would destroy saved order
      let needsSave = false;
      const fixed = profiles.map((p, index) => {
        if (p.orderIndex === undefined || p.orderIndex === null) {
          needsSave = true;
          return { ...p, orderIndex: index };
        }
        return p;
      });

      if (needsSave) {
        this.saveAll(fixed);
      }

      // Sort by orderIndex so consumers always get profiles in saved order
      return [...fixed].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    } catch (error) {
      console.error('Error reading profiles:', error);
      return [];
    }
  }

  /** Batch-save a new ordering without touching other profile fields. */
  saveOrder(profileIds: string[]): void {
    const raw = this.deps.documents.read<BrowserProfile[]>('profiles') ?? [];

    const indexMap = new Map(profileIds.map((id, i) => [id, i]));
    const updated = raw.map((p) => ({
      ...p,
      orderIndex: indexMap.has(p.id) ? indexMap.get(p.id)! : (p.orderIndex ?? 999),
    }));
    this.saveAll(updated);
  }

  /** Directorio de datos del navegador que le corresponde a un perfil con este nombre en esta plataforma. */
  defaultDataDir(profileName: string): string {
    return this.deps.profileData.dataDirFor(this.settings.get().profilesDir, profileName);
  }

  get(profileId: string): BrowserProfile | null {
    return this.getAll().find((p) => p.id === profileId) || null;
  }

  create(
    name: string,
    color: string = '#3b82f6',
    icon: string = '🔗',
    xAccount?: string
  ): BrowserProfile {
    const profiles = this.getAll();
    const profilesBaseDir = this.settings.get().profilesDir;

    const profile: BrowserProfile = {
      id: this.deps.newId(),
      name,
      color,
      icon,
      xAccount,
      dataDir: this.deps.profileData.dataDirFor(profilesBaseDir, name),
      createdAt: this.deps.now(),
      lastAccessed: this.deps.now(),
      isActive: false,
      orderIndex: profiles.length, // Assign order based on current count
    };

    profiles.push(profile);
    this.saveAll(profiles);

    // Create the browser profile directory
    if (!this.deps.profileData.exists(profile.dataDir)) {
      this.deps.profileData.ensure(profile.dataDir);
    }

    return profile;
  }

  update(profileId: string, updates: Partial<BrowserProfile>): BrowserProfile | null {
    const profiles = this.getAll();
    const index = profiles.findIndex((p) => p.id === profileId);

    if (index === -1) return null;

    const current = profiles[index];

    // If name changed, rename the dataDir folder on disk and update the path
    if (updates.name && updates.name !== current.name) {
      const settings = this.settings.get();
      const newDataDir = this.deps.profileData.dataDirFor(settings.profilesDir, updates.name);

      if (newDataDir !== current.dataDir) {
        if (this.deps.profileData.exists(newDataDir)) {
          throw new Error(`A profile folder named "${updates.name.replace(/\s+/g, '_')}" already exists`);
        }
        if (this.deps.profileData.exists(current.dataDir)) {
          this.deps.profileData.rename(current.dataDir, newDataDir);
        }
        updates.dataDir = newDataDir;
      }
    }

    profiles[index] = { ...current, ...updates, lastAccessed: this.deps.now() };
    this.saveAll(profiles);
    return profiles[index];
  }

  delete(profileId: string): boolean {
    const profiles = this.getAll();
    const profile = profiles.find((p) => p.id === profileId);

    if (!profile) return false;

    const filtered = profiles.filter((p) => p.id !== profileId);

    // Renormalize orderIndex after deletion
    const normalized = filtered.map((p, index) => ({
      ...p,
      orderIndex: index,
    }));

    this.saveAll(normalized);

    // Optional: delete the browser profile directory
    try {
      if (this.deps.profileData.exists(profile.dataDir)) {
        this.deps.profileData.remove(profile.dataDir);
      }
    } catch (error) {
      console.error('Error deleting profile directory:', error);
    }

    return true;
  }

  /**
   * Aplica perfiles que vienen de la nube sin tocar lo que es propio de este dispositivo (ruta de datos,
   * sesión de X, extensiones...). Un perfil nuevo estrena su carpeta de datos en este dispositivo.
   * Un perfil borrado en la nube se quita de la lista, pero su carpeta de datos se conserva.
   */
  applyRemote(
    upserts: SyncedProfile[],
    removeIds: string[]
  ): { saved: BrowserProfile[]; removed: string[]; renamed: string[] } {
    const byId = new Map(this.getAll().map((p) => [p.id, p]));
    const saved: BrowserProfile[] = [];
    const renamed: string[] = [];
    const removed = removeIds.filter((id) => byId.delete(id));

    for (const remote of upserts) {
      const current = byId.get(remote.id);
      let dataDir = current?.dataDir ?? this.defaultDataDir(remote.name);

      if (current && remote.name !== current.name) {
        const target = this.defaultDataDir(remote.name);
        // Si la carpeta de destino ya existe se conserva la actual: el nombre cambia, los datos no se pierden
        if (target !== current.dataDir && !this.deps.profileData.exists(target)) {
          if (this.deps.profileData.exists(current.dataDir)) this.deps.profileData.rename(current.dataDir, target);
          dataDir = target;
          renamed.push(remote.id);
        }
      }

      const merged: BrowserProfile = {
        isActive: false,
        ...current,
        ...remote,
        dataDir,
      };
      if (!this.deps.profileData.exists(dataDir)) this.deps.profileData.ensure(dataDir);
      byId.set(remote.id, merged);
      saved.push(merged);
    }

    this.saveAll([...byId.values()]);
    return { saved, removed, renamed };
  }

  /**
   * Sustituye los perfiles compartidos con este usuario por el conjunto dado. Lo que define el dueño (nombre,
   * cuenta, datos de personaje...) se sobrescribe; lo que es de este dispositivo (carpeta, orden, sesión) se
   * conserva. Cada perfil compartido tiene su propia carpeta de datos del navegador, separada de los demás.
   * Un perfil que deja de estar compartido se quita y se borra su carpeta de datos (con ella, la sesión de X).
   */
  applyShared(shared: SharedProfileData[]): { saved: BrowserProfile[]; removed: string[] } {
    const all = this.getAll();
    const wanted = new Map(shared.map((p) => [p.id, p]));
    const removedProfiles = all.filter((p) => p.sharedFrom && !wanted.has(p.id));
    const kept = all.filter((p) => !removedProfiles.includes(p));
    const byId = new Map(kept.map((p) => [p.id, p]));
    const saved: BrowserProfile[] = [];

    for (const remote of shared) {
      const current = byId.get(remote.id);
      const dataDir = current?.dataDir ?? this.deps.profileData.dataDirFor(this.settings.get().profilesDir, `shared-${remote.id}`);
      const merged: BrowserProfile = {
        isActive: false,
        orderIndex: kept.length + saved.length,
        ...current,
        ...(remote.orderIndex !== undefined ? { orderIndex: remote.orderIndex } : {}),
        folderId: remote.folderId,
        id: remote.id,
        name: remote.name,
        color: remote.color,
        icon: remote.icon,
        xAccount: remote.xAccount,
        fcInfo: remote.fcInfo,
        imagePath: remote.imagePath ?? (current?.sharedFrom ? current.imagePath : undefined),
        pinPasswordId: remote.pinPasswordId,
        createdAt: remote.createdAt,
        dataDir,
        // Es solo de lectura: se ocultan editar y borrar
        locked: true,
        label: remote.label ?? current?.label ?? 'active',
        sharedFrom: remote.sharedFrom,
      };
      if (!this.deps.profileData.exists(dataDir)) this.deps.profileData.ensure(dataDir);
      byId.set(remote.id, merged);
      saved.push(merged);
    }

    for (const profile of removedProfiles) {
      try {
        if (this.deps.profileData.exists(profile.dataDir)) this.deps.profileData.remove(profile.dataDir);
      } catch (error) {
        console.error('Error deleting shared profile directory:', error);
      }
    }

    this.saveAll([...byId.values()]);
    return { saved, removed: removedProfiles.map((p) => p.id) };
  }

  /**
   * Anota las notificaciones pendientes de un perfil, tal como las ve este dispositivo. No escribe si nada cambia, salvo
   * para renovar de vez en cuando la hora en que se vieron (es lo que dice a los demás dispositivos que el dato es fresco).
   */
  setNotifications(profileId: string, count: number, at: number): boolean {
    const profiles = this.getAll();
    const index = profiles.findIndex((p) => p.id === profileId);
    if (index === -1) return false;
    const current = profiles[index];
    const clamped = Math.max(0, Math.min(9999, Math.floor(count)));
    const changed = (current.notificationCount ?? 0) !== clamped;
    const renew = current.notificationsAt === undefined || at - current.notificationsAt >= NOTIFICATIONS_RENEW_MS;
    if (!changed && !renew) return false;
    profiles[index] = { ...current, notificationCount: clamped, notificationsAt: at };
    this.saveAll(profiles);
    return true;
  }

  /** Aplica las notificaciones que vienen de otro dispositivo. Solo si son más recientes que lo que ya hay aquí. */
  applyNotifications(upserts: SyncedNotification[], removeIds: string[]): void {
    const byId = new Map(this.getAll().map((p) => [p.id, p]));
    let touched = false;
    for (const remote of upserts) {
      const current = byId.get(remote.profileId);
      if (!current || current.sharedFrom) continue;
      if (current.notificationsAt !== undefined && current.notificationsAt > remote.observedAt) continue;
      byId.set(current.id, { ...current, notificationCount: remote.count, notificationsAt: remote.observedAt });
      touched = true;
    }
    for (const id of removeIds) {
      const current = byId.get(id);
      if (!current || current.notificationsAt === undefined) continue;
      const { notificationCount: _count, notificationsAt: _at, ...rest } = current;
      byId.set(id, rest);
      touched = true;
    }
    if (touched) this.saveAll([...byId.values()]);
  }

  saveAll(profiles: BrowserProfile[]): void {
    this.deps.documents.write('profiles', profiles);
  }
}
