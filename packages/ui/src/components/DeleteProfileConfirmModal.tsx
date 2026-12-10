/**
 * DeleteConfirmModal - In-app confirmation modal for deleting profiles or folders
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n';

interface DeleteConfirmModalProps {
  title: string;
  itemName: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function DeleteConfirmModal({
  title,
  itemName,
  onConfirm,
  onCancel,
}: DeleteConfirmModalProps) {
  const t = useT();
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') onConfirm();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onCancel, onConfirm]);

  return createPortal(
    <div className="delete-confirm-overlay" onClick={onCancel}>
      <div className="delete-confirm-modal" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <p>{t('Are you sure you want to delete')} <strong>{itemName}</strong>?</p>
        <p className="delete-confirm-warning">{t('This action cannot be undone.')}</p>
        <div className="delete-confirm-actions">
          <button className="delete-confirm-btn-cancel" onClick={onCancel}>{t('Cancel')}</button>
          <button className="delete-confirm-btn-danger" onClick={onConfirm}>{t('Delete')}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
