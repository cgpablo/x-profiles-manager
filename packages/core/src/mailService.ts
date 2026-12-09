import { MailEntry } from './types';
import { CoreDeps } from './ports';
import { SyncedMail } from './types/sync';

export class MailService {
  constructor(private deps: CoreDeps) {}

  private readAll(): MailEntry[] {
    try {
      return this.deps.documents.read<MailEntry[]>('mails') ?? [];
    } catch {
      return [];
    }
  }

  private writeAll(entries: MailEntry[]): void {
    this.deps.documents.write('mails', entries);
  }

  getAll(): MailEntry[] {
    return this.readAll();
  }

  create(email: string, profileIds: string[]): MailEntry {
    const entries = this.readAll();
    const entry: MailEntry = {
      id: this.deps.newId(),
      email,
      profileIds,
      createdAt: this.deps.now(),
    };
    entries.push(entry);
    this.writeAll(entries);
    return entry;
  }

  update(id: string, updates: { email?: string; profileIds?: string[] }): MailEntry | null {
    const entries = this.readAll();
    const idx = entries.findIndex((e) => e.id === id);
    if (idx < 0) return null;
    if (updates.email !== undefined) entries[idx].email = updates.email;
    if (updates.profileIds !== undefined) entries[idx].profileIds = updates.profileIds;
    entries[idx].updatedAt = this.deps.now();
    this.writeAll(entries);
    return entries[idx];
  }

  delete(id: string): boolean {
    const entries = this.readAll();
    const filtered = entries.filter((e) => e.id !== id);
    if (filtered.length === entries.length) return false;
    this.writeAll(filtered);
    return true;
  }

  /** Overwrite all entries (for restore) */
  restoreAll(entries: MailEntry[]): void {
    this.writeAll(entries);
  }

  /** Correos para el motor de sincronización (que los cifra antes de subirlos). */
  exportForSync(): SyncedMail[] {
    return this.readAll().map((e) => ({ id: e.id, email: e.email, profileIds: e.profileIds, createdAt: e.createdAt }));
  }

  /** Aplica correos que vienen de la nube. */
  applyRemote(upserts: SyncedMail[], removeIds: string[]): void {
    const byId = new Map(this.readAll().map((e) => [e.id, e]));
    removeIds.forEach((id) => byId.delete(id));
    for (const remote of upserts) {
      byId.set(remote.id, {
        ...byId.get(remote.id),
        id: remote.id,
        email: remote.email,
        profileIds: remote.profileIds,
        createdAt: remote.createdAt,
        updatedAt: this.deps.now(),
      });
    }
    this.writeAll([...byId.values()]);
  }
}
