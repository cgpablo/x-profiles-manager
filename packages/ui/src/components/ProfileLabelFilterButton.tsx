/**
 * ProfileLabelFilterButton - Botón de la cabecera que permite elegir qué etiquetas de perfil se muestran
 */

import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tag } from 'reicon-react';
import type { ProfileLabel } from '@xpm/core';
import { LABEL_FACE, PROFILE_LABELS, ProfileLabelFilterContext, labelOf } from '../profileLabels';
import { useT } from '../i18n';
import './ProfileLabel.css';

interface ProfileLabelFilterButtonProps {
  /** Para mostrar cuántos perfiles hay con cada etiqueta */
  profiles: Array<{ label?: ProfileLabel }>;
  /** Carpeta (o vista) a la que se aplica el filtro */
  scope: string;
}

export default function ProfileLabelFilterButton({ profiles, scope }: ProfileLabelFilterButtonProps) {
  const t = useT();
  const { labelsFor, setLabelsFor } = useContext(ProfileLabelFilterContext);
  const visibleLabels = labelsFor(scope);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  // El menú va en un portal (fuera de la cabecera, que recorta su contenido): se coloca bajo el botón
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) setPos({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggle = (label: ProfileLabel) => {
    const next = new Set(visibleLabels);
    if (next.has(label)) next.delete(label);
    else next.add(label);
    setLabelsFor(scope, next);
  };

  // Resaltado cuando el filtro se sale de lo habitual (solo activos)
  const customized = !(visibleLabels.size === 1 && visibleLabels.has('active'));

  return (
    <div className="plf-root" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`panel-header-btn${customized || open ? ' active' : ''}`}
        onClick={() => setOpen((value) => !value)}
        title={t('Choose which labels are shown (profiles and folders)')}
        aria-haspopup="true"
        aria-expanded={open}
      >
        <Tag size={14} weight="Outline" />
      </button>
      {open && pos && createPortal(
        <div className="plf-menu" role="menu" ref={menuRef} style={{ top: pos.top, right: pos.right }}>
          <div className="plf-title">{t('Show profiles & folders')}</div>
          {PROFILE_LABELS.map(({ id, name }) => (
            <label key={id} className="plf-option">
              <input type="checkbox" checked={visibleLabels.has(id)} onChange={() => toggle(id)} />
              <span className="plf-option-face">{LABEL_FACE[id]}</span>
              <span className="plf-option-name">{t(name)}</span>
              <span className={`plf-option-count${visibleLabels.has(id) ? ' plf-option-count-on' : ''}`}>
                {profiles.filter((p) => labelOf(p) === id).length}
              </span>
            </label>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}
