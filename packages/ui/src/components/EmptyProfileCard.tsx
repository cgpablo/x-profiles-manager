/**
 * EmptyProfileCard Component - Card to add new profile
 */

import React from 'react';
import { useT } from '../i18n';
import './EmptyProfileCard.css';

interface EmptyProfileCardProps {
  onCreateProfile: () => void;
}

export default function EmptyProfileCard({ onCreateProfile }: EmptyProfileCardProps) {
  const t = useT();
  return (
    <button
      className="empty-profile-card"
      onClick={onCreateProfile}
      aria-label={t('Create new profile')}
    >
      <div className="empty-card-content">
        <div className="empty-card-icon">+</div>
        <p className="empty-card-text">{t('Add Profile')}</p>
      </div>
    </button>
  );
}
