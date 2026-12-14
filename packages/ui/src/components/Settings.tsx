/**
 * Settings Component
 */

import React, { useEffect, useRef, useState } from 'react';
import { getPlatformAPI } from '../platform';
import { Floppy, Archive, FolderOpen, X, Settings as SettingsIcon, Link as LinkIcon } from 'reicon-react';
import type { AppSettings, BackupInspection, BrowserProfile, ProfileFolder, ThemePreference } from '@xpm/core';
import { applyTheme, DEFAULT_THEME, THEME_OPTIONS } from '../theme';
import { usePlatformAPI, useCapabilities } from '../hooks/usePlatformAPI';
import Sidebar from './Sidebar';
import { LANGUAGES, setLanguage, useT, type Language } from '../i18n';
import InterfaceSizeSetting from './InterfaceSizeSetting';
import AccountSection from './AccountSection';
import { runUpdateCheck, useUpdateState } from '../updates/updateStore';
import EncryptionSection from './EncryptionSection';
import { useAuth } from '../auth/AuthContext';
import { DATA_SYNCED_EVENT } from '../dataEvents';
import ExternalLinksEditor from './ExternalLinksEditor';
import SidebarOrderEditor, { SIDEBAR_VISIBILITY_KEYS } from './SidebarOrderEditor';
import { getSidebarLinks } from '@xpm/core';
import { normalizeSidebarOrder } from '../sidebarLayout';
import ProfileModal from './ProfileModal';
import CreateFolderModal from './CreateFolderModal';
import DeleteConfirmModal from './DeleteProfileConfirmModal';
import BackupSelectionModal, { ExportSelectionOptions } from './BackupSelectionModal';
import './Settings.css';
import { inFolder } from '../folderGroups';

interface SettingsProps {
  folders: ProfileFolder[];
  profiles: BrowserProfile[];
  selectedFolderId: string | null | 'ungrouped';
  onSelectFolder: (folderId: string | null | 'ungrouped') => void;
  onSettingsChange: () => void;
  expandedFolders: Set<string>;
  onToggleFolder: (folderId: string) => void;
  expandedOthers: boolean;
  onToggleOthers: () => void;
  onGoToDashboard?: () => void;
  onGoToFolders?: () => void;
  onGoToCharacterHub?: () => void;
  onGoToPasswordManager?: () => void;
  onGoToMailManager?: () => void;
  activeStatuses?: Map<string, boolean>;
  onSettingsSaved?: () => void;
  onBackupStart?: (operation: 'export' | 'import') => void;
  onBackupSuccess?: (message: string) => void;
  onBackupError?: (error: string) => void;
}

