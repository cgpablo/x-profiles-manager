/**
 * Backend: la lógica de la app independiente de la plataforma.
 *
 * Expone las mismas operaciones que `PlatformAPI`, pero sin diálogos, rutas de ficheros
 * ni IPC: eso lo pone cada plataforma. Cada plataforma la conecta a su canal
 * (ipcMain en Electron, plugin en Capacitor).
 *
 * Convenciones:
 * - Los errores que el usuario debe ver se lanzan como `UserFacingError`.
 * - Las operaciones booleanas devuelven `false` si no han hecho nada (la plataforma decide cómo mostrarlo).
 * - Las que buscan por id devuelven `null` si no existe.
 */

import {
  AppSettings,
  BackupExportOptions,
  BackupInspection,
  BackupRestoreResult,
  BrowserProfile,
  PostDraft,
  PostDraftInput,
  ProcessInfo,
  ProfileFolder,
} from './types';
import { CoreDeps, BrowserLauncher } from './ports';
import { UserFacingError } from './errors';
import { SettingsService } from './settingsService';
import { ProfileService } from './profileService';
import { FolderService } from './folderService';
import { PasswordService } from './passwordService';
import { PasswordSummary, PostImage } from './types/platform';
import { MailService } from './mailService';
import { DraftService } from './draftService';
import { getSidebarLinks } from './sidebarLinks';
import { SharedSet, SyncRemoteChanges, SyncSnapshot, SyncSnapshotOptions } from './types/sync';
import { BackupService } from './backupService';

export interface DataServices {
  settings: SettingsService;
  profiles: ProfileService;
  folders: FolderService;
  passwords: PasswordService;
  mails: MailService;
  drafts: DraftService;
  backup: BackupService;
}

/** Servicios de datos, sin lanzador. Es lo que necesita cualquier consumidor de datos. */
export function createDataServices(deps: CoreDeps): DataServices {
  const settings = new SettingsService(deps);
  const profiles = new ProfileService(deps, settings);
  const folders = new FolderService(deps, profiles);
  const passwords = new PasswordService(deps);
  const mails = new MailService(deps);
  const drafts = new DraftService(deps);
  const backup = new BackupService(deps, profiles, folders, passwords, mails);
  return { settings, profiles, folders, passwords, mails, drafts, backup };
}

