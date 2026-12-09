import { PasswordEntry } from './types';
import { PasswordSummary } from './types/platform';
import { CoreDeps } from './ports';
import { SharedPasswordData, SyncedPassword } from './types/sync';

export class PasswordService {
  constructor(private deps: CoreDeps) {}

  private readAll(): PasswordEntry[] {
    try {
      return this.deps.documents.read<PasswordEntry[]>('passwords') ?? [];
    } catch {
      return [];
    }
  }

  private writeAll(entries: PasswordEntry[]): void {
    this.deps.documents.write('passwords', entries);
  }

  /** Return all of the user's own entries WITHOUT encryptedValue (los compartidos con él no se listan) */
  getAll(): PasswordSummary[] {
    return this.readAll()
      .filter((e) => !e.sharedFrom)
      .map(({ encryptedValue: _ev, ...rest }) => rest);
  }

  create(name: string, value: string, profileIds: string[]): PasswordSummary {
    const entries = this.readAll();
    const entry: PasswordEntry = {
      id: this.deps.newId(),
      name,
      encryptedValue: this.deps.cipher.encrypt(value),
      profileIds,
      createdAt: this.deps.now(),
    };
    entries.push(entry);
    this.writeAll(entries);
    const { encryptedValue: _ev, ...rest } = entry;
    return rest;
  }

  update(
    id: string,
    updates: { name?: string; value?: string; profileIds?: string[] }
  ): PasswordSummary | null {
    const entries = this.readAll();
    const idx = entries.findIndex((e) => e.id === id);
    if (idx < 0) return null;
    if (updates.name !== undefined) entries[idx].name = updates.name;
    if (updates.value !== undefined) entries[idx].encryptedValue = this.deps.cipher.encrypt(updates.value);
    if (updates.profileIds !== undefined) entries[idx].profileIds = updates.profileIds;
    entries[idx].updatedAt = this.deps.now();
    this.writeAll(entries);
    const { encryptedValue: _ev, ...rest } = entries[idx];
    return rest;
  }

  delete(id: string): boolean {
    const entries = this.readAll();
    const filtered = entries.filter((e) => e.id !== id);
    if (filtered.length === entries.length) return false;
    this.writeAll(filtered);
    return true;
  }

  /** Return the plaintext password for the first entry linked to profileId, or null */
  getDecryptedForProfile(profileId: string): string | null {
    const entry = this.readAll().find((e) => e.profileIds.includes(profileId));
    if (!entry) return null;
    try {
      return this.deps.cipher.decrypt(entry.encryptedValue);
    } catch {
      return null;
    }
  }

  /** Return the plaintext value for a specific entry by id, or null */
  getDecryptedById(id: string): string | null {
    const entry = this.readAll().find((e) => e.id === id);
    if (!entry) return null;
    try {
      return this.deps.cipher.decrypt(entry.encryptedValue);
    } catch {
      return null;
    }
  }

  /** Return the user's own entries WITH encryptedValue (for backup) */
  getAllRaw(): PasswordEntry[] {
    return this.readAll().filter((e) => !e.sharedFrom);
  }

  /** Overwrite the user's own entries (for restore). Lo que otros han compartido se conserva. */
  restoreAll(entries: PasswordEntry[]): void {
    const shared = this.readAll().filter((e) => e.sharedFrom);
    this.writeAll([...shared, ...entries.filter((e) => !e.sharedFrom)]);
  }

  /** Sustituye las contraseñas compartidas con este usuario por el conjunto dado. Las propias no se tocan. */
  applyShared(shared: SharedPasswordData[]): void {
    const own = this.readAll().filter((e) => !e.sharedFrom);
    const now = this.deps.now();
    this.writeAll([
      ...own,
      ...shared.map(
        (p): PasswordEntry => ({
          id: p.id,
          name: p.name,
          encryptedValue: this.deps.cipher.encrypt(p.value),
          profileIds: p.profileIds,
          createdAt: now,
          sharedFrom: { shareId: p.shareId },
        })
      ),
    ]);
  }

  /** Contraseñas con su valor en claro, para el motor de sincronización (que las cifra antes de subirlas). */
  exportForSync(): SyncedPassword[] {
    const out: SyncedPassword[] = [];
    for (const entry of this.readAll().filter((e) => !e.sharedFrom)) {
      try {
        out.push({
          id: entry.id,
          name: entry.name,
          value: this.deps.cipher.decrypt(entry.encryptedValue),
          profileIds: entry.profileIds,
          createdAt: entry.createdAt,
        });
      } catch {
        // Una entrada que no se puede descifrar no se sincroniza
      }
    }
    return out;
  }

  /** Aplica contraseñas que vienen de la nube. Si el valor no ha cambiado no se vuelve a cifrar. */
  applyRemote(upserts: SyncedPassword[], removeIds: string[]): void {
    const byId = new Map(this.readAll().map((e) => [e.id, e]));
    removeIds.forEach((id) => byId.delete(id));
    for (const remote of upserts) {
      const current = byId.get(remote.id);
      let encryptedValue = current?.encryptedValue;
      try {
        if (!encryptedValue || this.deps.cipher.decrypt(encryptedValue) !== remote.value) {
          encryptedValue = this.deps.cipher.encrypt(remote.value);
        }
      } catch {
        encryptedValue = this.deps.cipher.encrypt(remote.value);
      }
      byId.set(remote.id, {
        ...current,
        id: remote.id,
        name: remote.name,
        encryptedValue,
        profileIds: remote.profileIds,
        createdAt: remote.createdAt,
        updatedAt: this.deps.now(),
      });
    }
    this.writeAll([...byId.values()]);
  }
}
