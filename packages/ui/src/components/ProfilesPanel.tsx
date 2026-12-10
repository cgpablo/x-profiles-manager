/**
 * ProfilesPanel Component - Panel principal mostrando perfiles
 */

import { useT } from '../i18n';
import React from 'react';
import { Folder, Pin, Share } from 'reicon-react';
import type { BrowserProfile, ProfileFolder } from '@xpm/core';
import ProfileTab from './ProfileTab';
import EmptyProfileCard from './EmptyProfileCard';
import { UNFILED_GROUPS, inUnfiledGroup, isUnfiledGroup } from '../folderGroups';
import './ProfilesPanel.css';

interface ProfilesPanelProps {
  profiles: BrowserProfile[];
  folders: ProfileFolder[];
  selectedFolderId: string | null | 'ungrouped' | '__online__' | '__search__';
  expandedFolders: Set<string>;
  expandedOthers?: boolean;
  activeProfileId: string | null;
  activeStatuses: Map<string, boolean>;
  onLaunchProfile: (profileId: string) => void;
  onCloseProfile: (profileId: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onEditProfile: (profile: BrowserProfile) => void;
  onCreateProfile: (folderId?: string | undefined) => void;
  onMoveProfileToFolder?: (profileId: string, folderId: string | undefined) => void;
  onSelectProfile?: (profile: BrowserProfile) => void;
  onToggleStar?: (profileId: string) => void;
  onToggleLock?: (profileId: string) => void;
  headerActions?: React.ReactNode;
  searchQuery?: string;
  /** En la búsqueda, mostrar solo este perfil (clic en un perfil de la barra lateral). */
  onlyProfileId?: string | null;
  showAddCard?: boolean;
  showDirectory?: boolean;
}

export default function ProfilesPanel({
  profiles,
  folders,
  selectedFolderId,
  expandedFolders,
  expandedOthers = true,
  activeProfileId,
  activeStatuses,
  onLaunchProfile,
  onCloseProfile,
  onDeleteProfile,
  onEditProfile,
  onCreateProfile,
  onMoveProfileToFolder,
  onSelectProfile,
  onToggleStar,
  onToggleLock,
  headerActions,
  searchQuery = '',
  onlyProfileId = null,
  showAddCard = true,
  showDirectory = false,
}: ProfilesPanelProps) {
  const t = useT();
  // Group profiles by folder
  const profilesByFolder = new Map<string | undefined, BrowserProfile[]>();
  for (const profile of profiles) {
    const folderId = profile.folderId;
    if (!folderId && profile.sharedFrom) continue;
    if (!profilesByFolder.has(folderId)) {
      profilesByFolder.set(folderId, []);
    }
    profilesByFolder.get(folderId)!.push(profile);
  }

  const unfolderredProfiles = profilesByFolder.get(undefined) || [];
  const sharedProfiles = profiles.filter(p => inUnfiledGroup(p, 'shared'));
  const folderObjects = new Map(folders.map(f => [f.id, f]));

  // Get profiles to display based on selection
  const getProfilesToDisplay = () => {
    if (selectedFolderId === '__online__') {
      return profiles.filter(p => activeStatuses.get(p.id) === true);
    }
    if (selectedFolderId === '__starred__') {
      return profiles.filter(p => p.starred === true);
    }
    if (selectedFolderId === '__search__') {
      if (onlyProfileId) return profiles.filter(p => p.id === onlyProfileId);
      const q = searchQuery.trim().toLowerCase();
      if (!q) return [];
      return profiles.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.xAccount && p.xAccount.toLowerCase().includes(q))
      );
    }
    if (isUnfiledGroup(selectedFolderId)) {
      return selectedFolderId === 'shared' ? sharedProfiles : unfolderredProfiles;
    }
    if (selectedFolderId) {
      return profilesByFolder.get(selectedFolderId) || [];
    }
    // Show all expanded folders + ungrouped (if expandedOthers is true)
    const allProfiles: BrowserProfile[] = [];
    if (expandedOthers) {
      allProfiles.push(...unfolderredProfiles, ...sharedProfiles);
    }
    for (const folder of folders) {
      if (expandedFolders.has(folder.id)) {
        allProfiles.push(...(profilesByFolder.get(folder.id) || []));
      }
    }
    return allProfiles;
  };

  const profilesToDisplay = getProfilesToDisplay();
  const title = selectedFolderId === '__online__'
    ? t('Active Profiles')
    : selectedFolderId === '__search__'
    ? t('Search')
    : selectedFolderId === 'ungrouped'
    ? t('OTHERS')
    : selectedFolderId === 'shared'
    ? t('SHARED')
    : selectedFolderId && folderObjects.has(selectedFolderId)
    ? folderObjects.get(selectedFolderId)!.name
    : t('All Profiles');

  return (
    <div className="profiles-panel">
      {headerActions && (
        <div className="panel-header">
          {headerActions}
        </div>
      )}
      {/* Scrollable Content */}
      <div className="panels-content">
        {/* When viewing a specific folder, OTHERS, or __online__ */}
        {selectedFolderId && (
          <>
            {/* Profiles Grid for specific folder */}
            {profilesToDisplay.length === 0 ? (
              <div className="empty-state">
                <h3>{t('No profiles')}</h3>
                <p>
                  {selectedFolderId === '__online__'
                    ? t('No active profiles at the moment')
                    : selectedFolderId === '__starred__'
                    ? t('No favorite profiles yet')
                    : selectedFolderId === '__search__'
                    ? t('No profiles match your search')
                    : selectedFolderId === 'ungrouped'
                    ? t('Create a profile to get started')
                    : t('This folder has no profiles yet')}
                </p>
                 {showAddCard && selectedFolderId !== '__online__' && selectedFolderId !== '__search__' && selectedFolderId !== '__starred__' && selectedFolderId !== 'shared' && (
                   <EmptyProfileCard 
                     onCreateProfile={() => {
                       const folderIdToCreate = selectedFolderId && !isUnfiledGroup(selectedFolderId) ? selectedFolderId : undefined;
                       onCreateProfile(folderIdToCreate);
                     }}
                   />
                 )}
              </div>
            ) : (
              <div className="profiles-grid">
                {profilesToDisplay.map((profile) => (
                  <ProfileTab
                    key={profile.id}
                     profile={profile}
                     isActive={activeStatuses.get(profile.id) || false}
                     onLaunch={() => onLaunchProfile(profile.id)}
                     onClose={() => onCloseProfile(profile.id)}
                     onDelete={() => onDeleteProfile(profile.id)}
                     onEdit={() => onEditProfile(profile)}
                      onToggleStar={onToggleStar ? () => onToggleStar(profile.id) : undefined}
                      onToggleLock={onToggleLock ? () => onToggleLock(profile.id) : undefined}
                     isSelected={activeProfileId === profile.id}
                     folders={folders}
                       onMoveToFolder={onMoveProfileToFolder ? (folderId) => onMoveProfileToFolder(profile.id, folderId) : undefined}
                         onSelect={onSelectProfile ? () => onSelectProfile(profile) : undefined}
                         showDirectory={showDirectory}
                       />
                 ))}
                 {showAddCard && selectedFolderId !== '__online__' && selectedFolderId !== '__search__' && selectedFolderId !== '__starred__' && selectedFolderId !== 'shared' && (
                  <EmptyProfileCard 
                    onCreateProfile={() => {
                      const folderIdToCreate = selectedFolderId && !isUnfiledGroup(selectedFolderId) ? selectedFolderId : undefined;
                      onCreateProfile(folderIdToCreate);
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}

        {/* When viewing "All" - show folder sections + OTHERS section */}
        {!selectedFolderId && (
          <>
            {/* OTHERS and SHARED sections */}
            {UNFILED_GROUPS.map((group) => {
              const groupProfiles = group.id === 'shared' ? sharedProfiles : unfolderredProfiles;
              return expandedOthers && groupProfiles.length > 0 && (
              <div key={group.id} className="folder-section">
                <div className="folder-section-header">
                   <span className="folder-icon">{group.id === 'shared' ? <Share size={14} weight="Outline" /> : <Pin size={14} weight="Filled" />}</span>
                  <span className="folder-name">{t(group.label)}</span>
                   <span className="profile-count">{groupProfiles.length}</span>
                  <div className="folder-section-color-strip" style={{ backgroundColor: group.color }} />
                </div>
                <div className="profiles-grid">
                   {groupProfiles.map((profile) => (
                     <ProfileTab
                       key={profile.id}
                       profile={profile}
                       isActive={activeStatuses.get(profile.id) || false}
                       onLaunch={() => onLaunchProfile(profile.id)}
                       onClose={() => onCloseProfile(profile.id)}
                       onDelete={() => onDeleteProfile(profile.id)}
                       onEdit={() => onEditProfile(profile)}
                        onToggleStar={onToggleStar ? () => onToggleStar(profile.id) : undefined}
                        onToggleLock={onToggleLock ? () => onToggleLock(profile.id) : undefined}
                       isSelected={activeProfileId === profile.id}
                       folders={folders}
                       onMoveToFolder={onMoveProfileToFolder ? (folderId) => onMoveProfileToFolder(profile.id, folderId) : undefined}
                       onSelect={onSelectProfile ? () => onSelectProfile(profile) : undefined}
                       showDirectory={showDirectory}
                      />
                   ))}
                   {showAddCard && group.id !== 'shared' && (
                     <EmptyProfileCard 
                       onCreateProfile={() => {
                         onCreateProfile(undefined);
                      }}
                    />
                  )}
                </div>
              </div>
              );
            })}

            {/* Folder sections */}
            {folders.map((folder) => {
              const folderProfiles = profilesByFolder.get(folder.id) || [];
              if (!expandedFolders.has(folder.id)) {
                return null;
              }

              return (
                <div key={folder.id} className="folder-section">
                  <div className="folder-section-header">
                    <span className="folder-icon"><Folder size={14} weight="Outline" /></span>
                    <span className="folder-name">{folder.name}</span>
                     <span className="profile-count">{folderProfiles.length}</span>
                    <div className="folder-section-color-strip" style={{ backgroundColor: folder.color }} />
                  </div>
                  <div className="profiles-grid">
                     {folderProfiles.map((profile) => (
                       <ProfileTab
                         key={profile.id}
                         profile={profile}
                         isActive={activeStatuses.get(profile.id) || false}
                         onLaunch={() => onLaunchProfile(profile.id)}
                         onClose={() => onCloseProfile(profile.id)}
                         onDelete={() => onDeleteProfile(profile.id)}
                         onEdit={() => onEditProfile(profile)}
                          onToggleStar={onToggleStar ? () => onToggleStar(profile.id) : undefined}
                          onToggleLock={onToggleLock ? () => onToggleLock(profile.id) : undefined}
                         isSelected={activeProfileId === profile.id}
                         folders={folders}
                         onMoveToFolder={onMoveProfileToFolder ? (folderId) => onMoveProfileToFolder(profile.id, folderId) : undefined}
                         onSelect={onSelectProfile ? () => onSelectProfile(profile) : undefined}
                         showDirectory={showDirectory}
                       />
                     ))}
                     {showAddCard && (
                       <EmptyProfileCard 
                         onCreateProfile={() => {
                           onCreateProfile(folder.id);
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {/* Empty state when no folders are expanded */}
            {!expandedOthers && !Array.from(expandedFolders).some(id => profilesByFolder.get(id)?.length ?? 0 > 0) && (
              <div className="empty-state">
                <h3>{t('No profiles')}</h3>
                <p>{t('Expand folders or create a profile to get started')}</p>
                {showAddCard && (
                  <EmptyProfileCard 
                    onCreateProfile={() => {
                      onCreateProfile(undefined);
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
