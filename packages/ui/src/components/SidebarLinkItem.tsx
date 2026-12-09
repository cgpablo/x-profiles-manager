/**
 * SidebarLinkItem - Elemento de la barra lateral que abre una dirección web (p. ej. Freedcamp)
 */

import React from 'react';
import { Globe2 } from 'reicon-react';
import type { SidebarLink } from '@xpm/core';
import { getPlatformAPI } from '../platform';
import './SidebarDashboard.css';

interface SidebarLinkItemProps {
  link: SidebarLink;
}

export default function SidebarLinkItem({ link }: SidebarLinkItemProps) {
  const handleClick = () => {
    void getPlatformAPI().shell.openExternal(link.url);
  };

  return (
    <div className="sidebar-link">
      <button className="sidebar-section-header-btn" onClick={handleClick} title={link.url}>
        <h3><Globe2 size={16} weight="Outline" /> {link.label.toUpperCase()}</h3>
      </button>
    </div>
  );
}
