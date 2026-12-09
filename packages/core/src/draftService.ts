import { PostDraft, PostDraftInput } from './types';
import { CoreDeps } from './ports';

const TITLE_MAX = 60;

/** Título automático: la primera línea con contenido, recortada. */
export function titleFromBody(body: string): string {
  const firstLine = body.split('\n').find((line) => line.trim().length > 0)?.trim() ?? '';
  if (!firstLine) return 'Untitled draft';
  return firstLine.length > TITLE_MAX ? `${firstLine.slice(0, TITLE_MAX - 1)}…` : firstLine;
}

export class DraftService {
  constructor(private deps: CoreDeps) {}

  private readAll(): PostDraft[] {
    try {
      return this.deps.documents.read<PostDraft[]>('drafts') ?? [];
    } catch {
      return [];
    }
  }

  private writeAll(drafts: PostDraft[]): void {
    this.deps.documents.write('drafts', drafts);
  }

  /** Del más reciente al más antiguo */
  getAll(): PostDraft[] {
    return this.readAll().sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Crea el borrador, o lo actualiza si `input.id` ya existe. */
  save(input: PostDraftInput): PostDraft {
    const drafts = this.readAll();
    const now = this.deps.now();
    const existing = input.id ? drafts.find((d) => d.id === input.id) : undefined;
    const draft: PostDraft = {
      id: existing?.id ?? input.id ?? this.deps.newId(),
      title: input.title?.trim() || titleFromBody(input.body),
      body: input.body,
      separator: input.separator,
      marker: input.marker,
      postLimit: input.postLimit,
      profileId: input.profileId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.writeAll(existing ? drafts.map((d) => (d.id === draft.id ? draft : d)) : [...drafts, draft]);
    return draft;
  }

  delete(id: string): boolean {
    const drafts = this.readAll();
    const remaining = drafts.filter((d) => d.id !== id);
    if (remaining.length === drafts.length) return false;
    this.writeAll(remaining);
    return true;
  }

  /** Aplica borradores que vienen de la nube, conservando sus fechas. */
  applyRemote(upserts: PostDraft[], removeIds: string[]): void {
    const byId = new Map(this.readAll().map((d) => [d.id, d]));
    removeIds.forEach((id) => byId.delete(id));
    upserts.forEach((d) => byId.set(d.id, d));
    this.writeAll([...byId.values()]);
  }
}
