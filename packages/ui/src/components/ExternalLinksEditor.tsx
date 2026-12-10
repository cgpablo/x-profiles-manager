/**
 * ExternalLinksEditor - Alta, edición, borrado y visibilidad de los enlaces externos que se muestran en la sección
 * "External links" de la barra lateral.
 */

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { MAX_LINK_LABEL, normalizeLinkUrl } from '@xpm/core';
import type { SidebarLink } from '@xpm/core';
import { Pen, Trash } from 'reicon-react';
import { useT } from '../i18n';
import './SidebarOrderEditor.css';

interface ExternalLinksEditorProps {
  links: SidebarLink[];
  onLinksChange: (links: SidebarLink[]) => void;
  /** Si se indica, el botón "Add link" se pinta en este elemento (el pie del modal). */
  addButtonHost?: HTMLElement | null;
}

interface LinkDraft {
  /** `null` = enlace nuevo */
  id: string | null;
  label: string;
  url: string;
}

export default function ExternalLinksEditor({ links, onLinksChange, addButtonHost }: ExternalLinksEditorProps) {
  const t = useT();
  const [draft, setDraft] = useState<LinkDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragOverPos, setDragOverPos] = useState<'before' | 'after' | null>(null);

  const resetDrag = () => {
    setDraggedId(null);
    setDragOverId(null);
    setDragOverPos(null);
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    if (!draggedId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedId === id) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setDragOverId(id);
    setDragOverPos(e.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const source = links.find((l) => l.id === draggedId);
    if (source && source.id !== targetId) {
      const next = links.filter((l) => l.id !== source.id);
      const at = next.findIndex((l) => l.id === targetId);
      next.splice(dragOverPos === 'after' ? at + 1 : at, 0, source);
      onLinksChange(next);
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
    const label = draft.label.trim().slice(0, MAX_LINK_LABEL);
    const url = normalizeLinkUrl(draft.url);
    if (!label) return setDraftError(t('Give the link a name.'));
    if (!url) return setDraftError(t('That is not a valid web address (http or https).'));

    if (draft.id === null) {
      onLinksChange([...links, { id: crypto.randomUUID(), label, url, visible: true }]);
    } else {
      onLinksChange(links.map((l) => (l.id === draft.id ? { ...l, label, url } : l)));
    }
    setDraft(null);
    setDraftError(null);
  };

  const removeLink = (link: SidebarLink) => {
    if (!window.confirm(t('Remove the link "{name}" from the sidebar?', { name: link.label }))) return;
    onLinksChange(links.filter((l) => l.id !== link.id));
    if (draft?.id === link.id) setDraft(null);
  };

  return (
    <div>
      {links.length > 0 && (
        <ul className="soe-list">
          {links.map((link) => {
            const showIndicator = dragOverId === link.id && draggedId !== link.id;
            return (
            <React.Fragment key={link.id}>
            {showIndicator && dragOverPos === 'before' && <li className="soe-drop-indicator" aria-hidden="true" />}
            <li
              className={`soe-row${draggedId === link.id ? ' soe-row-dragging' : ''}${link.visible ? '' : ' soe-row-hidden'}`}
              draggable
              onDragStart={(e) => { setDraggedId(link.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', link.id); }}
              onDragOver={(e) => handleDragOver(e, link.id)}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverId((prev) => (prev === link.id ? null : prev)); }}
              onDrop={(e) => handleDrop(e, link.id)}
              onDragEnd={resetDrag}
            >
              <span className="soe-handle" aria-hidden="true">⠿</span>
              <span className="soe-label-group">
                <span className="soe-label">{link.label}</span>
                <span className="soe-url" title={link.url}>{link.url}</span>
              </span>
              <span className="soe-actions">
                <button type="button" className="soe-icon-btn" title={t('Edit link')} aria-label={t('Edit {name}', { name: link.label })} onClick={() => startEdit(link)}>
                  <Pen size={14} />
                </button>
                <button type="button" className="soe-icon-btn soe-icon-danger" title={t('Remove link')} aria-label={t('Remove {name}', { name: link.label })} onClick={() => removeLink(link)}>
                  <Trash size={14} />
                </button>
              </span>
              <label className="soe-toggle">
                <input
                  type="checkbox"
                  checked={link.visible}
                  onChange={(e) => onLinksChange(links.map((l) => (l.id === link.id ? { ...l, visible: e.target.checked } : l)))}
                />
                <span>{t('Show')}</span>
              </label>
            </li>
            {showIndicator && dragOverPos === 'after' && <li className="soe-drop-indicator" aria-hidden="true" />}
            </React.Fragment>
            );
          })}
        </ul>
      )}

      {draft ? (
        <div className="soe-form">
          <h4>{draft.id === null ? t('Add a link') : t('Edit link')}</h4>
          <input
            className="input-field"
            placeholder={t('Name (e.g. Team wiki)')}
            maxLength={MAX_LINK_LABEL}
            value={draft.label}
            autoFocus
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && saveDraft()}
          />
          <input
            className="input-field"
            placeholder={t('Address (e.g. https://example.com/page)')}
            value={draft.url}
            spellCheck={false}
            onChange={(e) => setDraft({ ...draft, url: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && saveDraft()}
          />
          {draftError && <p className="soe-form-error" role="alert">{draftError}</p>}
          <div className="soe-form-actions">
            <button type="button" className="btn-primary" onClick={saveDraft}>
              {draft.id === null ? t('Add link') : t('Update link')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>{t('Cancel')}</button>
          </div>
        </div>
      ) : (
        addButtonHost
          ? createPortal(<button type="button" className="btn-secondary" onClick={startAdd}>{t('+ Add link')}</button>, addButtonHost)
          : (
            <button type="button" className="btn-secondary soe-add" onClick={startAdd}>{t('+ Add link')}</button>
          )
      )}
    </div>
  );
}
