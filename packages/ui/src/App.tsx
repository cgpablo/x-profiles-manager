/**
 * Main App Component
 */

import AccountMenu from './components/AccountMenu';
import UpdateBanner from './components/UpdateBanner';
import { DATA_SYNCED_EVENT } from './auth/AuthContext';
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { getPlatformAPI } from './platform';
import { Star, SearchNormal, X, Undo, Floppy, Check, Eye, ChevronDown } from 'reicon-react';
import { getSidebarLinks } from '@xpm/core';
import type { BrowserProfile, ProfileFolder, SidebarLink } from '@xpm/core';
import { usePlatformAPI, useCapabilities } from './hooks/usePlatformAPI';
import { useMediaQuery } from './hooks/useMediaQuery';
import KeyboardDismissButton from './components/KeyboardDismissButton';
import { onShowProfileOnly } from './profileFocus';
import Dashboard from './components/Dashboard';
import Folders from './components/Folders';
import Settings from './components/Settings';
import CharacterHub from './components/CharacterHub';
import PasswordManagerView from './components/PasswordManagerView';
import MailManagerView from './components/MailManagerView';
import SharedAccountsView from './components/SharedAccountsView';
import PostHelperView from './components/PostHelperView';
import { setLanguage, useT } from './i18n';
import { NavigationContext, SidebarLayoutContext } from './navigation';
import { DEFAULT_VISIBLE_LABELS, ProfileLabelFilterContext } from './profileLabels';
import type { ProfileLabel } from '@xpm/core';
import { DEFAULT_SIDEBAR_ORDER, normalizeSidebarOrder, type SidebarItemId } from './sidebarLayout';
import Tooltip from './components/Tooltip';
import { applyTheme } from './theme';
import './App.css';
import { SHARED_GROUP, UNFILED_GROUPS } from './folderGroups';

type View = 'dashboard' | 'folders' | 'settings' | 'character-hub' | 'password-manager' | 'mail-manager' | 'shared-accounts' | 'post-helper';

