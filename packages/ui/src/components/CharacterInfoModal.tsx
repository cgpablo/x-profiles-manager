/**
 * CharacterInfoModal - Read-only view of a profile's Character Hub data
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BrowserProfile } from '@xpm/core';
import EditFCCharacterModal from './EditFCCharacterModal';
import { usePlatformAPI } from '../hooks/usePlatformAPI';
import { notifyLocalDataChanged } from '../dataEvents';
import './CharacterInfoModal.css';
import './CharacterHub.css';
import { useT } from '../i18n';

interface CharacterInfoModalProps {
  profile: BrowserProfile;
  onClose: () => void;
}

export default function CharacterInfoModal({ profile: initialProfile, onClose }: CharacterInfoModalProps) {
  const t = useT();
  const platformAPI = usePlatformAPI();
  const [profile, setProfile] = useState(initialProfile);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (editing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, editing]);

  const handleSaved = async () => {
    try {
      const all = await platformAPI.profiles.getAll();
      const fresh = all.find((p) => p.id === profile.id);
      if (fresh) setProfile(fresh);
    } catch (e) {
      console.error(e);
    }
    notifyLocalDataChanged();
    setEditing(false);
  };

  if (editing) {
    return <EditFCCharacterModal profile={profile} onClose={() => setEditing(false)} onSaved={handleSaved} />;
  }

  const fcInfo = profile.fcInfo;
  const hasIg = (fcInfo?.ig?.length ?? 0) > 0;
  const hasX  = (fcInfo?.x?.length ?? 0) > 0;
  const hasTt = (fcInfo?.tiktok?.length ?? 0) > 0;
  const hasSc = (fcInfo?.sc?.length ?? 0) > 0;
  const hasAny = hasIg || hasX || hasTt || hasSc;

  const openExternal = (url: string) => window.open(url, '_blank');

  return createPortal(
    <div className="char-info-overlay" onClick={onClose}>
      <div className="char-info-modal" onClick={(e) => e.stopPropagation()}>

        <div className="char-info-header">
          <h3 className="char-info-title">{t('{name} INFO', { name: profile.name.toUpperCase() })}</h3>
          <div className="char-info-toolbar">
            {!profile.sharedFrom && (
              <button className="char-info-add-btn" onClick={() => setEditing(true)}>
                {t('+ Add sources')}
              </button>
            )}
            <button className="char-info-close-btn" onClick={onClose} aria-label={t('Close')}>×</button>
          </div>
        </div>

        <div className="char-info-body">
          {!hasAny && (
            <p className="ch-fc-empty char-info-empty-msg">{t('No character info registered for this profile.')}</p>
          )}

          {hasAny && (
            <div className="ch-fc-info">
              {hasIg && (
                <div className="ch-fc-row">
                  <span className="ch-fc-label">ig</span>
                  <div className="ch-fc-tags">
                    {fcInfo!.ig!.map((tag, i) => (
                      <button
                        key={i}
                        className="ch-fc-tag ch-fc-tag-link"
                        onClick={() => openExternal(`https://www.instagram.com/${tag}/`)}
                        title={t('Open @{tag} on Instagram', { tag })}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {hasX && (
                <div className="ch-fc-row">
                  <span className="ch-fc-label">x</span>
                  <div className="ch-fc-tags">
                    {fcInfo!.x!.map((tag, i) => (
                      <button
                        key={i}
                        className="ch-fc-tag ch-fc-tag-link"
                        onClick={() => openExternal(`https://x.com/${tag}`)}
                        title={t('Open @{tag} on X', { tag })}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {hasTt && (
                <div className="ch-fc-row">
                  <span className="ch-fc-label">tiktok</span>
                  <div className="ch-fc-tags">
                    {fcInfo!.tiktok!.map((tag, i) => (
                      <button
                        key={i}
                        className="ch-fc-tag ch-fc-tag-link"
                        onClick={() => openExternal(`https://www.tiktok.com/@${tag.replace(/^@/, '')}`)}
                        title={t('Open @{tag} on TikTok', { tag })}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {hasSc && (
                <div className="ch-fc-row">
                  <span className="ch-fc-label">{t('others')}</span>
                  <div className="ch-fc-links">
                    {fcInfo!.sc!.map((item, i) => (
                      <button
                        key={i}
                        className="ch-fc-tag ch-fc-tag-link"
                        onClick={() => openExternal(item.url)}
                        title={item.url}
                      >
                        {item.text}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

      </div>
    </div>,
    document.body
  );
}
