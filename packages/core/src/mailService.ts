import { MailEntry } from './types';
import { CoreDeps } from './ports';
import { SharedMailData, SyncedMail } from './types/sync';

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

  /** Los correos del usuario (los que otros han compartido con él no se listan) */
  getAll(): MailEntry[] {
    return this.readAll().filter((e) => !e.sharedFrom);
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

  /** Overwrite the user's own entries (for restore). Lo que otros han compartido se conserva. */
  restoreAll(entries: MailEntry[]): void {
    const shared = this.readAll().filter((e) => e.sharedFrom);
    this.writeAll([...shared, ...entries.filter((e) => !e.sharedFrom)]);
  }

  /** Sustituye los correos compartidos con este usuario por el conjunto dado. Los propios no se tocan. */
  applyShared(shared: SharedMailData[]): void {
    const own = this.readAll().filter((e) => !e.sharedFrom);
    const now = this.deps.now();
    this.writeAll([
      ...own,
      ...shared.map(
        (m): MailEntry => ({ id: m.id, email: m.email, profileIds: m.profileIds, createdAt: now, sharedFrom: { shareId: m.shareId } })
      ),
    ]);
  }

  /** Correos para el motor de sincronización (que los cifra antes de subirlos). */
  exportForSync(): SyncedMail[] {
    return this.getAll().map((e) => ({ id: e.id, email: e.email, profileIds: e.profileIds, createdAt: e.createdAt }));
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
