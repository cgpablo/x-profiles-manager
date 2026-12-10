/**
 * Dashboard Component - Vista con 2 columnas: folders y profiles
 */

import React, { useState, useEffect, useRef, useContext, useMemo } from 'react';
import { LABEL_FACE, PROFILE_LABELS, ProfileLabelFilterContext, folderLabelOf, isProfileVisible, profileScope } from '../profileLabels';
import { Pin, Share, Folder, Pen, Trash } from 'reicon-react';
import type { BrowserProfile, ProfileFolder, ProfileLabel } from '@xpm/core';
import { usePlatformAPI } from '../hooks/usePlatformAPI';
import Sidebar from './Sidebar';
import ProfileTab from './ProfileTab';
import Tooltip from './Tooltip';
import ProfileModal from './ProfileModal';
import CreateFolderModal from './CreateFolderModal';
import EditFolderModal from './EditFolderModal';
import DeleteConfirmModal from './DeleteProfileConfirmModal';
import './Dashboard.css';
import { useT } from '../i18n';
import { SHARED_GROUP, UNFILED_GROUPS, inFolder, inUnfiledGroup, isUnfiledGroup } from '../folderGroups';

interface DashboardProps {
  folders: ProfileFolder[];
  profiles: BrowserProfile[];
  selectedFolderId: string | null | 'ungrouped' | '__online__' | '__search__' | '__starred__';
  onSelectFolder: (folderId: string | null | 'ungrouped' | '__online__' | '__search__') => void;
  onProfilesChange: () => void;
  onFoldersChange: () => void;
  expandedFolders: Set<string>;
  onToggleFolder: (folderId: string) => void;
  expandedOthers: boolean;
  onToggleOthers: () => void;
  onGoToDashboard?: () => void;
  onGoToSettings?: () => void;
  onGoToFolders?: () => void;
  onOrderChange?: (orderedProfiles: Map<string | 'ungrouped', BrowserProfile[]>, orderedFolders: ProfileFolder[]) => void;
  activeStatuses?: Map<string, boolean>;
  onToggleAllFolders?: (expand: boolean) => void;
  showPasswordManager?: boolean;
  showMailManager?: boolean;
  showCharacterHub?: boolean;
  showDashboard?: boolean;
  showDirectory?: boolean;
  onGoToCharacterHub?: () => void;
  onGoToPasswordManager?: () => void;
  onGoToMailManager?: () => void;
}

