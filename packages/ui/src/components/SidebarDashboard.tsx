/**
 * SidebarDashboard Component - Dashboard section in sidebar
 */

import React from 'react';
import { ChartBar } from 'reicon-react';
import './SidebarDashboard.css';
import { useT } from '../i18n';

interface SidebarDashboardProps {
  onGoToDashboard?: () => void;
}

export default function SidebarDashboard({ onGoToDashboard }: SidebarDashboardProps) {
  const t = useT();
  return (
    <div className="sidebar-dashboard">
      <button className="sidebar-section-header-btn" onClick={onGoToDashboard}>
        <h3><ChartBar size={16} weight="Outline" /><span>{t('DASHBOARD')}</span></h3>
      </button>
    </div>
  );
}
