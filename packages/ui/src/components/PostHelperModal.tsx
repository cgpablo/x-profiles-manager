/**
 * PostHelperModal - Post Helper como modal dentro del navegador integrado (sin la barra lateral del gestor).
 * Se carga en una vista propia del navegador con `?view=post-helper`.
 */

import React, { useEffect, useState } from 'react';
import type { BrowserProfile, ProfileFolder } from '@xpm/core';
import { getPlatformAPI } from '../platform';
import { DATA_SYNCED_EVENT } from '../dataEvents';
import { setLanguage } from '../i18n';
import { applyTheme } from '../theme';
import PostHelperView from './PostHelperView';
import './PostHelperModal.css';

const close = () => (window as unknown as { xpmModal?: { close: () => void } }).xpmModal?.close();

export default function PostHelperModal() {
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [folders, setFolders] = useState<ProfileFolder[]>([]);

  const load = async () => {
    const api = getPlatformAPI();
    try {
      const [settings, list, folderList] = await Promise.all([api.settings.get(), api.profiles.getAll(), api.folders.getAll()]);
      applyTheme(settings.theme);
      setLanguage(settings.platformPreferences?.language);
      setProfiles([...list].sort((a, b) => ((a as any).orderIndex ?? 0) - ((b as any).orderIndex ?? 0)));
      setFolders(folderList);
    } catch (error) {
      console.error('Error loading Post Helper data:', error);
    }
  };

  useEffect(() => {
    void load();
    window.addEventListener(DATA_SYNCED_EVENT, load);
    return () => window.removeEventListener(DATA_SYNCED_EVENT, load);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="phm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="phm-card">
        <PostHelperView
          standalone
          onClose={close}
          folders={folders}
          profiles={profiles}
          selectedFolderId={null}
          onSelectFolder={() => {}}
          expandedFolders={new Set()}
          onToggleFolder={() => {}}
          expandedOthers={false}
          onToggleOthers={() => {}}
        />
      </div>
    </div>
  );
}
