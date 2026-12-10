/**
 * SidebarExternalLinks - Sección "External links" de la barra lateral: lista de enlaces que abren una dirección web
 */

import React from 'react';
import { Globe2, Link } from 'reicon-react';
import type { SidebarLink } from '@xpm/core';
import { useT } from '../i18n';
import { getPlatformAPI } from '../platform';
import './SidebarDashboard.css';
import './SidebarExternalLinks.css';

interface SidebarExternalLinksProps {
  links: SidebarLink[];
  collapsed: boolean;
  onToggle: () => void;
}

export default function SidebarExternalLinks({ links, collapsed, onToggle }: SidebarExternalLinksProps) {
  const t = useT();

  if (collapsed) {
    return (
      <div className="sidebar-external-links-collapsed">
        <button className="sidebar-section-header-btn" onClick={onToggle} title={t('Expand')}>
          <h3><Globe2 size={16} weight="Outline" /><span>{t('EXTERNAL LINKS')}</span></h3>
        </button>
      </div>
    );
  }
  return (
    <div className="sidebar-external-links">
      <button className="sidebar-external-links-header" onClick={onToggle} title={t('Collapse')}>
        <h3><span><Globe2 size={14} weight="Outline" /></span><span>{t('EXTERNAL LINKS')}</span></h3>
      </button>
      <nav className="sidebar-external-links-list">
        {links.map((link) => (
          <div key={link.id} className="external-link-wrapper">
            <button
              className="external-link-item"
              title={link.url}
              onClick={() => void getPlatformAPI().shell.openExternal(link.url)}
            >
              <span className="external-link-icon"><Link size={14} weight="Outline" /></span>
              <span className="external-link-name">{link.label}</span>
            </button>
          </div>
        ))}
      </nav>
    </div>
  );
}