export interface Backend {
  profiles: {
    getAll(): Promise<BrowserProfile[]>;
    create(
      name: string,
      color?: string,
      imagePath?: string,
      xAccount?: string,
      folderId?: string,
      directoryPath?: string
    ): Promise<BrowserProfile>;
    update(profileId: string, updates: Partial<BrowserProfile>): Promise<BrowserProfile | null>;
    delete(profileId: string): Promise<boolean>;
    saveOrder(profileIds: string[]): Promise<boolean>;
  };
  launcher: {
    launch(profileId: string, url?: string): Promise<ProcessInfo>;
    close(profileId: string): Promise<boolean>;
    closeAll(): Promise<number>;
    focusWindow(profileId: string): Promise<boolean>;
    getActive(): Promise<string[]>;
    isActive(profileId: string): Promise<boolean>;
    autoLogin(profileId: string): Promise<boolean>;
    isLoggedIn(profileId: string): Promise<boolean>;
    isOnHomeUrl(profileId: string): Promise<boolean>;
    fillPinRecovery(profileId: string): Promise<boolean>;
    openChat(profileId: string): Promise<boolean>;
    openUrl(profileId: string, url: string): Promise<boolean>;
    openThread(profileId: string, texts: string[], images?: PostImage[]): Promise<boolean>;
    openQuote(profileId: string, tweetId: string, text: string, images?: PostImage[]): Promise<boolean>;
    openReply(profileId: string, tweetId: string, text: string, images?: PostImage[]): Promise<boolean>;
  };
  folders: {
    getAll(): Promise<ProfileFolder[]>;
    create(name: string, color: string, icon: string): Promise<ProfileFolder>;
    update(folderId: string, updates: Partial<ProfileFolder>): Promise<ProfileFolder>;
    delete(folderId: string): Promise<boolean>;
    saveOrder(folderIds: string[]): Promise<boolean>;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(updates: Partial<AppSettings>): Promise<AppSettings>;
  };
  system: {
    clearAllData(): Promise<boolean>;
  };
  drafts: {
    getAll(): Promise<PostDraft[]>;
    save(input: PostDraftInput): Promise<PostDraft>;
    delete(id: string): Promise<boolean>;
  };
  sync: {
    getSnapshot(options?: SyncSnapshotOptions): Promise<SyncSnapshot>;
    applyRemote(changes: SyncRemoteChanges): Promise<void>;
    /** Sustituye lo que otras personas han compartido con este usuario por este conjunto completo */
    applyShared(shared: SharedSet): Promise<void>;
    /** Bytes de una imagen de perfil local, o `null` si no existe */
    readImage(path: string): Promise<Uint8Array | null>;
    /** Guarda una imagen que viene de la nube en el almacén local y devuelve su ruta (si ya estaba, la reutiliza) */
    saveImage(fileName: string, data: Uint8Array): Promise<string>;
  };
  icons: {
    backup(filePath: string): Promise<string>;
    deleteAll(): Promise<boolean>;
  };
  backup: {
    /** Genera el zip del backup. Guardarlo donde corresponda es cosa de la plataforma. */
    exportBytes(options?: BackupExportOptions): Promise<Uint8Array>;
    inspect(bytes: Uint8Array): Promise<BackupInspection>;
    restore(bytes: Uint8Array, options?: { targetFolderId?: string | null }): Promise<BackupRestoreResult>;
  };
  passwords: {
    getAll(): Promise<PasswordSummary[]>;
    create(name: string, value: string, profileIds: string[]): Promise<PasswordSummary>;
    update(
      id: string,
      updates: { name?: string; value?: string; profileIds?: string[] }
    ): Promise<PasswordSummary | null>;
    delete(id: string): Promise<boolean>;
    getDecryptedForProfile(profileId: string): Promise<string | null>;
    getDecryptedById(id: string): Promise<string | null>;
  };
  mails: {
    getAll(): Promise<Array<{ id: string; email: string; profileIds: string[]; createdAt: number; updatedAt?: number }>>;
    create(email: string, profileIds: string[]): Promise<any>;
    update(id: string, updates: { email?: string; profileIds?: string[] }): Promise<any | null>;
    delete(id: string): Promise<boolean>;
  };
}