export default function Settings({ folders, profiles, selectedFolderId, onSelectFolder, onSettingsChange, expandedFolders, onToggleFolder, expandedOthers, onToggleOthers, onGoToDashboard, onGoToFolders, onGoToCharacterHub, onGoToPasswordManager, onGoToMailManager, activeStatuses = new Map(), onSettingsSaved, onBackupStart, onBackupSuccess, onBackupError }: SettingsProps) {
  const t = useT();
  const { user, isAdmin } = useAuth();
  const updates = useUpdateState();
  const platformAPI = usePlatformAPI();
  const caps = useCapabilities();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [originalSettings, setOriginalSettings] = useState<AppSettings | null>(null);
  const originalRef = useRef<AppSettings | null>(null);
  originalRef.current = originalSettings;
  const [loading, setLoading] = useState(true);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showSidebarConfig, setShowSidebarConfig] = useState(false);
  const [showExternalLinks, setShowExternalLinks] = useState(false);
  const [linksFooterHost, setLinksFooterHost] = useState<HTMLDivElement | null>(null);

  const updateSidebarPrefs = async (changes: Record<string, unknown>) => {
    if (!settings) return;
    const platformPreferences = { ...settings.platformPreferences, ...changes };
    if ('language' in changes) setLanguage(changes.language as Language);
    setSettings({ ...settings, platformPreferences });
    setOriginalSettings((prev) => (prev ? { ...prev, platformPreferences } : prev));
    try {
      await platformAPI.settings.update({ platformPreferences });
      onSettingsSaved?.();
    } catch (error) {
      showStatus(t('Error saving settings'), 'error');
      console.error(error);
    }
  };
  const [isClearing, setIsClearing] = useState(false);
  const controlPanelFileRef = useRef<HTMLInputElement>(null);

  const youtubeFileRef = useRef<HTMLInputElement>(null);

  const saveControlPanelFile = async (file: File, key: 'controlPanelConfig' | 'youtubeConfig' = 'controlPanelConfig') => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Not an object');
      await updateSidebarPrefs({ [key]: { fileName: file.name, config: parsed as Record<string, unknown> } });
      showStatus(t('Configuration saved'));
    } catch (error) {
      console.error('Invalid Control Panel config file:', error);
      showStatus(t('The file is not a valid JSON configuration'), 'error');
    }
  };

  const downloadControlPanelConfig = async (key: 'controlPanelConfig' | 'youtubeConfig' = 'controlPanelConfig') => {
    const saved = settings?.platformPreferences?.[key];
    if (!saved) return;
    const text = JSON.stringify(saved.config, null, 2);
    try {
      if (platformAPI.dialog.saveTextFile) {
        await platformAPI.dialog.saveTextFile(saved.fileName, text);
      } else {
        const a = document.createElement('a');
        a.download = saved.fileName;
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.click();
        URL.revokeObjectURL(a.href);
      }
    } catch (error) {
      console.error('Error saving Control Panel config:', error);
      showStatus(t('Could not save the file'), 'error');
    }
  };
  const [isExporting, setIsExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ filePath: string; inspection: BackupInspection } | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isDeletingIcons, setIsDeletingIcons] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [creatingFolderId, setCreatingFolderId] = useState<string | undefined>(undefined);
  const [editingProfile, setEditingProfile] = useState<BrowserProfile | null>(null);
  const [profileToDelete, setProfileToDelete] = useState<BrowserProfile | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showStatus = (text: string, type: 'success' | 'error' = 'success') => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatusMsg({ text, type });
    statusTimerRef.current = setTimeout(() => setStatusMsg(null), 3000);
  };

  useEffect(() => () => { if (statusTimerRef.current) clearTimeout(statusTimerRef.current); }, []);

  const isDirty = settings && originalSettings
    ? JSON.stringify(settings) !== JSON.stringify(originalSettings)
    : false;

  useEffect(() => {
    loadSettings();
  }, [platformAPI]);

  // Los ajustes de la cuenta (p. ej. la config de Control Panel) pueden llegar de otro dispositivo con la pantalla abierta
  useEffect(() => {
    const refresh = async () => {
      try {
        const remote = await platformAPI.settings.get();
        setSettings((current) => {
          if (!current) return remote;
          const unsaved = JSON.stringify(current) !== JSON.stringify(originalRef.current);
          return unsaved ? { ...current, platformPreferences: { ...current.platformPreferences, controlPanelConfig: remote.platformPreferences?.controlPanelConfig, youtubeConfig: remote.platformPreferences?.youtubeConfig } } : remote;
        });
        setOriginalSettings(remote);
      } catch (error) {
        console.error('Error refreshing settings:', error);
      }
    };
    window.addEventListener(DATA_SYNCED_EVENT, refresh);
    return () => window.removeEventListener(DATA_SYNCED_EVENT, refresh);
  }, [platformAPI]);

  const loadSettings = async () => {
    try {
      const result = await platformAPI.settings.get();
      setSettings(result);
      setOriginalSettings(result);
    } catch (error) {
      console.error('Error loading settings:', error);
    } finally {
      setLoading(false);
    }
  };

  // Notify parent when settings are saved
  const handleSave = async () => {
    if (!settings) return;
    try {
      await platformAPI.settings.update(settings);
      setOriginalSettings(settings);
      showStatus(t('Settings saved!'));
      onSettingsSaved?.();
    } catch (error) {
      showStatus(t('Error saving settings'), 'error');
      console.error(error);
    }
  };

  // El tema se aplica y guarda al momento (no espera al botón Save)
  const handleThemeChange = async (theme: ThemePreference) => {
    applyTheme(theme);
    setSettings((prev) => (prev ? { ...prev, theme } : prev));
    setOriginalSettings((prev) => (prev ? { ...prev, theme } : prev));
    try {
      await platformAPI.settings.update({ theme });
    } catch (error) {
      showStatus(t('Error saving theme'), 'error');
      console.error(error);
    }
  };

  const handleClearAllData = async () => {
    setIsClearing(true);
    try {
      const success = await platformAPI.system.clearAllData();
      if (success) {
        showStatus(t('Clearing data... App will restart.'));
        onBackupSuccess?.(t('All data has been cleared. The app will now restart.'));
        setTimeout(() => { window.location.reload(); }, 2000);
      } else {
        showStatus(t('Failed to clear data'), 'error');
        onBackupError?.(t('Failed to clear data'));
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Error clearing data');
      showStatus(msg, 'error');
      onBackupError?.(msg);
      console.error(error);
    } finally {
      setIsClearing(false);
      setShowClearConfirm(false);
    }
  };

  const handleExport = async () => {
    onBackupStart?.('export');
    setIsExporting(true);
    try {
      const success = await platformAPI.backup.export();
      if (success) {
        showStatus(t('Backup exported!'));
        onBackupSuccess?.(t('Backup exported successfully!'));
      } else {
        showStatus(t('Export cancelled'), 'error');
        onBackupError?.(t('Backup export was cancelled'));
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Error exporting backup');
      showStatus(msg, 'error');
      onBackupError?.(msg);
      console.error(error);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportSelected = async (profileIds: string[], exportOptions: ExportSelectionOptions) => {
    onBackupStart?.('export');
    setIsExporting(true);
    try {
      const success = await platformAPI.backup.exportSelected(profileIds, exportOptions);
      if (success) {
        setShowExportModal(false);
        showStatus(t('Selected profiles exported!'));
        onBackupSuccess?.(t('Selected profiles exported successfully!'));
      } else {
        showStatus(t('Export cancelled'), 'error');
        onBackupError?.(t('Backup export was cancelled'));
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Error exporting backup');
      showStatus(msg, 'error');
      onBackupError?.(msg);
      console.error(error);
    } finally {
      setIsExporting(false);
    }
  };

  const runRestore = async (filePath: string, targetFolderId?: string | null) => {
    const result = await platformAPI.backup.restore(filePath, { targetFolderId });
    const summary = t('{added} profiles added ({skipped} skipped), {passwords} passwords, {mails} mails added', {
      added: result.profilesAdded,
      skipped: result.profilesSkipped,
      passwords: result.passwordsAdded,
      mails: result.mailsAdded,
    });
    showStatus(t('Backup imported! Restarting...'));
    onBackupSuccess?.(t('Backup imported successfully: {summary}. The app will now restart.', { summary }));
    setTimeout(() => { window.location.reload(); }, 2000);
  };

  const handleImport = async () => {
    onBackupStart?.('import');
    setIsImporting(true);
    try {
      const picked = await platformAPI.backup.import();
      if (picked.inspection.type === 'partial') {
        setPendingImport(picked);
        return;
      }
      await runRestore(picked.filePath);
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Error importing backup');
      showStatus(msg, 'error');
      onBackupError?.(msg);
      console.error(error);
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmPartialImport = async (targetFolderId: string | null | undefined) => {
    if (!pendingImport) return;
    setIsImporting(true);
    try {
      await runRestore(pendingImport.filePath, targetFolderId);
      setPendingImport(null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Error importing backup');
      showStatus(msg, 'error');
      onBackupError?.(msg);
      console.error(error);
    } finally {
      setIsImporting(false);
    }
  };

  const handleDeleteBackedUpIcons = async () => {
    setIsDeletingIcons(true);
    try {
      await getPlatformAPI().icons.deleteAll();
      showStatus(t('Icons deleted'));
      onBackupSuccess?.(t('Backed up icons deleted successfully'));
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('Error deleting backed up icons');
      showStatus(msg, 'error');
      onBackupError?.(msg);
    } finally {
      setIsDeletingIcons(false);
    }
  };

   // Calculate profile count by folder
    const profileCountByFolder = new Map<string | undefined, number>();
    for (const profile of profiles) {
      const folderId = profile.folderId;
      profileCountByFolder.set(folderId, (profileCountByFolder.get(folderId) || 0) + 1);
    }

    const handleMoveProfileToFolder = async (profileId: string, folderId: string | undefined) => {
      try {
        await platformAPI.profiles.update(profileId, { folderId });
        onSettingsChange();
      } catch (error) {
        console.error('Error moving profile to folder:', error);
      }
    };

    // Handlers for sidebar
    const handleLaunchProfile = async (profileId: string) => {
      try {
        await platformAPI.launcher.launch(profileId, 'https://x.com');
        onSettingsChange();
      } catch (error) {
        console.error('Error launching profile:', error);
      }
    };
    const handleCloseProfile = async (profileId: string) => {
      try {
        await platformAPI.launcher.close(profileId);
        onSettingsChange();
      } catch (error) {
        console.error('Error closing profile:', error);
      }
    };
    const handleOpenAllInBrowser = async (folderId: string) => {
      const folderProfiles = profiles.filter(p => inFolder(p, folderId));
      for (const profile of folderProfiles) {
        try {
          await platformAPI.launcher.launch(profile.id, 'https://x.com');
        } catch (error) {
          console.error('Error launching profile in browser:', profile.id, error);
        }
      }
      onSettingsChange();
    };

    const handleCloseAll = async (folderId: string | null) => {
      if (!folderId || typeof folderId !== 'string') {
        console.error('Invalid folderId for handleCloseAll:', folderId);
        return;
      }
      const folderProfiles = profiles.filter(p => inFolder(p, folderId));
      for (const profile of folderProfiles) {
        if (activeStatuses?.get(profile.id)) {
          try {
            await platformAPI.launcher.close(profile.id);
          } catch (error) {
            console.error('Error closing profile:', profile.id, error);
          }
        }
      }
      onSettingsChange();
    };

    const handleCreateFolder = () => {
      setShowCreateFolderModal(true);
    };

    const handleCreateProfile = (folderId?: string) => {
      setCreatingFolderId(folderId);
      setShowCreateModal(true);
    };

    const handleEditProfile = (profile: BrowserProfile) => {
      setEditingProfile(profile);
    };

    const handleDeleteProfile = (profileId: string) => {
      const profile = profiles.find(p => p.id === profileId);
      if (profile) setProfileToDelete(profile);
    };

    const handleDeleteProfileConfirm = async (profileId: string) => {
      try {
        if (activeStatuses?.get(profileId)) {
          await handleCloseProfile(profileId);
        }
        await platformAPI.profiles.delete(profileId);
        onSettingsChange();
      } catch (error) {
        console.error('Error deleting profile:', error);
      }
    };

    const handleToggleStar = async (profileId: string) => {
      const profile = profiles.find(p => p.id === profileId);
      if (!profile) return;
      try {
        await platformAPI.profiles.update(profileId, { starred: !profile.starred });
        onSettingsChange();
      } catch (error) {
        console.error('Error toggling star:', error);
      }
    };

    const handleEditFolder = (folder: ProfileFolder) => {
      // No edit functionality in Settings view, but function needed for Sidebar interface
    };

    const handleDeleteFolder = (folderId: string) => {
      // No delete functionality in Settings view, but function needed for Sidebar interface
    };

  if (loading || !settings) {
    return <div className="loading">{t('Loading settings...')}</div>;
  }

  return (
    <div className="settings-container">
       <Sidebar            folders={folders}
            profiles={profiles}
            selectedFolderId={selectedFolderId}
             expandedFolders={expandedFolders}
             expandedOthers={expandedOthers}
             onSelectFolder={onSelectFolder}
             onToggleFolder={onToggleFolder}
             onToggleOthers={onToggleOthers}
             onCreateFolder={handleCreateFolder}
             onCreateProfile={handleCreateProfile}
             onEditFolder={handleEditFolder}
             onDeleteFolder={handleDeleteFolder}
             profileCountByFolder={profileCountByFolder}
             onLaunchProfile={handleLaunchProfile}
             onCloseProfile={handleCloseProfile}
             onOpenAllInBrowser={handleOpenAllInBrowser}
             onCloseAll={handleCloseAll}
             activeStatuses={activeStatuses}
             onMoveProfileToFolder={handleMoveProfileToFolder}
             onGoToDashboard={onGoToDashboard}
            onGoToFolders={onGoToFolders}
            onOpenSettings={() => {}}
             showPasswordManager={settings.platformPreferences?.showPasswordManager ?? false}
             showMailManager={settings.platformPreferences?.showMailManager ?? false}
             showCharacterHub={settings.platformPreferences?.showCharacterHub ?? false}
             showDashboard={settings.platformPreferences?.showDashboard ?? true}
             onGoToCharacterHub={onGoToCharacterHub}
             onGoToPasswordManager={onGoToPasswordManager}
             onGoToMailManager={onGoToMailManager}
             onEditProfile={handleEditProfile}
             onDeleteProfile={handleDeleteProfile}
             onToggleStar={handleToggleStar}
           />

      <div className="settings-main">
        <div className="panel-header settings-panel-header">
          <div className="panel-header-content">
            <h3 className="panel-header-folder-name">{t('SETTINGS')}</h3>
            <button
              className="panel-header-btn"
              onClick={handleSave}
              title={t('Save settings')}
              style={{ visibility: isDirty ? 'visible' : 'hidden' }}
            >
              <Floppy size={16} />
            </button>
            {statusMsg && (
              <span className={`settings-status-msg settings-status-${statusMsg.type}`}>
                {statusMsg.text}
              </span>
            )}
          </div>
        </div>{/* panel-header */}

        <div className="settings">

        <div className="settings-grid">
          <div className="settings-section info">
            <h3>{t('About')}</h3>
            <div className="info-item">
              <strong>{t('App Version')}</strong>
              <span>4.1.0</span>
            </div>
            <div className="info-item">
              <strong>{t('Updates')}</strong>
              <span>
                {updates.checking
                  ? t('Checking…')
                  : updates.update
                    ? t('Version {version} is available', { version: updates.update.version })
                    : updates.error
                      ? t('Could not check')
                      : updates.checkedAt
                        ? t('You have the latest version')
                        : '—'}
                {' '}
                <button
                  className="btn-secondary"
                  style={{ padding: '0.2rem 0.6rem', marginLeft: '0.5rem' }}
                  disabled={updates.checking}
                  onClick={() => {
                    void runUpdateCheck(true);
                  }}
                >
                  {t('Check now')}
                </button>
              </span>
            </div>
            {caps.profilesDir && (
              <div className="info-item">
                <strong>{t('Storage Location')}</strong>
                <span className="mono">{settings.profilesDir}</span>
              </div>
            )}
          </div>

          <AccountSection />

          <EncryptionSection />

          <div className="settings-section">
            <h3>{t('Theme')}</h3>
            <div className="setting-item">
              <label>{t('Appearance')}</label>
              <p className="section-description">
                {t('System follows your device (Light or Dark). Dim uses the same colors as X\'s "Dim" theme.')}
              </p>
              <div className="theme-options" role="radiogroup" aria-label={t('Theme')}>
                {THEME_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={(settings.theme ?? DEFAULT_THEME) === option.value}
                    className={`theme-option theme-option-${option.value}${(settings.theme ?? DEFAULT_THEME) === option.value ? ' active' : ''}`}
                    onClick={() => handleThemeChange(option.value)}
                  >
                    <span className="theme-swatch" aria-hidden="true" />
                    {t(option.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>

{caps.browserView && <InterfaceSizeSetting />}

{!caps.browserPaths && (
            <div className="settings-section">
              <h3>{t('Browser')}</h3>
              <div className="setting-item">
                <label>{t('Engine')}</label>
                <p className="section-description">
                  {t("Built-in Firefox engine (GeckoView). You don't need to install any browser.")}
                </p>
              </div>
              <div className="setting-item">
                <label>{t('Extensions')}</label>
                <p className="section-description">
                  {t('Control Panel for Twitter is installed automatically and shared by all your profiles. Open a profile and use the ⋮ menu → Extension settings or Quick panel to change its options.')}
                </p>
              </div>
            </div>
          )}

          {(caps.browserPaths || caps.profilesDir) && (
          <div className="settings-section">
            <h3>{t('Browser Configuration')}</h3>

            <div className="setting-item">
              <label>{t('Browser Engine')}</label>
              <select
                value={settings.browserMode === 'embedded' ? 'embedded' : settings.browserEngine || 'chromium'}
                onChange={(e) => {
                  const value = e.target.value as 'chromium' | 'gecko' | 'embedded';
                  if (value === 'embedded') setSettings({ ...settings, browserMode: 'embedded' });
                  else setSettings({ ...settings, browserMode: 'external', browserEngine: value });
                }}
                className="input-field"
              >
                <option value="chromium">{t('Chromium (Chrome, Edge, Brave...)')}</option>
                <option value="gecko">{t('Gecko (Firefox, Zen, LibreWolf...)')}</option>
                {caps.embeddedBrowser && <option value="embedded">{t('Built-in browser (Chromium inside the app)')}</option>}
              </select>
              <small>{t('Select which browser engine to use for profiles')}</small>
            </div>

            {settings.browserMode === 'embedded' ? (
              <div className="setting-item">
                <label>{t('Built-in browser data')}</label>
                <div className="input-with-button">
                  <button
                    className="explore-button"
                    onClick={async () => {
                      try {
                        await getPlatformAPI().system.openEmbeddedDataDir?.();
                      } catch (error) {
                        console.error('Error opening the built-in browser data folder:', error);
                      }
                    }}
                    title={t('Open the folder where the built-in browser stores its data')}
                  >
                    {t('Open folder')}
                  </button>
                </div>
                <small>
                  {t('Profiles open inside the app, like on Android, with Control Panel for Twitter installed. Their cookies and data are stored in this folder, and "Clear All Data" removes them too.')}
                </small>
              </div>
            ) : (settings.browserEngine || 'chromium') === 'chromium' ? (
              <div className="setting-item">
                <label>{t('Chrome Path')}</label>
                <div className="input-with-button">
                  <input
                    type="text"
                    value={settings.chromePath}
                    onChange={(e) =>
                      setSettings({ ...settings, chromePath: e.target.value })
                    }
                    placeholder="/path/to/chrome"
                    className="input-field"
                  />
                  <button
                    className="explore-button"
                    onClick={async () => {
                      try {
                        const path = await getPlatformAPI().system.selectFile();
                        setSettings({ ...settings, chromePath: path });
                      } catch (error) {
                        console.error('Error selecting Chrome path:', error);
                      }
                    }}
                    title={t('Browse for Chrome executable')}
                  >
                    {t('Browse')}
                  </button>
                </div>
                <small>{t('Path to Chrome executable')}</small>
              </div>
            ) : (
              <div className="setting-item">
                <label>{t('Firefox / Zen Path')}</label>
                <div className="input-with-button">
                  <input
                    type="text"
                    value={settings.geckoPath || ''}
                    onChange={(e) =>
                      setSettings({ ...settings, geckoPath: e.target.value })
                    }
                    placeholder="/path/to/firefox"
                    className="input-field"
                  />
                  <button
                    className="explore-button"
                    onClick={async () => {
                      try {
                        const path = await getPlatformAPI().system.selectFile();
                        setSettings({ ...settings, geckoPath: path });
                      } catch (error) {
                        console.error('Error selecting browser path:', error);
                      }
                    }}
                    title={t('Browse for Firefox/Zen executable')}
                  >
                    {t('Browse')}
                  </button>
                </div>
                <small>{t('Path to Firefox, Zen Browser, or compatible Gecko browser')}</small>
              </div>
            )}

            {settings.browserMode !== 'embedded' && settings.edgePath && (
              <div className="setting-item">
                <label>{t('Edge Path (optional)')}</label>
                <input
                  type="text"
                  value={settings.edgePath}
                  onChange={(e) =>
                    setSettings({ ...settings, edgePath: e.target.value })
                  }
                  placeholder="/path/to/msedge"
                  className="input-field"
                />
                <small>{t('Path to Microsoft Edge executable')}</small>
              </div>
            )}

            {settings.browserMode !== 'embedded' && (
            <div className="setting-item">
              <label>{t('Profiles Directory')}</label>
              <div className="input-with-button">
                <input
                  type="text"
                  value={settings.profilesDir}
                  onChange={(e) =>
                    setSettings({ ...settings, profilesDir: e.target.value })
                  }
                  placeholder="/path/to/profiles"
                  className="input-field"
                />
                <button
                  className="explore-button"
                  onClick={async () => {
                    try {
                      const path = await getPlatformAPI().system.selectDirectory();
                      setSettings({ ...settings, profilesDir: path });
                    } catch (error) {
                      console.error('Error selecting profiles directory:', error);
                    }
                  }}
                  title={t('Browse for profiles directory')}
                >
                  {t('Browse')}
                </button>
              </div>
              <small>{t('Where profile data is stored')}</small>
            </div>
            )}
          </div>
          )}

<div className="settings-section">
            <h3>{t('Platform Preferences')}</h3>

            <div className="setting-item">
              <label htmlFor="language">{t('Language')}</label>
              <select
                id="language"
                className="input-field"
                value={settings.platformPreferences?.language === 'es' ? 'es' : 'en'}
                onChange={(e) => updateSidebarPrefs({ language: e.target.value })}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
            </div>

            {caps.controlPanelConfig && (
              <div className="setting-item">
                <label htmlFor="controlPanelConfig">{t('Control Panel for Twitter config')}</label>
                <input
                  ref={controlPanelFileRef}
                  id="controlPanelConfig"
                  type="file"
                  accept=".json,.txt,application/json,text/plain"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void saveControlPanelFile(file);
                  }}
                />
                <div className="input-with-button">
                  <input
                    type="text"
                    readOnly
                    className="input-field"
                    value={settings.platformPreferences?.controlPanelConfig?.fileName ?? ''}
                    placeholder={t('No file selected')}
                    onClick={() => controlPanelFileRef.current?.click()}
                  />
                  <button
                    className="explore-button"
                    onClick={() => controlPanelFileRef.current?.click()}
                  >
                    {t('Browse')}
                  </button>
                  {settings.platformPreferences?.controlPanelConfig && (
                    <button className="explore-button" onClick={() => void downloadControlPanelConfig()}>
                      {t('Download')}
                    </button>
                  )}
                </div>
                <small>{t('The file is saved to your account and shared with your other devices. Download saves a copy.')}</small>
              </div>
            )}

            {caps.controlPanelConfig && (
              <div className="setting-item">
                <label htmlFor="youtubeConfig">{t('YouTube extension config')}</label>
                <input
                  ref={youtubeFileRef}
                  id="youtubeConfig"
                  type="file"
                  accept=".json,.txt,application/json,text/plain"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void saveControlPanelFile(file, 'youtubeConfig');
                  }}
                />
                <div className="input-with-button">
                  <input
                    type="text"
                    readOnly
                    className="input-field"
                    value={settings.platformPreferences?.youtubeConfig?.fileName ?? ''}
                    placeholder={t('No file selected')}
                    onClick={() => youtubeFileRef.current?.click()}
                  />
                  <button
                    className="explore-button"
                    onClick={() => youtubeFileRef.current?.click()}
                  >
                    {t('Browse')}
                  </button>
                  {settings.platformPreferences?.youtubeConfig && (
                    <button className="explore-button" onClick={() => void downloadControlPanelConfig('youtubeConfig')}>
                      {t('Download')}
                    </button>
                  )}
                </div>
                <small>{t('The file is saved to your account and shared with your other devices. Download saves a copy.')}</small>
              </div>
            )}

            {isAdmin && (caps.windowManagement || caps.openDirectory) && (
            <>
            <div className="setting-item">
              <label>{t('Enable Focus Windows')}</label>
              <div className="checkbox-group">
                <input
                  type="checkbox"
                  id="enableFocus"
                  checked={settings.platformPreferences?.enableFocusWindows !== false}
                  onChange={(e) => {
                    const prefs = settings.platformPreferences || {};
                    const newSettings = {
                      ...settings,
                      platformPreferences: {
                        ...prefs,
                        enableFocusWindows: e.target.checked,
                      },
                    };
                    setSettings(newSettings);
                  }}
                />
                <label htmlFor="enableFocus" style={{ marginLeft: '8px' }}>
                  {t('Allow clicking "Focus" to bring browser window to front')}
                </label>
              </div>
              <small>{t('When disabled, focus button will be hidden')}</small>
            </div>

            <div className="setting-item">
              <label>{t('Developer Mode')}</label>
              <div className="checkbox-group">
                <input
                  type="checkbox"
                  id="developerMode"
                  checked={settings.platformPreferences?.developerMode || false}
                  onChange={(e) => {
                    const prefs = settings.platformPreferences || {};
                    const newSettings = {
                      ...settings,
                      platformPreferences: {
                        ...prefs,
                        developerMode: e.target.checked,
                      },
                    };
                    setSettings(newSettings);
                  }}
                />
                <label htmlFor="developerMode" style={{ marginLeft: '8px' }}>
                  {t('Show developer options')}
                </label>
              </div>
              <small>{t('Shows advanced settings and debug options')}</small>
            </div>

            {settings.platformPreferences?.developerMode && getPlatformAPI().platform === 'win32' && (
              <>
                <div className="setting-item">
                  <label>{t('Windows Focus Method')}</label>
                  <select
                    value={settings.platformPreferences?.focusMethodWindows || 'auto'}
                    onChange={(e) => {
                      const prefs = settings.platformPreferences || {};
                      const newSettings = {
                        ...settings,
                        platformPreferences: {
                          ...prefs,
                          focusMethodWindows: e.target.value as 'auto' | 'winapi' | 'cdp',
                        },
                      };
                      setSettings(newSettings);
                    }}
                    className="input-field"
                  >
                    <option value="auto">{t('Auto (Windows API first, fallback to CDP)')}</option>
                    <option value="winapi">{t('Windows API (SetForegroundWindow only)')}</option>
                    <option value="cdp">{t('CDP (open/close tab - 100% reliable)')}</option>
                  </select>
                  <small>{t('How to focus the browser window on Windows (CDP only available with Chromium engine)')}</small>
                </div>
              </>
            )}

            {settings.platformPreferences?.developerMode && (
              <div className="setting-item">
                <label>{t('Debug Mode')}</label>
                <div className="checkbox-group">
                  <input
                    type="checkbox"
                    id="debugMode"
                    checked={settings.platformPreferences?.debugMode || false}
                    onChange={(e) => {
                      const prefs = settings.platformPreferences || {};
                      const newSettings = {
                        ...settings,
                        platformPreferences: {
                          ...prefs,
                          debugMode: e.target.checked,
                        },
                      };
                      setSettings(newSettings);
                    }}
                  />
                  <label htmlFor="debugMode" style={{ marginLeft: '8px' }}>
                    {t('Enable verbose logging in console')}
                  </label>
                </div>
                <small>{t('Useful for troubleshooting focus and process issues')}</small>
              </div>
             )}

            {settings.platformPreferences?.developerMode && (
              <div className="setting-item">
                <label>{t('Show Directory Button')}</label>
                <div className="checkbox-group">
                  <input
                    type="checkbox"
                    id="showDirectory"
                    checked={settings.platformPreferences?.showDirectory || false}
                    onChange={(e) => {
                      const prefs = settings.platformPreferences || {};
                      setSettings({
                        ...settings,
                        platformPreferences: {
                          ...prefs,
                          showDirectory: e.target.checked,
                        },
                      });
                    }}
                  />
                  <label htmlFor="showDirectory" style={{ marginLeft: '8px' }}>
                    {t('Show profile directory button on cards')}
                  </label>
                </div>
                <small>{t('Adds a button to open the profile folder in Finder / Explorer')}</small>
              </div>
             )}

            {settings.platformPreferences?.developerMode && (
              <div className="setting-item">
                <label>{t('Extensions Manager')}</label>
                <small style={{ display: 'block', marginBottom: '8px' }}>
                  {t('Auto-open extension store pages on first profile launch when not installed')}
                </small>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div className="checkbox-group">
                    <input
                      type="checkbox"
                      id="extUblock"
                      checked={settings.platformPreferences?.extensionsConfig?.ublockOriginLite || false}
                      onChange={(e) => {
                        const prefs = settings.platformPreferences || {};
                        const extConfig = prefs.extensionsConfig || {};
                        setSettings({
                          ...settings,
                          platformPreferences: {
                            ...prefs,
                            extensionsConfig: {
                              ...extConfig,
                              ublockOriginLite: e.target.checked,
                            },
                          },
                        });
                      }}
                    />
                    <label htmlFor="extUblock">
                      uBlock Origin Lite
                    </label>
                  </div>
                  <div className="checkbox-group">
                    <input
                      type="checkbox"
                      id="extTwitterControl"
                      checked={settings.platformPreferences?.extensionsConfig?.twitterControl || false}
                      onChange={(e) => {
                        const prefs = settings.platformPreferences || {};
                        const extConfig = prefs.extensionsConfig || {};
                        setSettings({
                          ...settings,
                          platformPreferences: {
                            ...prefs,
                            extensionsConfig: {
                              ...extConfig,
                              twitterControl: e.target.checked,
                            },
                          },
                        });
                      }}
                    />
                    <label htmlFor="extTwitterControl">
                      Control Panel for Twitter
                    </label>
                  </div>
                </div>
                <small>
                  {(settings.browserEngine || 'chromium') === 'chromium'
                    ? t('Opens Chrome Web Store pages for missing extensions')
                    : t('Opens Firefox Add-ons pages for missing extensions')}
                </small>
              </div>
            )}
            </>
            )}

           </div>

          <div className="settings-section">
             <h3>{t('Sidebar Configuration')}</h3>
             <p className="section-description">
               {t('Drag the items to reorder them and tick the ones you want to show. Items above Folders appear at the top of the sidebar, the rest at the bottom. Changes are saved automatically.')}
             </p>
             <button className="btn-secondary" onClick={() => setShowSidebarConfig(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
               <SettingsIcon size={16} /> {t('Configure')}
             </button>

             <h4 style={{ margin: '1.5rem 0 0.25rem' }}>{t('External Links')}</h4>
             <p className="section-description">
               {t('Add links to any web page and edit their address at any time. They appear in the External Links section of the sidebar. Drag them to reorder. Changes are saved automatically.')}
             </p>
             <button className="btn-secondary" onClick={() => setShowExternalLinks(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
               <LinkIcon size={16} /> {t('Manage')}
             </button>
           </div>

           {showExternalLinks && (
             <div className="modal-overlay" onClick={() => setShowExternalLinks(false)}>
               <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
                 <div className="modal-header">
                   <h2>{t('External Links')}</h2>
                   <button className="modal-close" onClick={() => setShowExternalLinks(false)}><X size={14} /></button>
                 </div>
                 <div className="modal-body" style={{ overflowY: 'auto' }}>
                   <ExternalLinksEditor
                     links={getSidebarLinks(settings.platformPreferences)}
                     onLinksChange={(sidebarLinks) => updateSidebarPrefs({ sidebarLinks })}
                     addButtonHost={linksFooterHost}
                   />
                 </div>
                 <div className="modal-footer" style={{ padding: '0.75rem 1.5rem' }}>
                   <div ref={setLinksFooterHost} style={{ display: 'contents' }} />
                   <button className="btn-secondary" onClick={() => setShowExternalLinks(false)}>{t('Done')}</button>
                 </div>
               </div>
             </div>
           )}

           {showSidebarConfig && (
             <div className="modal-overlay" onClick={() => setShowSidebarConfig(false)}>
               <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640, maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
                 <div className="modal-header">
                   <h2>{t('Sidebar Configuration')}</h2>
                   <button className="modal-close" onClick={() => setShowSidebarConfig(false)}><X size={14} /></button>
                 </div>
                 <div className="modal-body" style={{ overflowY: 'auto' }}>
             <SidebarOrderEditor
               order={normalizeSidebarOrder(settings.platformPreferences?.sidebarOrder)}
               visibility={{
                 dashboard: settings.platformPreferences?.showDashboard ?? true,
                 'post-helper': settings.platformPreferences?.showPostHelper ?? true,
                 'password-manager': settings.platformPreferences?.showPasswordManager ?? false,
                 'mail-manager': settings.platformPreferences?.showMailManager ?? false,
                 'shared-accounts': settings.platformPreferences?.showSharedAccounts ?? true,
                 'character-hub': settings.platformPreferences?.showCharacterHub ?? false,
                 'external-links': settings.platformPreferences?.showExternalLinks ?? true,
               }}
                onOrderChange={(sidebarOrder) => updateSidebarPrefs({ sidebarOrder })}
                onVisibilityChange={(id, visible) => {
                  const key = SIDEBAR_VISIBILITY_KEYS[id];
                  if (!key) return;
                  updateSidebarPrefs({ [key]: visible });
                }}
              />
                 </div>
                 <div className="modal-footer" style={{ padding: '0.75rem 1.5rem' }}>
                   <button className="btn-secondary" onClick={() => setShowSidebarConfig(false)}>{t('Done')}</button>
                 </div>
               </div>
             </div>
           )}

           {/* Extensions Section - DISABLED */}
           {/*
           <div className="settings-section">
             <h3>Extensions</h3>
             <p className="section-description">
               Select which extensions to automatically install on all profiles.
             </p>
             <div className="extensions-container">
               <div className="extension-item">
                 <div className="checkbox-group">
                   <input
                     type="checkbox"
                     id="ublockOriginLite"
                     checked={settings.platformPreferences?.extensionsConfig?.ublockOriginLite !== false}
                     onChange={(e) => {
                       const prefs = settings.platformPreferences || {};
                       const extConfig = prefs.extensionsConfig || {};
                       const newSettings = {
                         ...settings,
                         platformPreferences: {
                           ...prefs,
                           extensionsConfig: {
                             ...extConfig,
                             ublockOriginLite: e.target.checked,
                           },
                         },
                       };
                       setSettings(newSettings);
                     }}
                   />
                   <label htmlFor="ublockOriginLite" style={{ marginLeft: '8px' }}>
                     <strong>uBlock Origin Lite</strong>
                   </label>
                 </div>
                 <small>Lightweight ad blocker and privacy tool</small>
               </div>

               <div className="extension-item">
                 <div className="checkbox-group">
                   <input
                     type="checkbox"
                     id="twitterControl"
                     checked={settings.platformPreferences?.extensionsConfig?.twitterControl !== false}
                     onChange={(e) => {
                       const prefs = settings.platformPreferences || {};
                       const extConfig = prefs.extensionsConfig || {};
                       const newSettings = {
                         ...settings,
                         platformPreferences: {
                           ...prefs,
                           extensionsConfig: {
                             ...extConfig,
                             twitterControl: e.target.checked,
                           },
                         },
                       };
                       setSettings(newSettings);
                     }}
                   />
                   <label htmlFor="twitterControl" style={{ marginLeft: '8px' }}>
                     <strong>Control Panel for Twitter</strong>
                   </label>
                 </div>
                 <small>Enhance and control your Twitter experience</small>
               </div>
             </div>
           </div>
           */}

           <div className="settings-section">
             <h3>{t('Backup & Restore')}</h3>

             <div className="setting-item">
               <label>{t('Backup Profiles')}</label>
               <p className="section-description">
                 {t('Export all your profiles, extensions, and settings to a backup file. Export selected profiles only, or import a previously exported backup to restore everything.')}
               </p>
               <div className="backup-buttons">
                 <button
                   className="btn-primary"
                   onClick={handleExport}
                   disabled={isExporting}
                 >
                    {isExporting ? t('Exporting...') : <><Archive size={14} /> {t('Export All')}</>}
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() => setShowExportModal(true)}
                    disabled={isExporting}
                  >
                    <Archive size={14} /> {t('Export')}
                 </button>
                 <button
                   className="btn-secondary"
                   onClick={handleImport}
                   disabled={isImporting}
                 >
                    {isImporting ? t('Importing...') : <><FolderOpen size={14} /> {t('Import')}</>}
                 </button>
               </div>
             </div>

             <div className="setting-item">
               <label>{t('Backup Icons')}</label>
               <div className="checkbox-group">
                 <input
                   type="checkbox"
                   id="backupIcons"
                   checked={settings.backupIcons || false}
                   onChange={(e) => setSettings({ ...settings, backupIcons: e.target.checked })}
                 />
                 <label htmlFor="backupIcons" style={{ marginLeft: '8px' }}>
                   {t('Copy images to app data when a profile image is selected')}
                 </label>
               </div>
               <small>{t('Ensures images remain available even if the original files are moved or deleted')}</small>
               <button
                 className="btn-secondary"
                 onClick={handleDeleteBackedUpIcons}
                 disabled={isDeletingIcons}
                 style={{ marginTop: '0.5rem' }}
               >
                 {isDeletingIcons ? t('Deleting...') : t('Delete icons')}
               </button>
             </div>
           </div>

           <div className="settings-section danger-zone">
             <h3>{t('Danger Zone')}</h3>
             <p className="danger-description">
               {t('Clear all application data including profiles, folders, and settings. This action cannot be undone.')}
             </p>
             <button
              className="btn-danger"
              onClick={() => setShowClearConfirm(true)}
              disabled={isClearing}
            >
              {isClearing ? t('Clearing...') : t('Clear All Data')}
            </button>
          </div>
         </div>

        <div className="settings-actions" style={{ display: 'none' }}>
          <button className="btn-save-settings" onClick={handleSave} title={t('Save settings')}>
            <Floppy size={16} />
          </button>
        </div>

        {showClearConfirm && (
          <div className="modal-overlay" onClick={() => !isClearing && setShowClearConfirm(false)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
              <div className="modal-header">
                <h2>{t('Clear All Data?')}</h2>
                 <button className="modal-close" onClick={() => !isClearing && setShowClearConfirm(false)} disabled={isClearing}><X size={14} /></button>
              </div>
              <div className="modal-body">
                <p>{t('This will permanently delete:')}</p>
                <ul>
                  <li>{t('All profiles')}</li>
                  <li>{t('All folders')}</li>
                  <li>{t('All app settings')}</li>
                </ul>
                {user && (
                  <p className="warning">
                    {t('You are signed in: this will also delete them from your account and from your other devices.')}
                  </p>
                )}
                <p className="warning">
                  <strong>{t('This action cannot be undone.')}</strong>
                </p>
              </div>
              <div className="modal-footer">
                <button
                  className="btn-secondary"
                  onClick={() => setShowClearConfirm(false)}
                  disabled={isClearing}
                >
                  {t('Cancel')}
                </button>
                <button
                  className="btn-danger"
                  onClick={handleClearAllData}
                  disabled={isClearing}
                >
                  {isClearing ? t('Clearing...') : t('Yes, Clear All Data')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showExportModal && (
        <BackupSelectionModal
          mode="export"
          folders={folders}
          profiles={profiles}
          busy={isExporting}
          onAccept={handleExportSelected}
          onCancel={() => setShowExportModal(false)}
        />
      )}

      {pendingImport && (
        <BackupSelectionModal
          mode="import"
          folders={folders}
          inspection={pendingImport.inspection}
          busy={isImporting}
          onAccept={handleConfirmPartialImport}
          onCancel={() => setPendingImport(null)}
        />
      )}

      {showCreateModal && (
        <ProfileModal
          onClose={() => {
            setShowCreateModal(false);
            setCreatingFolderId(undefined);
          }}
          onSuccess={() => {
            setShowCreateModal(false);
            setCreatingFolderId(undefined);
            onSettingsChange();
          }}
          selectedFolderId={creatingFolderId}
          folders={folders}
        />
      )}

      {showCreateFolderModal && (
        <CreateFolderModal
          onClose={() => setShowCreateFolderModal(false)}
          onCreated={() => {
            setShowCreateFolderModal(false);
            onSettingsChange();
          }}
        />
      )}

      {editingProfile && (
        <ProfileModal
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
          onSuccess={() => {
            setEditingProfile(null);
            onSettingsChange();
          }}
          folders={folders}
        />
      )}

      {profileToDelete && (
        <DeleteConfirmModal
          title={t('Delete Profile')}
          itemName={profileToDelete.name}
          onConfirm={() => { handleDeleteProfileConfirm(profileToDelete.id); setProfileToDelete(null); }}
          onCancel={() => setProfileToDelete(null)}
        />
      )}
      </div>{/* settings-main */}
    </div>
  );
}
