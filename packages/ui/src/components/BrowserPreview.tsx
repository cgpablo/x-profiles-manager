/**
 * BrowserPreview Component - Ventana embebida del navegador
 */

import React, { useState, useEffect } from 'react';
import { Globe, X, Check, Information } from 'reicon-react';
import type { BrowserProfile } from '@xpm/core';
import { useT } from '../i18n';
import './BrowserPreview.css';

interface BrowserPreviewProps {
  profile: BrowserProfile | null;
  onClose: () => void;
  isActive?: boolean;
}

export default function BrowserPreview({ profile, onClose, isActive }: BrowserPreviewProps) {
  const t = useT();
  const [showInstructions, setShowInstructions] = useState(true);

  useEffect(() => {
    // Hide instructions after 5 seconds if profile is active
    if (isActive) {
      const timer = setTimeout(() => setShowInstructions(false), 5000);
      return () => clearTimeout(timer);
    } else {
      setShowInstructions(true);
    }
  }, [isActive]);

  if (!profile) {
    return (
      <div className="browser-preview empty">
        <div className="empty-state">
          <div className="empty-icon"><Globe size={14} weight="Outline" /></div>
          <h3>{t('No profile selected')}</h3>
          <p>{t('Click on a profile card to view its details')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="browser-preview">
      <div className="browser-header">
        <div className="browser-info">
          {profile.imagePath ? (
            <img 
              src={`file://${profile.imagePath}`} 
              alt={profile.name} 
              className="profile-thumb"
            />
          ) : (
            <div className="profile-thumb-placeholder">{profile.name.charAt(0).toUpperCase()}</div>
          )}
          <span className="profile-name">{profile.name}</span>
          {profile.xAccount && (
            <span className="profile-account">@{profile.xAccount}</span>
          )}
        </div>
        <button className="browser-close" onClick={onClose} title={t('Close preview')}>
          <X size={14} weight="Outline" />
        </button>
      </div>
      <div className="browser-content">
        {isActive ? (
          <div className="active-status">
            {showInstructions && (
              <div className="instructions-box">
                <div className="status-icon"><Check size={10} weight="Outline" /></div>
                <h2>{t('Browser is Running')}</h2>
                <p>{t('Profile')} <strong>{profile.name}</strong> {t('is now active and running.')}</p>
                {profile.xAccount && (
                  <p className="account-info">{t('X Account:')} <strong>@{profile.xAccount}</strong></p>
                )}
                <div className="action-buttons">
                  <button 
                    className="btn-focus-chrome"
                    onClick={() => {
                      (window as any).platformAPI?.launcher?.focusWindow?.(profile.id);
                    }}
                  >
                    {t('Focus Browser Window')}
                  </button>
                  <button 
                    className="btn-close-profile"
                    onClick={() => {
                      (window as any).platformAPI?.launcher?.close?.(profile.id);
                      onClose();
                    }}
                  >
                    {t('Close Profile')}
                  </button>
                </div>
              </div>
            )}
            {!showInstructions && (
              <div className="minimal-status">
                <div className="status-dot active" />
                <span>{t('{name} is running', { name: profile.name })}</span>
                <button 
                  className="btn-instructions-toggle"
                  onClick={() => setShowInstructions(true)}
                  title={t('Show instructions')}
                >
                  <Information size={14} weight="Outline" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="inactive-info">
            <div className="status-icon">○</div>
            <h2>{t('Profile Not Running')}</h2>
            <p>{t('Click the Launch button on the profile card to start the browser with this profile.')}</p>
            <div className="profile-details">
              <div className="detail-row">
                <span className="detail-label">{t('Profile ID:')}</span>
                <span className="detail-value">{profile.id}</span>
              </div>
              {profile.xAccount && (
               <div className="detail-row">
                 <span className="detail-label">{t('X Account:')}</span>
                 <span className="detail-value">@{profile.xAccount}</span>
               </div>
               )}
             </div>
           </div>
        )}
      </div>
    </div>
  );
}
