import { createContext } from 'react';
import type { SidebarLink } from '@xpm/core';
import { DEFAULT_SIDEBAR_ORDER, type SidebarItemId } from './sidebarLayout';

/** Navegación disponible para cualquier componente sin pasarla por props (p. ej. el Sidebar). */
export interface NavigationContextValue {
  goToPostHelper: () => void;
  goToSharedAccounts: () => void;
}

export const NavigationContext = createContext<NavigationContextValue>({ goToPostHelper: () => {}, goToSharedAccounts: () => {} });

/** Orden guardado de la barra lateral y visibilidad de Post Helper (el resto de visibilidades llegan por props). */
export interface SidebarLayoutContextValue {
  order: SidebarItemId[];
  showPostHelper: boolean;
  showSharedAccounts: boolean;
  showExternalLinks: boolean;
  externalLinksCollapsed: boolean;
  toggleExternalLinksCollapsed: () => void;
  /** Enlaces de la barra lateral (los ocultos también vienen: se filtran al pintar) */
  links: SidebarLink[];
}

export const SidebarLayoutContext = createContext<SidebarLayoutContextValue>({
  order: DEFAULT_SIDEBAR_ORDER,
  showPostHelper: true,
  showSharedAccounts: true,
  showExternalLinks: true,
  externalLinksCollapsed: false,
  toggleExternalLinksCollapsed: () => {},
  links: [],
});