function App() {
  const t = useT();
  const platformAPI = usePlatformAPI();
  const [view, setView] = useState<View>('dashboard');
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [folders, setFolders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [expandedOthers, setExpandedOthers] = useState(true);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null | 'ungrouped' | '__online__' | '__search__' | '__starred__'>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyProfileId, setOnlyProfileId] = useState<string | null>(null);
  const [searchActive, setSearchActive] = useState(false);
  const [symbolCopied, setSymbolCopied] = useState(false);
  const [symbolCount, setSymbolCount] = useState(1);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === '1');
  // Móvil (en vertical, o apaisado con poca altura): la barra lateral es un cajón que se abre sobre el contenido
  const narrow = useMediaQuery('(max-width: 760px), (pointer: coarse) and (max-height: 600px)');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarHidden = narrow ? !drawerOpen : sidebarCollapsed;
  // Móvil: las acciones rápidas (buscador y botones) se pueden plegar para ganar sitio; se recuerda la elección
  const [quickOpen, setQuickOpen] = useState(() => localStorage.getItem('quickActionsOpen') !== '0');
  const toggleQuick = () =>
    setQuickOpen((open) => {
      localStorage.setItem('quickActionsOpen', open ? '0' : '1');
      return !open;
    });
  // Gestos en móvil: desliza a la izquierda para cerrar el cajón; a la derecha (desde la zona izquierda) para abrirlo
  useEffect(() => {
    if (!narrow) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      tracking = e.touches.length === 1;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = Math.abs(t.clientY - startY);
      // Solo cuenta un gesto claramente horizontal y largo: no interfiere con el scroll vertical
      if (Math.abs(dx) < 60 || Math.abs(dx) < dy * 2) return;
      tracking = false;
      if (dx < 0 && drawerOpen) setDrawerOpen(false);
      // Se abre deslizando a la derecha desde la parte izquierda de la pantalla (el borde exacto lo suele quitar el gesto "atrás" del sistema)
      else if (dx > 0 && !drawerOpen && startX < window.innerWidth * 0.4) setDrawerOpen(true);
    };
    const onEnd = () => {
      tracking = false;
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, [narrow, drawerOpen]);

  // Al elegir algo (vista, carpeta, búsqueda) el cajón se cierra para ver el resultado
  useEffect(() => {
    setDrawerOpen(false);
  }, [view, selectedFolderId, searchActive]);
  const toggleSidebar = () =>
    narrow ? setDrawerOpen((open) => !open) : setSidebarCollapsed((collapsed) => {
      localStorage.setItem('sidebarCollapsed', collapsed ? '0' : '1');
      return !collapsed;
    });
  const searchInputRef = useRef<HTMLInputElement>(null);
  // true solo mientras la tecla global enfoca el buscador (el onFocus se ejecuta dentro de esa llamada)
  const selectedByShortcutRef = useRef(false);


  // Order state — no initialization guard: every drag immediately shows the 💾 button
  const pendingOrderRef = useRef<{
    profiles: Map<string | 'ungrouped', BrowserProfile[]>;
    folders: ProfileFolder[];
  } | null>(null);
  // Save the original order state for undo functionality
  const originalOrderRef = useRef<{
    profiles: BrowserProfile[];
    folders: ProfileFolder[];
  } | null>(null);
  const [hasPendingOrder, setHasPendingOrder] = useState(false);
  const [orderSavedMessage, setOrderSavedMessage] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupOperation, setBackupOperation] = useState<'export' | 'import' | null>(null);
  const [dashboardKey, setDashboardKey] = useState(0); // Force Dashboard remount on undo
  const [showPasswordManager, setShowPasswordManager] = useState(false);
  const [showMailManager, setShowMailManager] = useState(false);
  const [showCharacterHub, setShowCharacterHub] = useState(false);
  const [showDashboard, setShowDashboard] = useState(true);
  const [showPostHelper, setShowPostHelper] = useState(true);
  const [showSharedAccounts, setShowSharedAccounts] = useState(true);
  const [showExternalLinks, setShowExternalLinks] = useState(true);
  const [externalLinksCollapsed, setExternalLinksCollapsed] = useState(() => localStorage.getItem('externalLinksCollapsed') === '1');
  const toggleExternalLinksCollapsed = () => {
    const next = !externalLinksCollapsed;
    localStorage.setItem('externalLinksCollapsed', next ? '1' : '0');
    setExternalLinksCollapsed(next);
  };
  // Etiquetas de perfil que se muestran (los inactivos se ocultan por defecto); se recuerda entre sesiones
  // El filtro es por carpeta: mapa carpeta -> etiquetas visibles
  // Se guarda en los ajustes de la cuenta (platformPreferences.labelFilters) para que se sincronice entre dispositivos
  const labelsSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const [labelsByScope, setLabelsByScope] = useState<Record<string, ProfileLabel[]>>({});
  const labelSets = useMemo(
    () => new Map(Object.entries(labelsByScope).map(([k, v]) => [k, new Set(v.filter((l): l is ProfileLabel => l === 'active' || l === 'inactive'))] as const)),
    [labelsByScope]
  );
  const defaultLabelSet = useMemo<ReadonlySet<ProfileLabel>>(() => new Set(DEFAULT_VISIBLE_LABELS), []);
  const labelsFor = useCallback((scope: string): ReadonlySet<ProfileLabel> => labelSets.get(scope) ?? defaultLabelSet, [labelSets, defaultLabelSet]);
  const setLabelsFor = useCallback((scope: string, labels: ReadonlySet<ProfileLabel>) => {
    setLabelsByScope((prev) => ({ ...prev, [scope]: [...labels] }));
    labelsSaveQueue.current = labelsSaveQueue.current.then(async () => {
      try {
        const current = await platformAPI.settings.get();
        const labelFilters = { ...current.platformPreferences?.labelFilters, [scope]: [...labels] };
        await platformAPI.settings.update({ platformPreferences: { ...current.platformPreferences, labelFilters } });
      } catch (error) {
        console.error('Error saving label filter:', error);
      }
    });
  }, [platformAPI]);
  const labelFilter = useMemo(() => ({ labelsFor, setLabelsFor }), [labelsFor, setLabelsFor]);
  const [sidebarOrder, setSidebarOrder] = useState<SidebarItemId[]>(DEFAULT_SIDEBAR_ORDER);
  const [sidebarLinks, setSidebarLinks] = useState<SidebarLink[]>([]);
  const [showDirectory, setShowDirectory] = useState(false);
  const [embeddedBrowser, setEmbeddedBrowser] = useState(false);
  // Track which folders have been auto-expanded to avoid repeatedly expanding after manual collapse
  const autoExpandedFoldersRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    loadProfiles();
    loadFolders();
    loadSidebarSettings(true);
   }, []);

   // La sincronización con la nube ha cambiado datos locales: se recargan perfiles, carpetas y ajustes
   useEffect(() => {
     const reload = () => {
       loadProfiles();
       loadFolders();
       loadSidebarSettings();
     };
     window.addEventListener(DATA_SYNCED_EVENT, reload);
     return () => window.removeEventListener(DATA_SYNCED_EVENT, reload);
   }, []);

   // Poll for active profile status (enriches profiles[].isActive every 2s)
   useEffect(() => {
     const interval = setInterval(() => {
       loadProfiles();
     }, 2000);
     return () => clearInterval(interval);
   }, []);

    // Auto-expand folders that have profiles on first load, but don't interfere with manual collapse
    useEffect(() => {
      const newExpanded = new Set(expandedFolders);
      let changed = false;

      // Only auto-expand folders that have profiles AND haven't been manually collapsed yet
      folders.forEach(folder => {
        const hasProfiles = profiles.some(p => p.folderId === folder.id);
        // Auto-expand only if: (1) it has profiles, (2) it hasn't been auto-expanded before, (3) it's not already expanded
        if (hasProfiles && !autoExpandedFoldersRef.current.has(folder.id) && !newExpanded.has(folder.id)) {
          newExpanded.add(folder.id);
          autoExpandedFoldersRef.current.add(folder.id);
          changed = true;
        }
      });

      if (changed) {
        setExpandedFolders(newExpanded);
      }
    }, [folders]);

    // Auto-undo pending order changes when switching views away from dashboard
    useEffect(() => {
      if (hasPendingOrder && view !== 'dashboard') {
        // Automatically undo changes (reload data and remount Dashboard)
        pendingOrderRef.current = null;
        originalOrderRef.current = null;
        setHasPendingOrder(false);
        loadProfiles();
        loadFolders();
        setDashboardKey(prev => prev + 1);
      }
    }, [view, hasPendingOrder]);

    // Clear search input when user navigates away from search mode
    useEffect(() => {
      if (selectedFolderId !== '__search__') {
        setSearchQuery('');
      }
    }, [selectedFolderId]);

    // Global keyboard shortcut: any printable key focuses search input
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key.length !== 1) return; // only single printable characters
        const tag = (document.activeElement as HTMLElement)?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        const input = searchInputRef.current;
        if (!input) return;
        // El navegador escribe este carácter en el buscador justo después de este evento. Si ya había texto, se
        // selecciona AHORA, antes de que se escriba, para que el carácter lo sustituya. Si se dejara al onFocus
        // (que selecciona un frame después), seleccionaría también este carácter y el siguiente lo borraría.
        selectedByShortcutRef.current = true;
        input.focus();
        input.select();
        selectedByShortcutRef.current = false;
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }, []);

   // Central activeStatuses derived from profiles.isActive — no per-view polling needed
  const activeStatuses = useMemo(() => {
    const m = new Map<string, boolean>();
    profiles.forEach(p => m.set(p.id, !!p.isActive));
    return m;
  }, [profiles]);

  const loadSidebarSettings = async (isInitialLoad = false) => {
    try {
      const result = await platformAPI.settings.get();
      applyTheme(result.theme);
      setLanguage(result.platformPreferences?.language);
      setEmbeddedBrowser(result.browserMode === 'embedded');
      setShowPasswordManager(result.platformPreferences?.showPasswordManager ?? false);
      setShowMailManager(result.platformPreferences?.showMailManager ?? false);
      setShowCharacterHub(result.platformPreferences?.showCharacterHub ?? false);
      setShowPostHelper(result.platformPreferences?.showPostHelper ?? true);
      setShowSharedAccounts(result.platformPreferences?.showSharedAccounts ?? true);
      setShowExternalLinks(result.platformPreferences?.showExternalLinks ?? true);
      setLabelsByScope(result.platformPreferences?.labelFilters ?? {});
      const links = getSidebarLinks(result.platformPreferences);
      setSidebarLinks(links);
      setSidebarOrder(normalizeSidebarOrder(result.platformPreferences?.sidebarOrder));
      const dashboardVisible = result.platformPreferences?.showDashboard ?? true;
      setShowDashboard(dashboardVisible);
      setShowDirectory(result.platformPreferences?.developerMode && result.platformPreferences?.showDirectory ? true : false);
      // On initial load, redirect to 'folders' if dashboard is hidden
      if (isInitialLoad && !dashboardVisible) {
        setView('folders');
      }
    } catch (error) {
      console.error('Error loading sidebar settings:', error);
    }
  };

  const loadProfiles = async () => {
    try {
      setError(null);
      const [result, passwords, mails] = await Promise.all([
        platformAPI.profiles.getAll(),
        platformAPI.passwords.getAll().catch(() => [] as { profileIds: string[] }[]),
        getPlatformAPI().mails.getAll().catch(() => [] as { profileIds: string[]; email: string }[]),
      ]);
      const passwordProfileIds = new Set(passwords.flatMap(pw => pw.profileIds));
      // Build profileId → email map (last entry wins if a profile has multiple mails)
      const mailByProfileId = new Map<string, string>();
      mails.forEach((m: { profileIds: string[]; email: string }) =>
        m.profileIds.forEach(pid => mailByProfileId.set(pid, m.email))
      );
      const sorted = result
        .map(p => ({
          ...p,
          hasPassword: passwordProfileIds.has(p.id),
          hasMail: mailByProfileId.has(p.id),
          mailEmail: mailByProfileId.get(p.id),
        }))
        .sort((a, b) => {
          const aIndex = (a as any).orderIndex ?? 0;
          const bIndex = (b as any).orderIndex ?? 0;
          return aIndex - bIndex;
        });
      setProfiles(sorted);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error('Error loading profiles:', errorMsg);
      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const loadFolders = async () => {
    try {
      const result = await platformAPI.folders.getAll();
      const sorted = result.sort((a, b) => {
        const aOrder = a.order ?? 0;
        const bOrder = b.order ?? 0;
        return aOrder - bOrder;
      });
      setFolders(sorted);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error('Error loading folders:', errorMsg);
    }
  };

  const handleProfilesChange = () => loadProfiles();
  const handleFoldersChange = () => loadFolders();

  const handleToggleFolder = (folderId: string) => {
    const newExpanded = new Set(expandedFolders);
    if (newExpanded.has(folderId)) {
      // User is manually collapsing this folder, so don't auto-expand it again
      newExpanded.delete(folderId);
      autoExpandedFoldersRef.current.delete(folderId);
    } else {
      // User is manually expanding this folder
      newExpanded.add(folderId);
    }
    setExpandedFolders(newExpanded);
  };

  const handleToggleOthers = () => setExpandedOthers(!expandedOthers);

  const handleToggleAllFolders = (expand: boolean) => {
    if (expand) {
      const newExpanded = new Set(folders.map(f => f.id));
      folders.forEach(f => autoExpandedFoldersRef.current.add(f.id));
      setExpandedFolders(newExpanded);
      setExpandedOthers(true);
    } else {
      autoExpandedFoldersRef.current.clear();
      setExpandedFolders(new Set());
      setExpandedOthers(false);
    }
  };

  const handleCloseAll = async () => {
    try {
      const count = await platformAPI.launcher.closeAll();
      console.log(`Closed ${count} profiles`);
      loadProfiles();
    } catch (error) {
      console.error('Error closing all profiles:', error);
    }
  };

  const handleUndoOrder = () => {
    // Clear pending order changes - the Dashboard component will automatically
    // revert to using the original profiles/folders props via its useEffect
    pendingOrderRef.current = null;
    originalOrderRef.current = null;
    setHasPendingOrder(false);
    // Force a reload to ensure Dashboard gets fresh data with original order
    loadProfiles();
    loadFolders();
    // Remount Dashboard to reset its internal state
    setDashboardKey(prev => prev + 1);
  };

  const handleSaveOrder = async () => {
    if (!pendingOrderRef.current) return;
    try {
      const { profiles: orderedProfiles, folders: orderedFolders } = pendingOrderRef.current;
      await platformAPI.folders.saveOrder(orderedFolders.map(f => f.id));
      const allProfileIds: string[] = [];
      for (const folder of orderedFolders) {
        const fps = orderedProfiles.get(folder.id) || [];
        allProfileIds.push(...fps.map(p => p.id));
      }
      for (const group of UNFILED_GROUPS) {
        allProfileIds.push(...(orderedProfiles.get(group.id) || []).map(p => p.id));
      }
      await platformAPI.profiles.saveOrder(allProfileIds);
      setHasPendingOrder(false);
      setOrderSavedMessage(true);
      setTimeout(() => setOrderSavedMessage(false), 3000);
      await loadFolders(); // Refresh so sidebar reflects the saved folder order
    } catch (error) {
      console.error('Error saving order:', error);
    }
  };

  // Called on every drag-drop in Dashboard — always show the save button
  const handleOrderChange = (
    orderedProfiles: Map<string | 'ungrouped', BrowserProfile[]>,
    orderedFolders: ProfileFolder[]
  ) => {
    // Save original order only on first change
    if (!hasPendingOrder) {
      originalOrderRef.current = {
        profiles: [...profiles],
        folders: [...folders],
      };
    }
    pendingOrderRef.current = { profiles: orderedProfiles, folders: orderedFolders };
    setHasPendingOrder(true);
  };

   // Shared profileCountByFolder
  const profileCountByFolder = useMemo(() => {
    const map = new Map<string | undefined, number>();
    for (const p of profiles) {
      const key = p.folderId ?? (p.sharedFrom ? SHARED_GROUP : undefined);
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [profiles]);

  // Clic en un perfil inactivo de la barra lateral: se muestra solo ese perfil, como si se hubiera buscado
  useEffect(
    () =>
      onShowProfileOnly((profileId) => {
        const profile = profiles.find((p) => p.id === profileId);
        if (!profile) return;
        setView('folders');
        setSearchActive(true);
        setSearchQuery(profile.name);
        setOnlyProfileId(profileId);
        setSelectedFolderId('__search__');
        // En escritorio el buscador queda listo para escribir encima; en móvil no se abre el teclado sin que se pida
        if (!platformAPI.capabilities.browserView) {
          requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          });
        }
      }),
    [profiles]
  );

  const activeProfilesCount = profiles.filter(p => p.isActive).length;
  const capabilities = useCapabilities();
  const handleViewActives = () => {
    const first = profiles.find((p) => p.isActive);
    if (first) getPlatformAPI().launcher.focusWindow(first.id).catch(console.error);
  };
  const starredProfilesCount = profiles.filter(p => p.starred).length;

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchQuery(val);
    setOnlyProfileId(null);
    if (val.trim()) {
      setView('folders');
      setSelectedFolderId('__search__');
    } else if (selectedFolderId === '__search__') {
      setSelectedFolderId(null);
    }
  };

  const handleCopySymbol = () => {
    navigator.clipboard.writeText('—'.repeat(symbolCount));
    setSymbolCopied(true);
    setTimeout(() => setSymbolCopied(false), 1200);
  };

  const handleDecrementSymbolCount = () => {
    setSymbolCount((count) => Math.max(1, count - 1));
  };

  const handleIncrementSymbolCount = () => {
    setSymbolCount((count) => Math.min(6, count + 1));
  };

  return (
    <NavigationContext.Provider value={{ goToPostHelper: () => setView('post-helper'), goToSharedAccounts: () => setView('shared-accounts') }}>
    <SidebarLayoutContext.Provider value={{ order: sidebarOrder, showPostHelper, showSharedAccounts, showExternalLinks, externalLinksCollapsed, toggleExternalLinksCollapsed, links: sidebarLinks }}>
    <ProfileLabelFilterContext.Provider value={labelFilter}>
     <div className={`app${narrow ? ' app-narrow' : ''}${!narrow && sidebarCollapsed ? ' sidebar-collapsed' : ''}${narrow && drawerOpen ? ' drawer-open' : ''}`}>
       {platformAPI.capabilities.browserView && <KeyboardDismissButton />}
       {narrow && drawerOpen && <div className="sidebar-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
       <nav className={`app-nav${narrow && !quickOpen ? ' quick-collapsed' : ''}`}>
         <div className="nav-title">
           <button
             className="btn-toggle-sidebar"
             onClick={toggleSidebar}
             title={sidebarHidden ? t('Show sidebar') : t('Hide sidebar')}
             aria-label={sidebarHidden ? t('Show sidebar') : t('Hide sidebar')}
           >
             <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
               <rect x="3" y="4" width="18" height="16" rx="2" />
               <path d="M9 4v16" />
               {!sidebarHidden && <rect x="3" y="4" width="6" height="16" fill="currentColor" stroke="none" />}
             </svg>
           </button>
           <h1>RP Buddy</h1>
           {narrow && (
             <button
               type="button"
               className={`nav-quick-toggle${quickOpen ? ' nav-quick-toggle-open' : ''}`}
               onClick={toggleQuick}
               title={quickOpen ? t('Hide quick actions') : t('Show quick actions')}
               aria-label={quickOpen ? t('Hide quick actions') : t('Show quick actions')}
               aria-expanded={quickOpen}
             >
               <ChevronDown size={16} weight="Outline" />
             </button>
           )}
           {narrow && <AccountMenu />}
         </div>
         <div className="nav-center">
              {activeProfilesCount > 0 && (
                <button
                  className={`btn-show-active${activeProfilesCount > 0 ? ' has-active' : ''}`}
                  onClick={() => { setView('folders'); setSelectedFolderId('__online__'); setSearchActive(false); }}
                  title={t('Show {count} active profile(s)', { count: activeProfilesCount })}
                >
                  <span className="btn-show-active-dot" />
                  {t('Show actives')}
                  <span className="btn-show-active-count">{activeProfilesCount}</span>
                </button>
              )}
              <button
                className="btn-show-starred"
                onClick={() => { setView('folders'); setSelectedFolderId('__starred__'); setSearchActive(false); }}
                title={starredProfilesCount > 0 ? t('Show {count} favorite profile(s)', { count: starredProfilesCount }) : t('No favorites yet')}
              >
                 <span className="btn-show-starred-icon"><Star size={14} weight="Filled" /></span>
                {t('Show favorites')}
                {starredProfilesCount > 0 && (
                  <span className="btn-show-starred-count">{starredProfilesCount}</span>
                )}
              </button>
            <div className="nav-search">
              <span className="nav-search-icon"><SearchNormal size={16} /></span>
              <input
                ref={searchInputRef}
                className="nav-search-input"
                type="text"
                placeholder={t('Search profiles...')}
                value={searchQuery}
                onChange={handleSearchChange}
                 onFocus={(e) => {
                   setSearchActive(true);
                   // Al volver al buscador se selecciona lo que hubiera, para sustituirlo escribiendo.
                   // En el siguiente frame: si no, el clic que enfoca coloca el cursor y anula la selección
                   const input = e.currentTarget;
                   // Si el foco lo ha puesto la tecla global, la selección ya está hecha (y hacerla otra vez aquí,
                   // un frame después, borraría la primera letra escrita)
                   if (!selectedByShortcutRef.current) requestAnimationFrame(() => input.select());
                   if (!searchQuery.trim()) {
                     setView('folders');
                     setSelectedFolderId(null);
                   }
                 }}
                 onBlur={() => {
                   // Intentionally empty — search mode only exits via ESC or navigation
                 }}
                 onKeyDown={(e) => {
                   if (e.key === 'Escape') {
                     setSearchQuery('');
                                      setOnlyProfileId(null);
                     setSelectedFolderId(null);
                     searchInputRef.current?.blur();
                   }
                 }}
              />
              {searchQuery && (
                <button
                  className="nav-search-clear"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchQuery('');
                                    setOnlyProfileId(null);
                    setSelectedFolderId(null);
                  }}
                   title={t('Clear search')}
                 >
                   <X size={12} />
                </button>
              )}
            </div>
            <div className="symbol-copy-group">
              <div className="symbol-counter">
                <button
                  className="symbol-counter-btn"
                  onClick={handleDecrementSymbolCount}
                  disabled={symbolCount <= 1}
                  title={t('Less')}
                >
                  −
                </button>
                <span className="symbol-counter-value">{symbolCount}</span>
                <button
                  className="symbol-counter-btn"
                  onClick={handleIncrementSymbolCount}
                  disabled={symbolCount >= 6}
                  title={t('More')}
                >
                  +
                </button>
              </div>
              <span className="symbol-group-divider" />
              <button
                className={`btn-copy-symbol${symbolCopied ? ' copied' : ''}`}
                onClick={handleCopySymbol}
                title={t('Copy "{symbol}" to the clipboard', { symbol: '—'.repeat(symbolCount) })}
              >
                {symbolCopied ? <Check size={14} /> : '—'}
              </button>
            </div>
            {activeProfilesCount > 0 && (capabilities.browserView || embeddedBrowser) && (
               <button
                 className="btn-view-actives"
                 onClick={handleViewActives}
                 title={t('View {count} active profile(s) in the browser', { count: activeProfilesCount })}
               >
                  <><Eye size={14} /> {t('View actives')}</>
               </button>
             )}
            {activeProfilesCount > 0 && (
              <button
                className="btn-close-all"
                onClick={handleCloseAll}
                title={t('Close all {count} active profile(s)', { count: activeProfilesCount })}
              >
                <><X size={14} /> {t('Close actives')}</>
              </button>
            )}
         </div>
         {orderSavedMessage && (
           <div className="nav-saved-banner">{t('Order saved!')}</div>
         )}
          {isBackingUp && (
            <div className="nav-backing-up-banner">
              {backupOperation === 'export' ? t('⏳ Exporting backup, this may take a while...') : t('⏳ Importing backup, this may take a while...')}
            </div>
          )}
         <div className="nav-actions">
            {hasPendingOrder && (
              <Tooltip text={t('Undo changes')} position="bottom">
                <button
                  className="btn-undo-order"
                  onClick={handleUndoOrder}
                  title={t('Undo changes')}
                >
                   <Undo size={14} />
                </button>
              </Tooltip>
            )}
            {hasPendingOrder && (
              <button
                className="btn-save-order"
                onClick={handleSaveOrder}
                title={t('Save current order')}
              >
                 <Floppy size={16} />
              </button>
            )}
            {!narrow && <AccountMenu />}
         </div>
      </nav>

      <UpdateBanner />

      <main className="app-main">
        {error && (
          <div className="error-message">
            <strong>{t('Error:')}</strong> {error}
          </div>
        )}
        {loading ? (
          <div className="loading">{t('Loading...')}</div>
        ) : (
          <>
            {/* Dashboard stays mounted to preserve drag order — hidden when not active */}
             <div style={{ display: view === 'dashboard' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
               <Dashboard
                 key={dashboardKey}
                 folders={folders}
                 profiles={profiles}
                 selectedFolderId={selectedFolderId}
                 onSelectFolder={setSelectedFolderId}
                 onProfilesChange={handleProfilesChange}
                 onFoldersChange={handleFoldersChange}
                 expandedFolders={expandedFolders}
                 onToggleFolder={handleToggleFolder}
                 expandedOthers={expandedOthers}
                 onToggleOthers={handleToggleOthers}
                   onGoToDashboard={() => { setView('dashboard'); setSearchActive(false); setSelectedFolderId(null); }}
                    onGoToSettings={() => setView('settings')}
                    onGoToFolders={() => { setView('folders'); setSearchActive(false); }}
                   onOrderChange={handleOrderChange}
                   activeStatuses={activeStatuses}
                   onToggleAllFolders={handleToggleAllFolders}
                      showPasswordManager={showPasswordManager}
                      showMailManager={showMailManager}
                      showCharacterHub={showCharacterHub}
                      showDashboard={showDashboard}
                      showDirectory={showDirectory}
                   onGoToCharacterHub={() => setView('character-hub')}
                    onGoToPasswordManager={() => setView('password-manager')}
                    onGoToMailManager={() => setView('mail-manager')}
                   />
            </div>

            {/* Folders - kept mounted to avoid sidebar flicker */}
            <div style={{ display: view === 'folders' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
               <Folders
                 folders={folders}
                 profiles={profiles}
                 selectedFolderId={selectedFolderId}
                 onSelectFolder={setSelectedFolderId}
                 onProfilesChange={handleProfilesChange}
                 onFoldersChange={handleFoldersChange}
                 expandedFolders={expandedFolders}
                 onToggleFolder={handleToggleFolder}
                 expandedOthers={expandedOthers}
                 onToggleOthers={handleToggleOthers}
                   onGoToDashboard={() => { setView('dashboard'); setSearchActive(false); setSelectedFolderId(null); }}
                    onGoToSettings={() => setView('settings')}
                    onGoToFolders={() => { setView('folders'); setSearchActive(false); }}
                 activeStatuses={activeStatuses}
                 searchQuery={searchQuery}
                 onlyProfileId={onlyProfileId}
                 showAddCard={!searchActive}
                 onToggleAllFolders={handleToggleAllFolders}
                    showPasswordManager={showPasswordManager}
                    showMailManager={showMailManager}
                    showCharacterHub={showCharacterHub}
                     showDashboard={showDashboard}
                     showDirectory={showDirectory}
                     onGoToCharacterHub={() => setView('character-hub')}
                     onGoToPasswordManager={() => setView('password-manager')}
                     onGoToMailManager={() => setView('mail-manager')}
                   />
            </div>

            {/* Settings - kept mounted to avoid sidebar flicker */}
            <div style={{ display: view === 'settings' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
               <Settings
                 folders={folders}
                 profiles={profiles}
                 selectedFolderId={selectedFolderId}
                 onSelectFolder={setSelectedFolderId}
                 onSettingsChange={handleProfilesChange}
                 expandedFolders={expandedFolders}
                 onToggleFolder={handleToggleFolder}
                 expandedOthers={expandedOthers}
                 onToggleOthers={handleToggleOthers}
                  onGoToDashboard={() => setView('dashboard')}
                  onGoToFolders={() => setView('folders')}
                  onGoToCharacterHub={() => setView('character-hub')}
                   onGoToPasswordManager={() => setView('password-manager')}
                   onGoToMailManager={() => setView('mail-manager')}
                   activeStatuses={activeStatuses}
                    onSettingsSaved={() => { loadSidebarSettings(); }}
                  onBackupSuccess={() => {
                    setIsBackingUp(false);
                    setBackupOperation(null);
                  }}
                  onBackupError={() => {
                    setIsBackingUp(false);
                    setBackupOperation(null);
                  }}
                  onBackupStart={(operation) => {
                    setIsBackingUp(true);
                    setBackupOperation(operation);
                  }}
                />
            </div>

            {/* Character Hub - kept mounted to avoid sidebar flicker */}
            <div style={{ display: view === 'character-hub' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
                <CharacterHub
                  folders={folders}
                  profiles={profiles}
                  selectedFolderId={selectedFolderId}
                  onSelectFolder={setSelectedFolderId}
                  expandedFolders={expandedFolders}
                  onToggleFolder={handleToggleFolder}
                  expandedOthers={expandedOthers}
                  onToggleOthers={handleToggleOthers}
                  onGoToDashboard={() => setView('dashboard')}
                   onGoToSettings={() => setView('settings')}
                   onGoToFolders={() => setView('folders')}
                   onGoToCharacterHub={() => setView('character-hub')}
                   activeStatuses={activeStatuses}
                   onProfilesChange={handleProfilesChange}
                   onFoldersChange={handleFoldersChange}
                     showPasswordManager={showPasswordManager}
                     showMailManager={showMailManager}
                     showCharacterHub={showCharacterHub}
                      showDashboard={showDashboard}
                      showDirectory={showDirectory}
                      onToggleAllFolders={handleToggleAllFolders}
                      onGoToPasswordManager={() => setView('password-manager')}
                      onGoToMailManager={() => setView('mail-manager')}
                  />
            </div>

            {/* Password Manager - kept mounted to avoid sidebar flicker */}
            <div style={{ display: view === 'password-manager' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
                 <PasswordManagerView
                   isActive={view === 'password-manager'}
                   folders={folders}
                   profiles={profiles}
                   selectedFolderId={selectedFolderId}
                   onSelectFolder={setSelectedFolderId}
                   expandedFolders={expandedFolders}
                   onToggleFolder={handleToggleFolder}
                   expandedOthers={expandedOthers}
                   onToggleOthers={handleToggleOthers}
                   onGoToDashboard={() => setView('dashboard')}
                   onGoToSettings={() => setView('settings')}
                    onGoToFolders={() => setView('folders')}
                    onGoToCharacterHub={() => setView('character-hub')}
                     onGoToPasswordManager={() => setView('password-manager')}
                     onGoToMailManager={() => setView('mail-manager')}
                     activeStatuses={activeStatuses}
                     onFoldersChange={handleFoldersChange}
                     showPasswordManager={showPasswordManager}
                     showMailManager={showMailManager}
                     showCharacterHub={showCharacterHub}
                     showDashboard={showDashboard}
                     showDirectory={showDirectory}
                     onToggleAllFolders={handleToggleAllFolders}
                   />
             </div>

             {/* Mail Manager - kept mounted to avoid sidebar flicker */}
             <div style={{ display: view === 'mail-manager' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
                  <MailManagerView
                    isActive={view === 'mail-manager'}
                    folders={folders}
                    profiles={profiles}
                    selectedFolderId={selectedFolderId}
                    onSelectFolder={setSelectedFolderId}
                    expandedFolders={expandedFolders}
                    onToggleFolder={handleToggleFolder}
                    expandedOthers={expandedOthers}
                    onToggleOthers={handleToggleOthers}
                    onGoToDashboard={() => setView('dashboard')}
                    onGoToSettings={() => setView('settings')}
                     onGoToFolders={() => setView('folders')}
                     onGoToCharacterHub={() => setView('character-hub')}
                     onGoToPasswordManager={() => setView('password-manager')}
                     onGoToMailManager={() => setView('mail-manager')}
                     activeStatuses={activeStatuses}
                     onFoldersChange={handleFoldersChange}
                     showPasswordManager={showPasswordManager}
                     showMailManager={showMailManager}
                     showCharacterHub={showCharacterHub}
                     showDashboard={showDashboard}
                     showDirectory={showDirectory}
                     onToggleAllFolders={handleToggleAllFolders}
                   />
             </div>

             {/* Shared accounts - kept mounted to avoid sidebar flicker */}
             <div style={{ display: view === 'shared-accounts' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
                  <SharedAccountsView
                    folders={folders}
                    profiles={profiles}
                    selectedFolderId={selectedFolderId}
                    onSelectFolder={setSelectedFolderId}
                    expandedFolders={expandedFolders}
                    onToggleFolder={handleToggleFolder}
                    expandedOthers={expandedOthers}
                    onToggleOthers={handleToggleOthers}
                    onGoToDashboard={() => setView('dashboard')}
                    onGoToSettings={() => setView('settings')}
                    onGoToFolders={() => setView('folders')}
                    onGoToCharacterHub={() => setView('character-hub')}
                    onGoToPasswordManager={() => setView('password-manager')}
                    onGoToMailManager={() => setView('mail-manager')}
                    activeStatuses={activeStatuses}
                    onFoldersChange={handleFoldersChange}
                    showPasswordManager={showPasswordManager}
                    showMailManager={showMailManager}
                    showCharacterHub={showCharacterHub}
                    showDashboard={showDashboard}
                    showDirectory={showDirectory}
                    onToggleAllFolders={handleToggleAllFolders}
                  />
             </div>

             {/* Post Helper - kept mounted to keep the draft text and avoid sidebar flicker */}
             <div style={{ display: view === 'post-helper' ? 'flex' : 'none', flex: 1, overflow: 'hidden' }}>
                  <PostHelperView
                    folders={folders}
                    profiles={profiles}
                    selectedFolderId={selectedFolderId}
                    onSelectFolder={setSelectedFolderId}
                    expandedFolders={expandedFolders}
                    onToggleFolder={handleToggleFolder}
                    expandedOthers={expandedOthers}
                    onToggleOthers={handleToggleOthers}
                    onGoToDashboard={() => setView('dashboard')}
                    onGoToSettings={() => setView('settings')}
                    onGoToFolders={() => setView('folders')}
                    onGoToCharacterHub={() => setView('character-hub')}
                    onGoToPasswordManager={() => setView('password-manager')}
                    onGoToMailManager={() => setView('mail-manager')}
                    activeStatuses={activeStatuses}
                    onFoldersChange={handleFoldersChange}
                    showPasswordManager={showPasswordManager}
                    showMailManager={showMailManager}
                    showCharacterHub={showCharacterHub}
                    showDashboard={showDashboard}
                    onToggleAllFolders={handleToggleAllFolders}
                  />
             </div>
           </>
         )}
       </main>
     </div>
    </ProfileLabelFilterContext.Provider>
    </SidebarLayoutContext.Provider>
    </NavigationContext.Provider>
   );
 }

export default App;
