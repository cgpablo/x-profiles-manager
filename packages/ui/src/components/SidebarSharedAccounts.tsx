/**
 * SidebarSharedAccounts Component - Shared accounts section in sidebar
 */

import React from 'react';
import { Share } from 'reicon-react';
import './SidebarDashboard.css';
import { useT } from '../i18n';

interface SidebarSharedAccountsProps {
  onNavigate?: () => void;
}

export default function SidebarSharedAccounts({ onNavigate }: SidebarSharedAccountsProps) {
  const t = useT();
  return (
    <div className="sidebar-shared-accounts">
      <button className="sidebar-section-header-btn" onClick={onNavigate}>
        <h3><Share size={16} weight="Outline" /><span>{t('SHARED ACCOUNTS')}</span></h3>
      </button>
    </div>
  );
}
