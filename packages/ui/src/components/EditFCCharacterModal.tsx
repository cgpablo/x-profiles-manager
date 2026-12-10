/**
 * EditFCCharacterModal - Edit faceclaim info for a profile
 */

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'reicon-react';
import type { BrowserProfile, FCCharacterInfo } from '@xpm/core';
import { usePlatformAPI } from '../hooks/usePlatformAPI';
import { useModalClose } from '../hooks/useModalClose';
import './EditFCCharacterModal.css';
import { useT } from '../i18n';

type Network = 'ig' | 'x' | 'tiktok';
const NETWORKS: Array<{ id: Network; label: string }> = [
  { id: 'ig', label: 'IG' },
  { id: 'x', label: 'X' },
  { id: 'tiktok', label: 'TikTok' },
];

interface EditFCCharacterModalProps {
  profile: BrowserProfile;
  onClose: () => void;
  onSaved: () => void;
}

export default function EditFCCharacterModal({ profile, onClose, onSaved }: EditFCCharacterModalProps) {
  const t = useT();
  const platformAPI = usePlatformAPI();
  const modalRef = useModalClose({ onClose });

  const [tags, setTags] = useState<Record<Network, string[]>>({
    ig: profile.fcInfo?.ig ?? [],
    x: profile.fcInfo?.x ?? [],
    tiktok: profile.fcInfo?.tiktok ?? [],
  });
  const [network, setNetwork] = useState<Network>('ig');
  const [handleInput, setHandleInput] = useState('');

  const [scLinks, setScLinks] = useState<Array<{ text: string; url: string }>>(
    profile.fcInfo?.sc ?? []
  );
  const [scText, setScText] = useState('');
  const [scUrl, setScUrl] = useState('');

  const [loading, setLoading] = useState(false);

  /* --- social handlers --- */
  const handleAddTag = () => {
    const h = handleInput.trim();
    if (h && !tags[network].includes(h)) {
      setTags({ ...tags, [network]: [...tags[network], h] });
      setHandleInput('');
    }
  };
  const handleRemoveTag = (n: Network, tag: string) =>
    setTags({ ...tags, [n]: tags[n].filter((x) => x !== tag) });

  /* --- others (sc) handlers --- */
  const handleAddLink = () => {
    const text = scText.trim();
    const url = scUrl.trim();
    if (text && url) {
      setScLinks([...scLinks, { text, url }]);
      setScText('');
      setScUrl('');
    }
  };
  const handleRemoveLink = (i: number) => setScLinks(scLinks.filter((_, idx) => idx !== i));

  /* --- save --- */
  const handleSave = async () => {
    setLoading(true);
    try {
      const fcInfo: FCCharacterInfo = {
        ig: tags.ig.length > 0 ? tags.ig : undefined,
        x: tags.x.length > 0 ? tags.x : undefined,
        tiktok: tags.tiktok.length > 0 ? tags.tiktok : undefined,
        sc: scLinks.length > 0 ? scLinks : undefined,
      };
      await platformAPI.profiles.update(profile.id, { fcInfo } as any);
      onSaved();
    } catch (err) {
      console.error('Error saving FC info:', err);
    } finally {
      setLoading(false);
    }
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div className="modal-overlay" onClick={stop} onContextMenu={stop} onMouseDown={stop} onDragStart={stop}>
      <div className="modal-content fc-modal" ref={modalRef}>
        {/* Header */}
        <div className="modal-header">
          <h2>{t('Add Faceclaim Info to')} <span style={{ color: 'var(--primary)' }}>{profile.name}</span></h2>
          <button className="modal-close" onClick={onClose}><X size={14} weight="Outline" /></button>
        </div>

        <div className="modal-form fc-modal-form">
          {/* social handles: network selector + handle */}
          <div className="fc-field-group">
            <label className="fc-field-label">{t('social')}</label>
            <div className="fc-input-row">
              <select
                className="fc-input fc-network-select"
                value={network}
                onChange={(e) => setNetwork(e.target.value as Network)}
                disabled={loading}
              >
                {NETWORKS.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
              </select>
              <input
                type="text"
                className="fc-input"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddTag(); } }}
                placeholder={t('Add {network} handle...', { network: NETWORKS.find((n) => n.id === network)!.label })}
                disabled={loading}
              />
              <button
                type="button"
                className="btn-fc-add"
                onClick={handleAddTag}
                disabled={!handleInput.trim() || loading}
              >
                {t('Add')}
              </button>
            </div>
            <div className="fc-tags-list">
              {NETWORKS.every((n) => tags[n.id].length === 0) && <span className="fc-hint">{t('No tags yet')}</span>}
              {NETWORKS.map((n) => tags[n.id].map((tag) => (
                <span key={`${n.id}:${tag}`} className="fc-tag-chip">
                  <span className="fc-tag-network">{n.label}</span>
                  {tag}
                  <button
                    type="button"
                    className="btn-fc-remove"
                    onClick={() => handleRemoveTag(n.id, tag)}
                    aria-label={t('Remove {tag}', { tag })}
                  >
                    <X size={14} weight="Outline" />
                  </button>
                </span>
              )))}
            </div>
          </div>

          {/* others (formerly sc) section */}
          <div className="fc-field-group">
            <label className="fc-field-label">{t('others')}</label>
            <div className="fc-input-row fc-input-row-sc">
              <input
                type="text"
                className="fc-input"
                value={scText}
                onChange={(e) => setScText(e.target.value)}
                placeholder={t('Label...')}
                disabled={loading}
              />
              <input
                type="text"
                className="fc-input"
                value={scUrl}
                onChange={(e) => setScUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddLink(); } }}
                placeholder={t('Link (URL)...')}
                disabled={loading}
              />
              <button
                type="button"
                className="btn-fc-add"
                onClick={handleAddLink}
                disabled={!scText.trim() || !scUrl.trim() || loading}
              >
                {t('Add')}
              </button>
            </div>
            <div className="fc-links-list">
              {scLinks.length === 0 && <span className="fc-hint">{t('No links yet')}</span>}
              {scLinks.map((item, i) => (
                <div key={i} className="fc-link-row">
                  <span className="fc-link-text">{item.text}</span>
                  <span className="fc-link-sep">→</span>
                  <button
                    type="button"
                    className="fc-link-url btn-link"
                    onClick={() => window.open(item.url, '_blank')}
                  >
                    {item.url}
                  </button>
                  <button
                    type="button"
                    className="btn-fc-remove"
                    onClick={() => handleRemoveLink(i)}
                    aria-label={t('Remove link')}
                  >
                    <X size={14} weight="Outline" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={loading}>
              {t('Cancel')}
            </button>
            <button type="button" className="btn-primary" onClick={handleSave} disabled={loading}>
              {loading ? t('Saving...') : t('Save')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
