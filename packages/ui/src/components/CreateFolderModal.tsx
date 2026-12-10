/**
 * CreateFolderModal Component - Modal para crear nuevas carpetas
 */

import React, { useState } from 'react';
import { usePlatformAPI } from '../hooks/usePlatformAPI';
import { useModalClose } from '../hooks/useModalClose';
import ColorPicker from './ColorPicker';
import './CreateFolderModal.css';
import { useT } from '../i18n';

const DEFAULT_FOLDER_COLOR = '#3b82f6';

interface CreateFolderModalProps {
  onClose: () => void;
  onCreated: () => void;
}

export default function CreateFolderModal({ onClose, onCreated }: CreateFolderModalProps) {
  const t = useT();
  const platformAPI = usePlatformAPI();
  const [name, setName] = useState('');
  const [selectedColor, setSelectedColor] = useState(DEFAULT_FOLDER_COLOR);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const modalRef = useModalClose({ onClose });

  const handleCreate = async (e?: React.FormEvent | React.KeyboardEvent) => {
    if (e) {
      e.preventDefault();
    }
    
    if (!name.trim()) {
      setError(t('Folder name is required'));
      return;
    }

    setLoading(true);
    setError('');

    try {
      await platformAPI.folders.create(name, selectedColor, '📁');
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to create folder'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => onClose()}>
      <div className="modal-content create-folder-modal" ref={modalRef} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{t('Create New Folder')}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>

        <form onSubmit={handleCreate}>
          <div className="modal-body">
            {error && <div className="error-message">{error}</div>}

            <div className="form-group">
              <label htmlFor="folder-name">{t('Folder Name')}</label>
              <input
                id="folder-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !loading && handleCreate(e)}
                placeholder={t('e.g., Work, Personal, Projects')}
                className="form-input"
                autoFocus
                disabled={loading}
              />
            </div>

            <div className="form-group">
              <label>{t('Color')}</label>
              <ColorPicker value={selectedColor} onChange={setSelectedColor} disabled={loading} />
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
              {t('Cancel')}
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={loading || !name.trim()}
            >
              {loading ? t('Creating...') : t('Create Folder')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
