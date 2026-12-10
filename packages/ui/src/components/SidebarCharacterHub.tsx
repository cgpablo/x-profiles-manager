/**
 * SidebarCharacterHub Component - Character Hub section in sidebar
 */

import React from 'react';
import { Bookmarks } from 'reicon-react';
import './SidebarDashboard.css';
import { useT } from '../i18n';

interface SidebarCharacterHubProps {
  onNavigate?: () => void;
}

export default function SidebarCharacterHub({ onNavigate }: SidebarCharacterHubProps) {
  const t = useT();
  return (
    <div className="sidebar-character-hub">
      <button className="sidebar-section-header-btn" onClick={onNavigate}>
        <h3><Bookmarks size={16} weight="Outline" /><span>{t('CHARACTER HUB')}</span></h3>
      </button>
    </div>
  );
}