export default function Dashboard({ folders, profiles: allProfiles, selectedFolderId, onSelectFolder, onProfilesChange, onFoldersChange, expandedFolders, onToggleFolder, expandedOthers, onToggleOthers, onGoToDashboard, onGoToSettings, onGoToFolders, onOrderChange, activeStatuses = new Map(), onToggleAllFolders, showPasswordManager = false, showMailManager = false, showCharacterHub = false, showDashboard = true, onGoToCharacterHub, onGoToPasswordManager, onGoToMailManager }: DashboardProps) {
  const t = useT();
  const platformAPI = usePlatformAPI();
  // Los perfiles con una etiqueta oculta no aparecen (el filtro se elige en el botón de etiquetas de la vista de carpetas)
  const { labelsFor } = useContext(ProfileLabelFilterContext);
  const profiles = useMemo(
    () => allProfiles.filter((p) => isProfileVisible(p, labelsFor(profileScope(p)))),
    [allProfiles, labelsFor]
  );
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedFolderForCreate, setSelectedFolderForCreate] = useState<string | undefined>(undefined);
  const [editingProfile, setEditingProfile] = useState<BrowserProfile | null>(null);
  const [profileToDelete, setProfileToDelete] = useState<BrowserProfile | null>(null);
  const [folderToDelete, setFolderToDelete] = useState<ProfileFolder | null>(null);
  const [editingFolder, setEditingFolder] = useState<ProfileFolder | null>(null);
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [orderedFolders, setOrderedFolders] = useState<ProfileFolder[]>([]);
  const [draggedFolderId, setDraggedFolderId] = useState<string | null>(null);
  const [draggedProfileId, setDraggedProfileId] = useState<string | null>(null);
  const [folderDragOverId, setFolderDragOverId] = useState<string | null>(null);
  const [folderDragOverPos, setFolderDragOverPos] = useState<'before' | 'after' | null>(null);
  const [profileDragOverId, setProfileDragOverId] = useState<string | null>(null);
  const [profileDragOverPos, setProfileDragOverPos] = useState<'before' | 'after' | null>(null);
  const [orderedProfiles, setOrderedProfiles] = useState<Map<string | 'ungrouped', BrowserProfile[]>>(new Map());
  const [activeTab, setActiveTab] = useState<'folders' | 'profiles'>('folders'); // Para tabs en pantallas estrechas
  const dragOverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Track profile IDs to detect add/delete vs status-only changes
  const prevProfileIdsRef = useRef<string>('');
  // Track folder assignment to detect move-to-folder changes
  const prevFolderAssignmentRef = useRef<string>('');

  // Initialize orderedFolders from folders prop (when folder IDs or folder data changes)
  useEffect(() => {
    const newIds = folders.map(f => f.id).join(',');
    const prevIds = orderedFolders.map(f => f.id).join(',');
    
    // Also check if any folder data (name, color, icon) changed
    const folderDataChanged = orderedFolders.some(oldFolder => {
      const newFolder = folders.find(f => f.id === oldFolder.id);
      return !newFolder || 
             oldFolder.name !== newFolder.name || 
             oldFolder.color !== newFolder.color || 
             oldFolder.icon !== newFolder.icon ||
             oldFolder.label !== newFolder.label;
    });
    
    if (newIds !== prevIds || folderDataChanged) {
      setOrderedFolders(folders);
    }
  }, [folders]);

  // Initialize orderedProfiles - preserve order on polling, only reset when IDs or folder list change
  useEffect(() => {
    const currentIds = profiles.map(p => p.id).sort().join(',');
    const idsChanged = currentIds !== prevProfileIdsRef.current;

    // Also detect when profiles move between folders
    const currentFolderAssignment = profiles.map(p => `${p.id}:${p.folderId || ''}`).sort().join('|');
    const folderAssignmentChanged = currentFolderAssignment !== prevFolderAssignmentRef.current;

    const activeFolders = orderedFolders.length > 0 ? orderedFolders : folders;
    const missingFolder = activeFolders.some(f => !orderedProfiles.has(f.id));

    if (idsChanged || folderAssignmentChanged || orderedProfiles.size === 0 || missingFolder) {
      // Profiles added/deleted or moved between folders: rebuild preserving existing order
      const profilesByFolder = new Map<string | 'ungrouped', BrowserProfile[]>();
      for (const folder of activeFolders) {
        const existing = orderedProfiles.get(folder.id) || [];
        const fresh = profiles.filter(p => p.folderId === folder.id);
        // Keep existing order, remove deleted, append new ones at end
        const reordered = [
          ...existing.filter(p => fresh.some(fp => fp.id === p.id)).map(p => fresh.find(fp => fp.id === p.id)!),
          ...fresh.filter(p => !existing.some(ep => ep.id === p.id)),
        ];
        profilesByFolder.set(folder.id, reordered);
      }
      for (const group of UNFILED_GROUPS) {
        const existingGroup = orderedProfiles.get(group.id) || [];
        const freshGroup = profiles.filter(p => inUnfiledGroup(p, group.id));
        const reorderedGroup = [
          ...existingGroup.filter(p => freshGroup.some(fp => fp.id === p.id)).map(p => freshGroup.find(fp => fp.id === p.id)!),
          ...freshGroup.filter(p => !existingGroup.some(ep => ep.id === p.id)),
        ];
        profilesByFolder.set(group.id, reorderedGroup);
      }
      setOrderedProfiles(profilesByFolder);
      prevProfileIdsRef.current = currentIds;
      prevFolderAssignmentRef.current = currentFolderAssignment;
    } else {
      // Only status/data changed: update profile objects in-place without changing order
      setOrderedProfiles(prev => {
        const updated = new Map(prev);
        for (const [key, folderProfiles] of updated.entries()) {
          updated.set(key, folderProfiles.map(p => profiles.find(fp => fp.id === p.id) || p));
        }
        return updated;
      });
    }
  }, [profiles, orderedFolders]);

  const handleDeleteProfile = async (profileId: string) => {
    try {
      await platformAPI.profiles.delete(profileId);
      onProfilesChange();
    } catch (error) {
      console.error('Error deleting profile:', error);
    }
  };

  const handleEditProfile = (profile: BrowserProfile) => {
    setEditingProfile(profile);
  };

  const handleToggleStar = async (profileId: string) => {
    const profile = profiles.find(p => p.id === profileId);
    if (!profile) return;
    try {
      await platformAPI.profiles.update(profileId, { starred: !profile.starred });
      onProfilesChange();
    } catch (error) {
      console.error('Error toggling star:', error);
    }
  };

  const handleToggleLock = async (profileId: string) => {
    const profile = profiles.find(p => p.id === profileId);
    if (!profile) return;
    try {
      // locked !== false means locked (undefined = locked by default). Toggle it.
      await platformAPI.profiles.update(profileId, { locked: profile.locked === false });
      onProfilesChange();
    } catch (error) {
      console.error('Error toggling lock:', error);
    }
  };

  // Acción rápida desde la tarjeta: asigna la etiqueta igual que en el modal de editar
  const handleChangeLabel = async (profileId: string, label: ProfileLabel) => {
    try {
      await platformAPI.profiles.update(profileId, { label });
      onProfilesChange();
    } catch (error) {
      console.error('Error changing label:', error);
    }
  };

  // Aquí se ven todas las carpetas, también las ocultas por el filtro, para poder cambiarles la etiqueta
  const handleChangeFolderLabel = async (folderId: string, label: ProfileLabel) => {
    try {
      await platformAPI.folders.update(folderId, { label });
      onFoldersChange();
    } catch (error) {
      console.error('Error changing folder label:', error);
    }
  };

  const handleFolderCreated = () => {
    setShowCreateFolderModal(false);
    onFoldersChange();
  };

  const handleFolderUpdated = () => {
    setEditingFolder(null);
    onFoldersChange();
  };

  const handleDeleteFolder = async (folderId: string) => {
    try {
      await platformAPI.folders.delete(folderId);
      onFoldersChange();
      if (selectedFolderId === folderId) {
        onSelectFolder('ungrouped');
      }
    } catch (error) {
      console.error('Error deleting folder:', error);
    }
  };

  const handleMoveProfileToFolder = async (profileId: string, folderId: string | undefined) => {
    try {
      await platformAPI.profiles.update(profileId, { folderId });
      onProfilesChange();
    } catch (error) {
      console.error('Error moving profile to folder:', error);
    }
  };

  const handleLaunchProfile = async (profileId: string) => {
    try {
      await platformAPI.launcher.launch(profileId, 'https://x.com');
      onProfilesChange();
    } catch (error) {
      console.error('Error launching profile:', error);
    }
  };

  const handleCloseProfile = async (profileId: string) => {
    try {
      await platformAPI.launcher.close(profileId);
      onProfilesChange();
    } catch (error) {
      console.error('Error closing profile:', error);
    }
  };

  const handleLaunchAll = async (folderId: string) => {
    const folderProfiles = orderedProfiles.get(folderId)?.length
      ? orderedProfiles.get(folderId)!
      : profiles.filter(p => inFolder(p, folderId));
    for (const profile of folderProfiles) {
      try {
        await platformAPI.launcher.launch(profile.id, 'https://x.com');
      } catch (error) {
        console.error('Error launching profile in browser:', profile.id, error);
      }
    }
    onProfilesChange();
  };

   const handleCloseAllInFolder = async (folderId: string | null) => {
     if (!folderId || typeof folderId !== 'string') {
       console.error('Invalid folderId for handleCloseAllInFolder:', folderId);
       return;
     }
     const folderProfiles = orderedProfiles.get(folderId)?.length
       ? orderedProfiles.get(folderId)!
       : profiles.filter(p => inFolder(p, folderId));
     for (const profile of folderProfiles) {
       if (activeStatuses.get(profile.id)) {
         try {
           await platformAPI.launcher.close(profile.id);
         } catch (error) {
           console.error('Error closing profile:', profile.id, error);
         }
       }
     }
     onProfilesChange();
   };

  const handleOpenAllInBrowser = async (folderId: string) => {
    const folderProfiles = orderedProfiles.get(folderId)?.length
      ? orderedProfiles.get(folderId)!
      : profiles.filter(p => inFolder(p, folderId));
    for (const profile of folderProfiles) {
      try {
        await platformAPI.launcher.launch(profile.id, 'https://x.com');
      } catch (error) {
        console.error('Error launching profile in browser:', profile.id, error);
      }
    }
    onProfilesChange();
  };

  // Drag and Drop Handlers for Folders
  const handleFolderDragStart = (e: React.DragEvent, folderId: string) => {
    setDraggedFolderId(folderId);
    e.dataTransfer!.effectAllowed = 'move';
    e.dataTransfer!.setData('text/plain', folderId);
  };

  const handleFolderDragOver = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'move';
    if (draggedFolderId === folderId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const isBefore = e.clientY < rect.top + rect.height / 2;
    setFolderDragOverId(folderId);
    setFolderDragOverPos(isBefore ? 'before' : 'after');
  };

  const handleFolderDragLeave = (e: React.DragEvent, folderId: string) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setFolderDragOverId((prev) => (prev === folderId ? null : prev));
    }
  };

  const handleFolderDrop = (e: React.DragEvent, targetFolderId: string) => {
    e.preventDefault();
    // Get the source folder ID from dataTransfer instead of state
    const sourceFolderId = e.dataTransfer?.getData('text/plain');

    if (sourceFolderId && sourceFolderId !== targetFolderId) {
      const sourceIndex = orderedFolders.findIndex((f) => f.id === sourceFolderId);
      if (sourceIndex !== -1) {
        const newOrder = [...orderedFolders];
        const [moved] = newOrder.splice(sourceIndex, 1);
        const targetIndex = newOrder.findIndex((f) => f.id === targetFolderId);
        if (targetIndex !== -1) {
          const insertAt = folderDragOverPos === 'after' ? targetIndex + 1 : targetIndex;
          newOrder.splice(insertAt, 0, moved);
          setOrderedFolders(newOrder);
          onOrderChange?.(orderedProfiles, newOrder);
        }
      }
    }
    setDraggedFolderId(null);
    setFolderDragOverId(null);
    setFolderDragOverPos(null);
  };

  const handleFolderDragEnd = () => {
    setDraggedFolderId(null);
    setFolderDragOverId(null);
    setFolderDragOverPos(null);
  };

  // Drag and Drop Handlers for Profiles
  const handleProfileDragStart = (e: React.DragEvent, profileId: string) => {
    setDraggedProfileId(profileId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', profileId);
  };

  const handleProfileDragOver = (e: React.DragEvent, profileId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedProfileId === profileId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const isBefore = e.clientY < rect.top + rect.height / 2;
    setProfileDragOverId(profileId);
    setProfileDragOverPos(isBefore ? 'before' : 'after');
  };

  const handleProfileDragLeave = (e: React.DragEvent, profileId: string) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setProfileDragOverId((prev) => (prev === profileId ? null : prev));
    }
  };

  const handleProfileDrop = (e: React.DragEvent, targetProfileId: string) => {
    e.preventDefault();
    const sourceProfileId = draggedProfileId;
    if (sourceProfileId && sourceProfileId !== targetProfileId && selectedFolderId) {
      const currentProfiles = orderedProfiles.get(selectedFolderId) || [];
      const sourceIndex = currentProfiles.findIndex((p) => p.id === sourceProfileId);
      if (sourceIndex !== -1) {
        const newProfiles = [...currentProfiles];
        const [moved] = newProfiles.splice(sourceIndex, 1);
        const targetIndex = newProfiles.findIndex((p) => p.id === targetProfileId);
        if (targetIndex !== -1) {
          const insertAt = profileDragOverPos === 'after' ? targetIndex + 1 : targetIndex;
          newProfiles.splice(insertAt, 0, moved);
          const newMap = new Map(orderedProfiles);
          newMap.set(selectedFolderId, newProfiles);
          setOrderedProfiles(newMap);
          onOrderChange?.(newMap, orderedFolders);
        }
      }
    }
    setDraggedProfileId(null);
    setProfileDragOverId(null);
    setProfileDragOverPos(null);
  };

  const handleProfileDragEnd = () => {
    setDraggedProfileId(null);
    setProfileDragOverId(null);
    setProfileDragOverPos(null);
  };

  // Calculate profile count by folder
  const profileCountByFolder = new Map<string | undefined, number>();
  for (const profile of profiles) {
    const folderId = profile.folderId ?? (profile.sharedFrom ? SHARED_GROUP : undefined);
    profileCountByFolder.set(folderId, (profileCountByFolder.get(folderId) || 0) + 1);
  }

  // Get profiles for selected folder — fall back to direct filtering if orderedProfiles not yet populated
  const selectedFolderProfiles = (() => {
    if (!selectedFolderId) return [];
    if (isUnfiledGroup(selectedFolderId)) {
      const fromOrdered = orderedProfiles.get(selectedFolderId);
      return fromOrdered?.length ? fromOrdered : profiles.filter(p => inUnfiledGroup(p, selectedFolderId));
    }
    const fromOrdered = orderedProfiles.get(selectedFolderId);
    return fromOrdered?.length ? fromOrdered : profiles.filter(p => inFolder(p, selectedFolderId));
  })();

  return (
    <div className="dashboard">
      <div className="dashboard-container">
        {/* Sidebar */}
         <Sidebar
             folders={orderedFolders}
              profiles={profiles}
              selectedFolderId={selectedFolderId}
              expandedFolders={expandedFolders}
              expandedOthers={expandedOthers}
              onSelectFolder={onSelectFolder}
              onToggleFolder={onToggleFolder}
              onToggleOthers={onToggleOthers}
             onCreateFolder={() => setShowCreateFolderModal(true)}
             onCreateProfile={(folderId) => {
               setSelectedFolderForCreate(folderId);
               setShowCreateModal(true);
             }}
             onEditFolder={setEditingFolder}
             onDeleteFolder={handleDeleteFolder}
             profileCountByFolder={profileCountByFolder}
              onLaunchProfile={handleLaunchProfile}
              onCloseProfile={handleCloseProfile}
              onOpenAllInBrowser={handleOpenAllInBrowser}
              activeStatuses={activeStatuses}
               onMoveProfileToFolder={handleMoveProfileToFolder}
                 onGoToDashboard={() => {}}
                    onGoToFolders={onGoToFolders}
                   onOpenSettings={onGoToSettings}
                   orderedProfiles={orderedProfiles}
                    onCloseAll={handleCloseAllInFolder}
                    onToggleAllFolders={onToggleAllFolders}
                    onEditProfile={(profile) => setEditingProfile(profile)}
                    onDeleteProfile={handleDeleteProfile}
                    onToggleStar={handleToggleStar}
                      showPasswordManager={showPasswordManager}
                      showMailManager={showMailManager}
                      showCharacterHub={showCharacterHub}
                      showDashboard={showDashboard}
                      onGoToCharacterHub={onGoToCharacterHub}
                      onGoToPasswordManager={onGoToPasswordManager}
                      onGoToMailManager={onGoToMailManager}
             />

          {/* Main Content - 2 Columns (or tabs on narrow screens) */}
          <div className="main-content">
            {/* Tab bar (visible only on narrow screens) */}
            <div className="tab-bar">
             <button
               className={`tab-button ${activeTab === 'folders' ? 'active' : ''}`}
               onClick={() => setActiveTab('folders')}
             >
               {t('Folders')}
             </button>
             <button
               className={`tab-button ${activeTab === 'profiles' ? 'active' : ''}`}
               onClick={() => setActiveTab('profiles')}
             >
               {t('Profiles')}
             </button>
           </div>

            {/* Left Column - Folders */}
            <div className={`folders-column ${activeTab === 'folders' ? 'active' : ''}`}>
              <div className="column-header">
                <p className="column-title">{t('Folders')} <span className="profile-count">{folders.length}</span></p>
                <Tooltip text={t('Create new folder')} position="left">
                 <button
                   className="btn-add-new"
                   onClick={() => setShowCreateFolderModal(true)}
                   aria-label={t('Create new folder')}
                 >
                   +
                 </button>
               </Tooltip>
             </div>

             {folders.length === 0 ? (
               <div className="empty-state">
                 <p>{t('No folders yet. Create one to organize your profiles.')}</p>
               </div>
             ) : (
               <div className="folders-list">
                   {/* OTHERS Card */}
                   {(profileCountByFolder.get(undefined) || 0) > 0 && (
                    <div
                      className={`folder-card others-card ${selectedFolderId === 'ungrouped' ? 'selected' : ''}`}
                      onClick={() => onSelectFolder('ungrouped')}
                    >
                       <div className="folder-card-header">
                         <div className="folder-info">
                            <span className="folder-icon"><Pin size={14} weight="Filled" /></span>
                           <h4>{t('OTHERS')}</h4>
                           <span className="profile-count">{profileCountByFolder.get(undefined) || 0}</span>
                         </div>
                       </div>
                      <div className="folder-color" style={{ backgroundColor: '#6b7280' }}></div>
                    </div>
                  )}

                  {/* SHARED Card */}
                  {(profileCountByFolder.get(SHARED_GROUP) || 0) > 0 && (
                    <div
                      className={`folder-card others-card ${selectedFolderId === SHARED_GROUP ? 'selected' : ''}`}
                      onClick={() => onSelectFolder(SHARED_GROUP)}
                    >
                      <div className="folder-card-header">
                        <div className="folder-info">
                          <span className="folder-icon"><Share size={14} weight="Outline" /></span>
                          <h4>{t('SHARED')}</h4>
                          <span className="profile-count">{profileCountByFolder.get(SHARED_GROUP) || 0}</span>
                        </div>
                      </div>
                      <div className="folder-color" style={{ backgroundColor: '#8b5cf6' }}></div>
                    </div>
                  )}

                  {/* Regular Folders */}
                  {orderedFolders.map((folder) => {
                    const showIndicator = folderDragOverId === folder.id && draggedFolderId !== folder.id;
                    return (
                    <React.Fragment key={folder.id}>
                      {showIndicator && folderDragOverPos === 'before' && (
                        <div className="drop-indicator" />
                      )}
                      <div
                        className={`folder-card ${draggedFolderId === folder.id ? 'dragging' : ''} ${selectedFolderId === folder.id ? 'selected' : ''}${folderLabelOf(folder) === 'inactive' ? ' folder-card-inactive' : ''}`}
                        draggable
                        onDragStart={(e) => handleFolderDragStart(e, folder.id)}
                        onDragOver={(e) => handleFolderDragOver(e, folder.id)}
                        onDragLeave={(e) => handleFolderDragLeave(e, folder.id)}
                        onDrop={(e) => handleFolderDrop(e, folder.id)}
                        onDragEnd={handleFolderDragEnd}
                        onClick={() => onSelectFolder(folder.id)}
                      >
                       <div className="folder-card-header">
                          <div className="folder-info">
                             <span className="folder-drag-handle" title={t('Drag to reorder')} aria-hidden="true">⠿</span>
                             <span className="folder-icon"><Folder size={14} weight="Outline" /></span>
                            <h4>{folder.name}</h4>
                            <span className="profile-count">{profileCountByFolder.get(folder.id) || 0}</span>
                          </div>
                            <div className="folder-actions">
                              <div className="label-switch" role="radiogroup" aria-label={t('Label of {name}', { name: folder.name })}>
                                {PROFILE_LABELS.map(({ id, name }) => {
                                  const selected = folderLabelOf(folder) === id;
                                  return (
                                    <button
                                      key={id}
                                      type="button"
                                      role="radio"
                                      aria-checked={selected}
                                      className={`label-badge label-badge-${id}${selected ? '' : ' label-badge-off'}`}
                                      title={selected ? t('{name} folder', { name: t(name) }) : t('Set as {name}', { name: t(name).toLowerCase() })}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!selected) void handleChangeFolderLabel(folder.id, id);
                                      }}
                                    >
                                      {LABEL_FACE[id]}
                                    </button>
                                  );
                                })}
                              </div>
                              <button
                                className="action-btn edit-btn"
                                onClick={() => setEditingFolder(folder)}
                                title={t('Edit')}
                              >
                                <Pen size={14} weight="Outline" />
                              </button>
                              <button
                                className="action-btn delete-btn"
                                onClick={() => setFolderToDelete(folder)}
                                title={t('Delete')}
                              >
                               <Trash size={14} weight="Outline" />
                             </button>
                           </div>
                        </div>
                       <div className="folder-color" style={{ backgroundColor: folder.color }}></div>
                     </div>
                     {showIndicator && folderDragOverPos === 'after' && (
                       <div className="drop-indicator" />
                     )}
                    </React.Fragment>
                    );
                  })}
               </div>
             )}
          </div>

            {/* Right Column - Profiles */}
            <div className={`profiles-column ${activeTab === 'profiles' ? 'active' : ''}`}>
              <div className="column-header">
                <p className="column-title">
                  {selectedFolderId ? (
                    <>{t('Profiles')} <span className="profile-count">{selectedFolderProfiles.length}</span></>
                  ) : t('No folder selected')}
                </p>
               {selectedFolderId && (
                 <Tooltip text={t('Create new profile')} position="left">
                   <button
                     className="btn-add-new"
                     onClick={() => setShowCreateModal(true)}
                     aria-label={t('Create new profile')}
                   >
                     +
                   </button>
                 </Tooltip>
               )}
             </div>

             {!selectedFolderId ? (
               <div className="empty-state">
                 <p>{t('No folder selected')}</p>
               </div>
             ) : selectedFolderProfiles.length === 0 ? (
               <div className="empty-state">
                 <p>
                   {selectedFolderId === SHARED_GROUP
                     ? t('Nobody has shared a profile with you yet.')
                     : selectedFolderId === 'ungrouped'
                     ? t('No ungrouped profiles yet.')
                     : t('No profiles in this folder.')}
                 </p>
               </div>
              ) : (
                  <div className="profiles-list">
                       {selectedFolderProfiles.map((profile) => {
                         const showIndicator = profileDragOverId === profile.id && draggedProfileId !== profile.id;
                         return (
                         <React.Fragment key={`${profile.id}-${profile.imagePath || 'no-image'}`}>
                           {showIndicator && profileDragOverPos === 'before' && (
                             <div className="drop-indicator" />
                           )}
                           <ProfileTab
                             profile={profile}
                             isActive={activeStatuses.get(profile.id) || false}
                             isSelected={false}
                             isDragging={draggedProfileId === profile.id}
                             onLaunch={() => handleLaunchProfile(profile.id)}
                             onClose={() => handleCloseProfile(profile.id)}
                               onDelete={() => setProfileToDelete(profile)}
                              onEdit={() => handleEditProfile(profile)}
                              onToggleStar={() => handleToggleStar(profile.id)}
                              onToggleLock={() => handleToggleLock(profile.id)}
                              onChangeLabel={(label) => handleChangeLabel(profile.id, label)}
                             onMoveToFolder={(folderId) => handleMoveProfileToFolder(profile.id, folderId)}
                             folders={folders}
                             onDragStart={(e) => handleProfileDragStart(e, profile.id)}
                             onDragOver={(e) => handleProfileDragOver(e, profile.id)}
                             onDragLeave={(e) => handleProfileDragLeave(e, profile.id)}
                             onDrop={(e) => handleProfileDrop(e, profile.id)}
                             onDragEnd={handleProfileDragEnd}
                             disableContextMenu={true}
                           />
                           {showIndicator && profileDragOverPos === 'after' && (
                             <div className="drop-indicator" />
                           )}
                         </React.Fragment>
                         );
                       })}
                 </div>
              )}
           </div>
        </div>
      </div>

       {/* Modals */}
       {showCreateModal && (
         <ProfileModal
           onClose={() => {
             setShowCreateModal(false);
             setSelectedFolderForCreate(undefined);
           }}
           onSuccess={() => {
             setShowCreateModal(false);
             setSelectedFolderForCreate(undefined);
             onProfilesChange();
           }}
           selectedFolderId={selectedFolderForCreate !== undefined ? selectedFolderForCreate : selectedFolderId}
           folders={folders}
         />
       )}

      {editingProfile && (
        <ProfileModal
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
          onSuccess={() => {
            setEditingProfile(null);
            onProfilesChange();
          }}
          folders={folders}
        />
      )}

      {showCreateFolderModal && (
        <CreateFolderModal
          onClose={() => setShowCreateFolderModal(false)}
          onCreated={handleFolderCreated}
        />
      )}

      {editingFolder && (
        <EditFolderModal
          folder={editingFolder}
          onClose={() => setEditingFolder(null)}
          onUpdated={handleFolderUpdated}
        />
      )}

      {profileToDelete && (
        <DeleteConfirmModal
          title={t('Delete Profile')}
          itemName={profileToDelete.name}
          onConfirm={() => { handleDeleteProfile(profileToDelete.id); setProfileToDelete(null); }}
          onCancel={() => setProfileToDelete(null)}
        />
      )}
      {folderToDelete && (
        <DeleteConfirmModal
          title={t('Delete Folder')}
          itemName={folderToDelete.name}
          onConfirm={() => { handleDeleteFolder(folderToDelete.id); setFolderToDelete(null); }}
          onCancel={() => setFolderToDelete(null)}
        />
      )}
    </div>
  );
}
