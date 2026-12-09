/**
 * SidebarOrderEditor - Lista reordenable (arrastrando) para elegir qué elementos muestra la barra lateral y en qué
 * orden. Además de los elementos de la app, aquí se añaden, editan y borran los enlaces (Freedcamp y los tuyos).
 */

import React, { useState } from 'react';
import { MAX_LINK_LABEL, normalizeLinkUrl } from '@xpm/core';
import type { SidebarLink } from '@xpm/core';
import { Pen, Trash } from 'reicon-react';
import { SIDEBAR_ITEMS, isBuiltinSidebarItem, type SidebarItemId } from '../sidebarLayout';
import './SidebarOrderEditor.css';

/** Clave de `platformPreferences` que guarda si cada elemento fijo se muestra (los enlaces llevan su propio `visible`) */
export const SIDEBAR_VISIBILITY_KEYS: Partial<Record<SidebarItemId, string>> = {
  dashboard: 'showDashboard',
  'post-helper': 'showPostHelper',
  'password-manager': 'showPasswordManager',
  'mail-manager': 'showMailManager',
  'character-hub': 'showCharacterHub',
};

interface SidebarOrderEditorProps {
  order: SidebarItemId[];
  visibility: Partial<Record<SidebarItemId, boolean>>;
  links: SidebarLink[];
  onOrderChange: (order: SidebarItemId[]) => void;
  onVisibilityChange: (id: SidebarItemId, visible: boolean) => void;
  /** Cambian los enlaces (añadir, editar, borrar o mostrar/ocultar). `order` ya incluye el cambio. */
  onLinksChange: (links: SidebarLink[], order: SidebarItemId[]) => void;
}

interface LinkDraft {
  /** `null` = enlace nuevo */
  id: string | null;
  label: string;
  url: string;
}

