/**
 * SidebarPasswordManager Component - Password Manager section in sidebar
 */

import React from 'react';
import { LockKeyhole } from 'reicon-react';
import './SidebarDashboard.css';
import { useT } from '../i18n';

interface SidebarPasswordManagerProps {
  onNavigate?: () => void;
}

export default function SidebarPasswordManager({ onNavigate }: SidebarPasswordManagerProps) {
  const t = useT();
  return (
    <div className="sidebar-password-manager">
      <button className="sidebar-section-header-btn" onClick={onNavigate}>
        <h3><LockKeyhole size={16} weight="Outline" /><span>{t('PASSWORD MANAGER')}</span></h3>
      </button>
    </div>
  );
}