export function createBackend(data: DataServices, launcher: BrowserLauncher, deps: CoreDeps): Backend {
  /** Un perfil compartido caduca aunque el dispositivo esté sin conexión y no haya podido enterarse aún. */
  const assertNotExpired = (profileId: string) => {
    const expiresAt = data.profiles.get(profileId)?.sharedFrom?.expiresAt;
    if (expiresAt && deps.now() > expiresAt) throw new UserFacingError('This shared profile has expired');
  };

  /** Persiste el estado de sesión de X de un perfil. */
  const persistLoginState = (profileId: string, loggedIn: boolean) => {
    data.profiles.update(profileId, { xLoggedIn: loggedIn, xLoginCheckedAt: deps.now() });
  };

  return {
    profiles: {
      async getAll() {
        // Add active status
        return data.profiles.getAll().map((p) => ({ ...p, isActive: launcher.isActive(p.id) }));
      },

      async create(name, color, imagePath, xAccount, folderId, directoryPath) {
        const profile = data.profiles.create(name, color, undefined, xAccount);
        // Apply imagePath, folderId, and/or directoryPath if provided
        const extraUpdates: Partial<BrowserProfile> = {};
        if (imagePath) extraUpdates.imagePath = imagePath;
        if (folderId) extraUpdates.folderId = folderId;
        if (directoryPath) extraUpdates.directoryPath = directoryPath;

        let finalProfile = profile;
        if (Object.keys(extraUpdates).length > 0) {
          const updated = data.profiles.update(profile.id, extraUpdates);
          if (updated) {
            finalProfile = updated;
          }
        }

        launcher.profileSaved?.(finalProfile);
        return finalProfile;
      },

      async update(profileId, updates) {
        const profile = data.profiles.update(profileId, updates);
        if (!profile) return null;
        launcher.profileSaved?.(profile);
        return profile;
      },

      async delete(profileId) {
        if (data.profiles.get(profileId)?.sharedFrom) {
          throw new UserFacingError('A shared profile cannot be deleted. Remove it from Shared Accounts instead.');
        }
        // Close the profile if it's running
        launcher.close(profileId);
        const success = data.profiles.delete(profileId);
        launcher.profileDeleted?.(profileId);
        return success;
      },

      async saveOrder(profileIds) {
        data.profiles.saveOrder(profileIds);
        return true;
      },
    },

    launcher: {
      async launch(profileId, url) {
        assertNotExpired(profileId);
        const processInfo = await launcher.launch(profileId, url);
        if (!processInfo) {
          throw new UserFacingError('Failed to launch profile');
        }

        // After a successful launch, let the launcher do its follow-up work
        // (e.g. open extension tabs once the browser has loaded)
        if (launcher.afterLaunch) {
          setTimeout(async () => {
            try {
              const profile = data.profiles.get(profileId);
              const settings = data.settings.get();
              if (profile && settings) {
                await launcher.afterLaunch!(profile, settings);
              }
            } catch (error) {
              console.error(`Error opening extensions for profile ${profileId}:`, error);
            }
          }, 2000);
        }

        // Check X.com login status after the browser has had time to restore the session
        setTimeout(async () => {
          try {
            persistLoginState(profileId, await launcher.isLoggedIn(profileId));
          } catch (error) {
            console.error(`Error checking login status for ${profileId}:`, error);
          }
        }, 6000);

        return processInfo;
      },

      async close(profileId) {
        return launcher.close(profileId);
      },

      async closeAll() {
        // Close every profile that is actually running
        let closedCount = 0;
        for (const profile of data.profiles.getAll()) {
          if (launcher.isActive(profile.id)) {
            if (launcher.close(profile.id)) {
              closedCount++;
            }
          }
        }
        return closedCount;
      },

      async focusWindow(profileId) {
        return launcher.focusWindow(profileId);
      },

      async getActive() {
        return launcher.getActive();
      },

      async isActive(profileId) {
        return launcher.isActive(profileId);
      },

      async autoLogin(profileId) {
        assertNotExpired(profileId);
        const profile = data.profiles.get(profileId);
        if (!profile) {
          throw new UserFacingError('Profile not found');
        }
        const username = profile.xAccount || '';
        if (!username) {
          throw new UserFacingError('No X account configured for this profile');
        }
        const password = data.passwords.getDecryptedForProfile(profileId);
        if (!password) {
          throw new UserFacingError('No password linked to this profile');
        }
        const cleanUsername = username.startsWith('@') ? username.substring(1) : username;
        const result = await launcher.autoLogin(profileId, cleanUsername, password);

        // If autoLogin succeeded, verify and persist login status after the redirect settles
        if (result) {
          setTimeout(async () => {
            try {
              persistLoginState(profileId, await launcher.isLoggedIn(profileId));
            } catch {}
          }, 5000);
        }

        return result;
      },

      async isLoggedIn(profileId) {
        const result = await launcher.isLoggedIn(profileId);
        // Persist the current state so the UI shows the correct button on next render
        persistLoginState(profileId, result);
        return result;
      },

      async isOnHomeUrl(profileId) {
        return launcher.isOnHomeUrl(profileId);
      },

      async fillPinRecovery(profileId) {
        const profile = data.profiles.get(profileId);
        if (!profile) {
          throw new UserFacingError('Profile not found');
        }
        // No PIN configured is fine — it will just redirect to /i/chat.
        const pin = profile.pinPasswordId ? data.passwords.getDecryptedById(profile.pinPasswordId) : null;
        return launcher.fillPinRecovery(profileId, pin);
      },

      async openChat(profileId) {
        return launcher.openChat(profileId);
      },

      async openUrl(profileId, url) {
        assertNotExpired(profileId);
        return launcher.openUrl(profileId, url);
      },

      async openThread(profileId, texts, images) {
        assertNotExpired(profileId);
        return launcher.openThread(profileId, texts, images);
      },

      async openQuote(profileId, tweetId, text, images) {
        assertNotExpired(profileId);
        return launcher.openQuote(profileId, tweetId, text, images);
      },

      async openReply(profileId, tweetId, text, images) {
        assertNotExpired(profileId);
        return launcher.openReply(profileId, tweetId, text, images);
      },
    },

    folders: {
      async getAll() {
        return data.folders.getAll();
      },
      async create(name, color, icon) {
        return data.folders.create(name, color, icon);
      },
      async update(folderId, updates) {
        return data.folders.update(folderId, updates);
      },
      async delete(folderId) {
        return data.folders.delete(folderId);
      },
      async saveOrder(folderIds) {
        // Update each folder with its new order index
        for (let i = 0; i < folderIds.length; i++) {
          data.folders.update(folderIds[i], { order: i });
        }
        return true;
      },
    },

    settings: {
      async get() {
        return data.settings.get();
      },
      async update(updates) {
        return data.settings.update(updates);
      },
    },

    drafts: {
      async getAll() {
        return data.drafts.getAll();
      },
      async save(input) {
        return data.drafts.save(input);
      },
      async delete(id) {
        return data.drafts.delete(id);
      },
    },

    sync: {
      async readImage(path) {
        return deps.assets.readFile(path);
      },

      async saveImage(fileName, data) {
        return deps.assets.ensureIcon(fileName, data);
      },

      async getSnapshot(options) {
        const all = data.profiles.getAll();
        return {
          folders: data.folders.getAll(),
          // Lo compartido por otros no es del usuario: no entra en su sincronización
          profiles: all.filter((p) => !p.sharedFrom),
          sharedProfileIds: all.filter((p) => p.sharedFrom).map((p) => p.id),
          sharedPlacements: all
            .filter((p) => p.sharedFrom)
            .map((p) => ({ id: p.id, shareId: p.sharedFrom!.shareId, folderId: p.folderId, orderIndex: p.orderIndex, label: p.label })),
          settings: data.settings.get(),
          drafts: data.drafts.getAll(),
          ...(options?.includeSecrets
            ? { secrets: { passwords: data.passwords.exportForSync(), mails: data.mails.exportForSync() } }
            : {}),
        };
      },

      async applyShared(shared) {
        // Se cierran antes de que se borre su carpeta de datos
        const keep = new Set(shared.profiles.map((p) => p.id));
        data.profiles
          .getAll()
          .filter((p) => p.sharedFrom && !keep.has(p.id))
          .forEach((p) => launcher.close(p.id));
        const result = data.profiles.applyShared(shared.profiles);
        result.removed.forEach((id) => launcher.profileDeleted?.(id));
        result.saved.forEach((p) => launcher.profileSaved?.(p));
        data.passwords.applyShared(shared.passwords);
        data.mails.applyShared(shared.mails);
      },

      async applyRemote(changes) {
        // Carpetas
        const { upsert: folderUpserts, removeIds: folderRemovals } = changes.folders;
        if (folderUpserts.length > 0 || folderRemovals.length > 0) {
          const byId = new Map(data.folders.getAll().map((f) => [f.id, f]));
          folderRemovals.forEach((id) => byId.delete(id));
          folderUpserts.forEach((f) => byId.set(f.id, f));
          data.folders.saveAll([...byId.values()].sort((a, b) => a.order - b.order));
        }

        // Perfiles: se cierran los que se van a renombrar o a quitar, porque su carpeta de datos puede moverse
        const { upsert: profileUpserts, removeIds: profileRemovals } = changes.profiles;
        if (profileUpserts.length > 0 || profileRemovals.length > 0) {
          const existing = new Map(data.profiles.getAll().map((p) => [p.id, p]));
          profileRemovals.forEach((id) => launcher.close(id));
          profileUpserts.forEach((p) => {
            const current = existing.get(p.id);
            if (current && current.name !== p.name) launcher.close(p.id);
          });
          const result = data.profiles.applyRemote(profileUpserts, profileRemovals);
          result.removed.forEach((id) => launcher.profileDeleted?.(id));
          result.saved.forEach((p) => launcher.profileSaved?.(p));
        }

        if (changes.drafts) data.drafts.applyRemote(changes.drafts.upsert, changes.drafts.removeIds);
        if (changes.notifications) data.profiles.applyNotifications(changes.notifications.upsert, changes.notifications.removeIds);

        // Enlaces de la barra lateral
        if (changes.sidebarLinks) {
          const prefs = data.settings.get().platformPreferences;
          const byId = new Map(getSidebarLinks(prefs).map((l) => [l.id, l]));
          changes.sidebarLinks.removeIds.forEach((id) => byId.delete(id));
          changes.sidebarLinks.upsert.forEach((l) => byId.set(l.id, l));
          data.settings.update({ platformPreferences: { ...prefs, sidebarLinks: [...byId.values()] } });
        }

        // Contraseñas y correos (ya descifrados por el motor de sincronización)
        if (changes.passwords) data.passwords.applyRemote(changes.passwords.upsert, changes.passwords.removeIds);
        if (changes.mails) data.mails.applyRemote(changes.mails.upsert, changes.mails.removeIds);

        // Un perfil no puede apuntar a una carpeta que ya no existe
        const validFolders = new Set(data.folders.getAll().map((f) => f.id));
        const profiles = data.profiles.getAll();
        if (profiles.some((p) => p.folderId && !validFolders.has(p.folderId))) {
          data.profiles.saveAll(profiles.map((p) => (p.folderId && !validFolders.has(p.folderId) ? { ...p, folderId: undefined } : p)));
        }

        // Ajustes: se mezclan con los locales (también las preferencias anidadas)
        if (changes.settings) {
          const current = data.settings.get();
          const { platformPreferences, ...rest } = changes.settings;
          data.settings.update({
            ...rest,
            ...(platformPreferences
              ? {
                  platformPreferences: {
                    ...current.platformPreferences,
                    ...platformPreferences,
                    extensionsConfig: {
                      ...current.platformPreferences?.extensionsConfig,
                      ...platformPreferences.extensionsConfig,
                    },
                  },
                }
              : {}),
          });
        }
      },
    },

    system: {
      async clearAllData() {
        try {
          // Passwords and mails are intentionally kept (same as before)
          deps.documents.remove('profiles');
          deps.documents.remove('folders');
          deps.documents.remove('settings');
          // Re-initialize with default settings
          data.settings.initDefaults();
          return true;
        } catch (error) {
          console.error('Error clearing data:', error);
          return false;
        }
      },
    },

    icons: {
      async backup(filePath) {
        return deps.assets.importIcon(filePath);
      },
      async deleteAll() {
        await deps.assets.deleteAllIcons();
        return true;
      },
    },

    backup: {
      async exportBytes(options) {
        return data.backup.create(options);
      },
      async inspect(bytes) {
        return data.backup.inspect(bytes);
      },
      async restore(bytes, options) {
        return data.backup.restore(bytes, options);
      },
    },

    passwords: {
      async getAll() {
        return data.passwords.getAll();
      },
      async create(name, value, profileIds) {
        return data.passwords.create(name, value, profileIds);
      },
      async update(id, updates) {
        return data.passwords.update(id, updates);
      },
      async delete(id) {
        return data.passwords.delete(id);
      },
      async getDecryptedForProfile(profileId) {
        return data.passwords.getDecryptedForProfile(profileId);
      },
      async getDecryptedById(id) {
        return data.passwords.getDecryptedById(id);
      },
    },

    mails: {
      async getAll() {
        return data.mails.getAll();
      },
      async create(email, profileIds) {
        return data.mails.create(email, profileIds);
      },
      async update(id, updates) {
        return data.mails.update(id, updates);
      },
      async delete(id) {
        return data.mails.delete(id);
      },
    },
  };
}