export default function SidebarOrderEditor({ order, visibility, links, onOrderChange, onVisibilityChange, onLinksChange }: SidebarOrderEditorProps) {
  const [draggedId, setDraggedId] = useState<SidebarItemId | null>(null);
  const [dragOverId, setDragOverId] = useState<SidebarItemId | null>(null);
  const [dragOverPos, setDragOverPos] = useState<'before' | 'after' | null>(null);
  const [draft, setDraft] = useState<LinkDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const linkOf = (id: string) => links.find((l) => l.id === id);
  const labelOf = (id: SidebarItemId) =>
    isBuiltinSidebarItem(id) ? SIDEBAR_ITEMS.find((item) => item.id === id)!.label : (linkOf(id)?.label ?? id);

  const resetDrag = () => {
    setDraggedId(null);
    setDragOverId(null);
    setDragOverPos(null);
  };

  const handleDragStart = (e: React.DragEvent, id: SidebarItemId) => {
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e: React.DragEvent, id: SidebarItemId) => {
    if (!draggedId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedId === id) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setDragOverId(id);
    setDragOverPos(e.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
  };

  const handleDragLeave = (e: React.DragEvent, id: SidebarItemId) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragOverId((prev) => (prev === id ? null : prev));
    }
  };

  const handleDrop = (e: React.DragEvent, targetId: SidebarItemId) => {
    e.preventDefault();
    const sourceId = e.dataTransfer.getData('text/plain') as SidebarItemId;
    if (sourceId && sourceId !== targetId && order.includes(sourceId)) {
      const next = order.filter((id) => id !== sourceId);
      const targetIndex = next.indexOf(targetId);
      next.splice(dragOverPos === 'after' ? targetIndex + 1 : targetIndex, 0, sourceId);
      onOrderChange(next);
    }
    resetDrag();
  };

  const startAdd = () => {
    setDraft({ id: null, label: '', url: '' });
    setDraftError(null);
  };

  const startEdit = (link: SidebarLink) => {
    setDraft({ id: link.id, label: link.label, url: link.url });
    setDraftError(null);
  };

  const saveDraft = () => {
    if (!draft) return;
    const label = draft.label.trim();
    const url = normalizeLinkUrl(draft.url);
    if (!label) return setDraftError('Give the link a name.');
    if (!url) return setDraftError('That is not a valid web address (http or https).');

    if (draft.id === null) {
      const link: SidebarLink = { id: crypto.randomUUID(), label: label.slice(0, MAX_LINK_LABEL), url, visible: true };
      // Un enlace nuevo entra justo encima de Settings, igual que al cargarlo
      const at = order.indexOf('settings');
      const next = [...order];
      next.splice(at === -1 ? next.length : at, 0, link.id);
      onLinksChange([...links, link], next);
    } else {
      onLinksChange(
        links.map((l) => (l.id === draft.id ? { ...l, label: label.slice(0, MAX_LINK_LABEL), url } : l)),
        order
      );
    }
    setDraft(null);
    setDraftError(null);
  };

  const removeLink = (link: SidebarLink) => {
    if (!window.confirm(`Remove the link "${link.label}" from the sidebar?`)) return;
    onLinksChange(
      links.filter((l) => l.id !== link.id),
      order.filter((id) => id !== link.id)
    );
    if (draft?.id === link.id) setDraft(null);
  };

  const foldersIndex = order.indexOf('folders');

  return (
    <div>
      <ul className="soe-list">
        {order.map((id, index) => {
          const builtin = isBuiltinSidebarItem(id);
          const link = builtin ? undefined : linkOf(id);
          if (!builtin && !link) return null;
          const hideable = builtin ? SIDEBAR_ITEMS.find((item) => item.id === id)!.hideable : true;
          const visible = !hideable ? true : link ? link.visible : visibility[id] ?? false;
          const where = index < foldersIndex ? 'Top' : index > foldersIndex ? 'Bottom' : null;
          const showIndicator = dragOverId === id && draggedId !== id;
          const editing = !!link && draft?.id === link.id;
          return (
            <React.Fragment key={id}>
              {showIndicator && dragOverPos === 'before' && <li className="soe-drop-indicator" aria-hidden="true" />}
              <li
                className={`soe-row${draggedId === id ? ' soe-row-dragging' : ''}${visible ? '' : ' soe-row-hidden'}`}
                draggable={!editing}
                onDragStart={(e) => handleDragStart(e, id)}
                onDragOver={(e) => handleDragOver(e, id)}
                onDragLeave={(e) => handleDragLeave(e, id)}
                onDrop={(e) => handleDrop(e, id)}
                onDragEnd={resetDrag}
              >
                <span className="soe-handle" aria-hidden="true">⠿</span>
                <span className="soe-label-group">
                  <span className="soe-label">{labelOf(id)}</span>
                  {link && <span className="soe-url" title={link.url}>{link.url}</span>}
                </span>
                {where && <span className="soe-where">{where}</span>}
                {link && (
                  <span className="soe-actions">
                    <button type="button" className="soe-icon-btn" title="Edit link" aria-label={`Edit ${link.label}`} onClick={() => startEdit(link)}>
                      <Pen size={14} />
                    </button>
                    <button type="button" className="soe-icon-btn soe-icon-danger" title="Remove link" aria-label={`Remove ${link.label}`} onClick={() => removeLink(link)}>
                      <Trash size={14} />
                    </button>
                  </span>
                )}
                {hideable ? (
                  <label className="soe-toggle">
                    <input
                      type="checkbox"
                      checked={visible}
                      onChange={(e) =>
                        link
                          ? onLinksChange(
                              links.map((l) => (l.id === link.id ? { ...l, visible: e.target.checked } : l)),
                              order
                            )
                          : onVisibilityChange(id, e.target.checked)
                      }
                    />
                    <span>Show</span>
                  </label>
                ) : (
                  <span className="soe-fixed">Always visible</span>
                )}
              </li>
              {showIndicator && dragOverPos === 'after' && <li className="soe-drop-indicator" aria-hidden="true" />}
            </React.Fragment>
          );
        })}
      </ul>

      {draft ? (
        <div className="soe-form">
          <h4>{draft.id === null ? 'Add a link' : 'Edit link'}</h4>
          <input
            className="input-field"
            placeholder="Name (e.g. Freedcamp)"
            maxLength={MAX_LINK_LABEL}
            value={draft.label}
            autoFocus
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && saveDraft()}
          />
          <input
            className="input-field"
            placeholder="Address (e.g. https://freedcamp.com/dashboard)"
            value={draft.url}
            spellCheck={false}
            onChange={(e) => setDraft({ ...draft, url: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && saveDraft()}
          />
          {draftError && <p className="soe-form-error" role="alert">{draftError}</p>}
          <div className="soe-form-actions">
            <button type="button" className="btn-primary" onClick={saveDraft}>
              {draft.id === null ? 'Add link' : 'Update link'}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-secondary soe-add" onClick={startAdd}>
          + Add link
        </button>
      )}
    </div>
  );
}
