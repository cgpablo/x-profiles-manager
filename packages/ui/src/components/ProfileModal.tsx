/**
 * ProfileModal - Unified create/edit profile modal.
 * Create mode: profile prop is undefined.
 * Edit mode:   profile prop is a BrowserProfile object.
 */

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { getPlatformAPI } from '../platform';
import { useT } from '../i18n';
import { X, Folder } from 'reicon-react';
import type { BrowserProfile, ProfileLabel } from '@xpm/core';
import { LABEL_FACE, PROFILE_LABELS } from '../profileLabels';
import { usePlatformAPI, useCapabilities } from '../hooks/usePlatformAPI';
import { useModalClose } from '../hooks/useModalClose';
import ColorPicker from './ColorPicker';
import CreatePasswordModal from './CreatePasswordModal';
import CreateMailModal from './CreateMailModal';
import './CreateProfileModal.css';
import './CreatePasswordModal.css';
import './ProfileLabel.css';

interface PasswordEntry {
  id: string;
  name: string;
  profileIds: string[];
}

interface MailEntry {
  id: string;
  email: string;
  profileIds: string[];
}

interface ProfileModalProps {
  /** Pass a profile to enter edit mode; omit (or pass undefined) for create mode. */
  profile?: BrowserProfile;
  onClose: () => void;
  onSuccess: () => void;
  /** Pre-selected folder (create mode only). */
  selectedFolderId?: string | null | 'ungrouped';
  folders?: Array<{ id: string; name: string; icon: string }>;
}

export default function ProfileModal({
  profile,
  onClose,
  onSuccess,
  selectedFolderId,
  folders = [],
}: ProfileModalProps) {
  const t = useT();
  const isEdit = profile !== undefined;
  const platformAPI = usePlatformAPI();
  const caps = useCapabilities();
  // Mientras hay un modal de "nuevo" encima, este no debe cerrarse con Escape ni con clics fuera
  const [creating, setCreating] = useState<'password' | 'pin' | 'mail' | null>(null);
  const [allProfiles, setAllProfiles] = useState<BrowserProfile[]>([]);
  const modalRef = useModalClose({ onClose, isOpen: creating === null });

  // Profile fields
  const [name, setName] = useState(isEdit ? profile.name : '');
  const [color, setColor] = useState(isEdit ? profile.color : '#FF6B6B');
  const [imagePath, setImagePath] = useState(isEdit ? (profile.imagePath || '') : '');
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const [xAccount, setXAccount] = useState(isEdit ? (profile.xAccount || '') : '');
  const [folderId, setFolderId] = useState<string | undefined>(
    isEdit
      ? profile.folderId
      : (selectedFolderId && selectedFolderId !== 'ungrouped' ? selectedFolderId : undefined)
  );
  const [directoryPath, setDirectoryPath] = useState(isEdit ? (profile.directoryPath || '') : '');
  const [label, setLabel] = useState<ProfileLabel>(isEdit ? (profile.label ?? 'active') : 'active');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Password selector state
  const [passwords, setPasswords] = useState<PasswordEntry[]>([]);
  const [selectedPasswordId, setSelectedPasswordId] = useState<string | null>(null);
  const [initialPasswordId, setInitialPasswordId] = useState<string | null>(null);
  const [passwordSearch, setPasswordSearch] = useState('');
  const [passwordDropdownOpen, setPasswordDropdownOpen] = useState(false);

  // PIN selector state — links to a Password Manager entry too, but stored directly on the
  // profile (profile.pinPasswordId), independent of the regular Password link above.
  const [selectedPinPasswordId, setSelectedPinPasswordId] = useState<string | null>(
    isEdit ? (profile.pinPasswordId || null) : null
  );
  const [pinSearch, setPinSearch] = useState('');
  const [pinDropdownOpen, setPinDropdownOpen] = useState(false);

  // Mail selector state
  const [mails, setMails] = useState<MailEntry[]>([]);
  const [selectedMailId, setSelectedMailId] = useState<string | null>(null);
  const [initialMailId, setInitialMailId] = useState<string | null>(null);
  const [mailSearch, setMailSearch] = useState('');
  const [mailDropdownOpen, setMailDropdownOpen] = useState(false);

  // Folder dropdown state
  const [folderDropdownOpen, setFolderDropdownOpen] = useState(false);

  // Load existing image preview in edit mode
  useEffect(() => {
    if (isEdit && profile.imagePath) {
      getPlatformAPI().dialog.fileToDataUrl(profile.imagePath)
        .then(setImagePreviewUrl)
        .catch(() => setImagePreviewUrl(`file://${profile.imagePath}`));
    }
  }, []);

  // Load passwords and mails; in edit mode detect currently linked ones
  useEffect(() => {
    const loadData = async () => {
      try {
        const [allPasswords, allMails] = await Promise.all([
          getPlatformAPI().passwords.getAll(),
          getPlatformAPI().mails.getAll(),
        ]);
        setPasswords(allPasswords);
        setMails(allMails);

        if (isEdit) {
          const linkedPw = allPasswords.find(pw => pw.profileIds.includes(profile.id));
          if (linkedPw) {
            setSelectedPasswordId(linkedPw.id);
            setInitialPasswordId(linkedPw.id);
          }
          const linkedMail = allMails.find(m => m.profileIds.includes(profile.id));
          if (linkedMail) {
            setSelectedMailId(linkedMail.id);
            setInitialMailId(linkedMail.id);
          }
        }
      } catch (err) {
        console.error('Error loading passwords/mails:', err);
      }
    };
    loadData();
  }, []);

  const handleSelectImage = async () => {
    try {
      const files = await getPlatformAPI().dialog.openFile({
        filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'] }],
      });
      if (files && files.length > 0) {
        let finalPath = files[0];
        try {
          const settings = await getPlatformAPI().settings.get();
          if (settings?.backupIcons) {
            finalPath = await getPlatformAPI().icons.backup(files[0]);
          }
        } catch {
          // if settings/backup fails, continue with original path
        }
        setImagePath(finalPath);
        try {
          const dataUrl = await getPlatformAPI().dialog.fileToDataUrl(finalPath);
          setImagePreviewUrl(dataUrl);
        } catch {
          setImagePreviewUrl(`file://${finalPath}`);
        }
      }
    } catch (err) {
      console.error('Error selecting image:', err);
    }
  };

  const handleRemoveImage = () => {
    setImagePath('');
    setImagePreviewUrl('');
  };

  /** Link/unlink password and mail after the profile is saved. */
  const linkPasswordMail = async (profileId: string) => {
    // Password
    if (selectedPasswordId !== initialPasswordId) {
      if (initialPasswordId) {
        const oldPw = passwords.find(pw => pw.id === initialPasswordId);
        if (oldPw) {
          await getPlatformAPI().passwords.update(initialPasswordId, {
            profileIds: oldPw.profileIds.filter(id => id !== profileId),
          });
        }
      }
      if (selectedPasswordId) {
        const newPw = passwords.find(pw => pw.id === selectedPasswordId);
        if (newPw && !newPw.profileIds.includes(profileId)) {
          await getPlatformAPI().passwords.update(selectedPasswordId, {
            profileIds: [...newPw.profileIds, profileId],
          });
        }
      }
    }

    // Mail
    if (selectedMailId !== initialMailId) {
      if (initialMailId) {
        const oldMail = mails.find(m => m.id === initialMailId);
        if (oldMail) {
          await getPlatformAPI().mails.update(initialMailId, {
            profileIds: oldMail.profileIds.filter(id => id !== profileId),
          });
        }
      }
      if (selectedMailId) {
        const newMail = mails.find(m => m.id === selectedMailId);
        if (newMail && !newMail.profileIds.includes(profileId)) {
          await getPlatformAPI().mails.update(selectedMailId, {
            profileIds: [...newMail.profileIds, profileId],
          });
        }
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!name.trim()) {
      setError(t('Profile name is required'));
      setLoading(false);
      return;
    }

    if (!xAccount.trim()) {
      setError(t('X Account is required'));
      setLoading(false);
      return;
    }

    try {
      if (isEdit) {
        await platformAPI.profiles.update(profile.id, {
          name,
          color,
          xAccount: xAccount || undefined,
          folderId,
          imagePath: imagePath || undefined,
          directoryPath: directoryPath || undefined,
          pinPasswordId: selectedPinPasswordId || undefined,
          label,
        });
        await linkPasswordMail(profile.id);
      } else {
        const newProfile = await platformAPI.profiles.create(
          name, color, imagePath || '', xAccount || undefined, folderId, directoryPath || undefined
        );
        if (newProfile?.id) {
          if (selectedPinPasswordId) {
            await platformAPI.profiles.update(newProfile.id, { pinPasswordId: selectedPinPasswordId });
          }
          if (label !== 'active') {
            await platformAPI.profiles.update(newProfile.id, { label });
          }
          await linkPasswordMail(newProfile.id);
        }
      }
      onSuccess();
    } catch (err) {
      setError(String(err));
      setLoading(false);
    }
  };

  // Filtered dropdown options (exclude already selected)
  const filteredPasswords = passwords.filter(pw => {
    if (selectedPasswordId === pw.id) return false;
    if (!passwordSearch.trim()) return true;
    return pw.name.toLowerCase().includes(passwordSearch.toLowerCase());
  });

  const filteredPins = passwords.filter(pw => {
    if (selectedPinPasswordId === pw.id) return false;
    if (!pinSearch.trim()) return true;
    return pw.name.toLowerCase().includes(pinSearch.toLowerCase());
  });

  const filteredMails = mails.filter(m => {
    if (selectedMailId === m.id) return false;
    if (!mailSearch.trim()) return true;
    return m.email.toLowerCase().includes(mailSearch.toLowerCase());
  });

  const openCreate = async (kind: 'password' | 'pin' | 'mail') => {
    try {
      setAllProfiles(await getPlatformAPI().profiles.getAll());
    } catch {
      setAllProfiles([]);
    }
    setCreating(kind);
  };

  // Tras crear una entrada nueva se recarga la lista y se selecciona la que no existía antes
  const handleCreated = async () => {
    const kind = creating;
    setCreating(null);
    try {
      if (kind === 'mail') {
        const fresh = await getPlatformAPI().mails.getAll();
        const added = fresh.find((m) => !mails.some((o) => o.id === m.id));
        setMails(fresh);
        if (added) setSelectedMailId(added.id);
      } else {
        const fresh = await getPlatformAPI().passwords.getAll();
        const added = fresh.find((pw) => !passwords.some((o) => o.id === pw.id));
        setPasswords(fresh);
        if (added) (kind === 'pin' ? setSelectedPinPasswordId : setSelectedPasswordId)(added.id);
      }
    } catch (err) {
      console.error('Error reloading after create:', err);
    }
  };

  const selectedPassword = passwords.find(pw => pw.id === selectedPasswordId);
  const selectedPin = passwords.find(pw => pw.id === selectedPinPasswordId);
  const selectedMail = mails.find(m => m.id === selectedMailId);

  return (
    <div className="modal-overlay">
      <div className="modal-content profile-modal" ref={modalRef}>
        <div className="modal-header">
          <h2>{isEdit ? t('Edit Profile') : t('Create New Profile')}</h2>
          <button className="modal-close" onClick={onClose}><X size={14} weight="Outline" /></button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          {/* Name + X Account + Label in the same row */}
          <div className="form-row">
            <div className="form-group">
              <label>{t('Profile Name *')}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('e.g., Personal, Work, Brand A')}
                disabled={loading}
                autoFocus
              />
            </div>

            <div className="form-group">
              <label>{t('X Account *')}</label>
              <input
                type="text"
                value={xAccount}
                onChange={(e) => setXAccount(e.target.value)}
                placeholder={t('e.g., @yourhandle')}
                disabled={loading}
              />
            </div>

            <div className="form-group pl-field">
              <label>{t('Label')}</label>
              <div className="pl-segmented" role="radiogroup" aria-label={t('Profile label')}>
                {PROFILE_LABELS.map(({ id, name }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={label === id}
                    className={`pl-segment pl-label-${id}${label === id ? ' pl-segment-selected' : ''}`}
                    onClick={() => setLabel(id)}
                    disabled={loading}
                  >
                    {LABEL_FACE[id]} {t(name)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="form-group">
            <label>{t('Color')}</label>
            <ColorPicker
              value={color}
              onChange={setColor}
              disabled={loading}
            />
          </div>

          {/* Image + Folder row */}
          <div className="form-row">
            <div className="form-group">
              <label>{t('Profile Image')}</label>
              <div className="image-selector">
                {imagePreviewUrl && (
                  <div className="image-preview">
                    <img src={imagePreviewUrl} alt={t('Profile')} />
                  </div>
                )}
                <button
                  type="button"
                  className="btn-select-image"
                  onClick={handleSelectImage}
                  disabled={loading}
                >
                  {imagePath ? t('Change Image') : t('Select Image')}
                </button>
                {imagePath && (
                  <button
                    type="button"
                    className="btn-remove-image"
                    onClick={handleRemoveImage}
                    disabled={loading}
                  >
                    {t('Remove')}
                  </button>
                )}
              </div>
            </div>

            {folders.length > 0 && (
              <div className="form-group">
                <label>{t('Folder (optional)')}</label>
                <div className="folder-dropdown-wrapper">
                  <button
                    type="button"
                    className="folder-dropdown-trigger"
                    onClick={() => !loading && setFolderDropdownOpen((o) => !o)}
                    onBlur={() => setTimeout(() => setFolderDropdownOpen(false), 150)}
                    disabled={loading}
                  >
                    <span className="folder-dropdown-icon"><Folder size={14} /></span>
                    <span className="folder-dropdown-label">
                      {folderId
                        ? folders.find((f) => f.id === folderId)?.name ?? t('OTHERS')
                        : t('OTHERS')}
                    </span>
                    <span className="folder-dropdown-chevron">▾</span>
                  </button>
                  {folderDropdownOpen && (
                    <div className="folder-dropdown-menu">
                      <button
                        type="button"
                        className={`folder-dropdown-option${!folderId ? ' folder-dropdown-option--selected' : ''}`}
                        onMouseDown={() => {
                          setFolderId(undefined);
                          setFolderDropdownOpen(false);
                        }}
                      >
                        <span className="folder-dropdown-icon"><Folder size={14} /></span>
                        {t('OTHERS')}
                      </button>
                      {folders.map((folder) => (
                        <button
                          key={folder.id}
                          type="button"
                          className={`folder-dropdown-option${folderId === folder.id ? ' folder-dropdown-option--selected' : ''}`}
                          onMouseDown={() => {
                            setFolderId(folder.id);
                            setFolderDropdownOpen(false);
                          }}
                        >
                          <span className="folder-dropdown-icon"><Folder size={14} /></span>
                          {folder.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Directory path */}
          {caps.openDirectory && (
          <div className="form-group">
            <label>{t('Directory (optional)')}</label>
            <div className="directory-input-row">
              <input
                type="text"
                value={directoryPath}
                onChange={(e) => setDirectoryPath(e.target.value)}
                placeholder="/users/example/my-folder"
                disabled={loading}
              />
              <button
                type="button"
                className="btn-browse-dir"
                disabled={loading}
                onClick={async () => {
                  try {
                    const selected = await getPlatformAPI().system.selectDirectory();
                    if (selected) setDirectoryPath(selected);
                  } catch {
                    // cancelled or error — ignore
                  }
                }}
              >
                {t('Browse')}
              </button>
            </div>
          </div>
          )}

          {/* Password + Mail selectors */}
          <div className="pm-field-row">
            {/* Password selector */}
            <div className="pm-field-group">
              <label className="pm-field-label">{t('Password (optional)')}</label>
              {selectedPassword ? (
                <div className="pm-profile-chips">
                  <span className="pm-profile-chip">
                    {selectedPassword.name}
                    <button
                      type="button"
                      className="btn-pm-chip-remove"
                      onClick={() => setSelectedPasswordId(null)}
                      aria-label={t('Remove linked password')}
                    >
                      <X size={14} weight="Outline" />
                    </button>
                  </span>
                </div>
              ) : (
                <div className="pm-profile-search-wrapper">
                  <input
                    type="text"
                    className="pm-input"
                    value={passwordSearch}
                    onChange={(e) => setPasswordSearch(e.target.value)}
                    onClick={() => setPasswordDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setPasswordDropdownOpen(false), 150)}
                    placeholder={t('Search password...')}
                    disabled={loading}
                  />
                  {passwordDropdownOpen && (
                    <div className="pm-profile-dropdown pm-profile-dropdown-up">
                      <button
                        type="button"
                        className="pm-profile-option pm-profile-option-new"
                        onClick={() => {
                          void openCreate('password');
                          setPasswordDropdownOpen(false);
                          setPinDropdownOpen(false);
                          setMailDropdownOpen(false);
                        }}
                      >
                        {t('+ New')}
                      </button>
                      <div className="pm-profile-dropdown-divider" />
                      {filteredPasswords.length === 0 && (
                        <div className="pm-profile-dropdown-empty">
                          <span>{t('No matches')}</span>
                        </div>
                      )}
                      {filteredPasswords.slice(0, 8).map((pw) => (
                        <button
                          key={pw.id}
                          type="button"
                          className="pm-profile-option"
                          onClick={() => {
                            setSelectedPasswordId(pw.id);
                            setPasswordSearch('');
                            setPasswordDropdownOpen(false);
                          }}
                        >
                          {pw.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PIN selector — also links to a Password Manager entry, independently of Password */}
            <div className="pm-field-group">
              <label className="pm-field-label">{t('PIN (optional)')}</label>
              {selectedPin ? (
                <div className="pm-profile-chips">
                  <span className="pm-profile-chip">
                    {selectedPin.name}
                    <button
                      type="button"
                      className="btn-pm-chip-remove"
                      onClick={() => setSelectedPinPasswordId(null)}
                      aria-label={t('Remove linked PIN')}
                    >
                      <X size={14} weight="Outline" />
                    </button>
                  </span>
                </div>
              ) : (
                <div className="pm-profile-search-wrapper">
                  <input
                    type="text"
                    className="pm-input"
                    value={pinSearch}
                    onChange={(e) => setPinSearch(e.target.value)}
                    onClick={() => setPinDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setPinDropdownOpen(false), 150)}
                    placeholder={t('Search password...')}
                    disabled={loading}
                  />
                  {pinDropdownOpen && (
                    <div className="pm-profile-dropdown pm-profile-dropdown-up">
                      <button
                        type="button"
                        className="pm-profile-option pm-profile-option-new"
                        onClick={() => {
                          void openCreate('pin');
                          setPasswordDropdownOpen(false);
                          setPinDropdownOpen(false);
                          setMailDropdownOpen(false);
                        }}
                      >
                        {t('+ New')}
                      </button>
                      <div className="pm-profile-dropdown-divider" />
                      {filteredPins.length === 0 && (
                        <div className="pm-profile-dropdown-empty">
                          <span>{t('No matches')}</span>
                        </div>
                      )}
                      {filteredPins.slice(0, 8).map((pw) => (
                        <button
                          key={pw.id}
                          type="button"
                          className="pm-profile-option"
                          onClick={() => {
                            setSelectedPinPasswordId(pw.id);
                            setPinSearch('');
                            setPinDropdownOpen(false);
                          }}
                        >
                          {pw.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mail selector */}
            <div className="pm-field-group">
              <label className="pm-field-label">{t('Mail (optional)')}</label>
              {selectedMail ? (
                <div className="pm-profile-chips">
                  <span className="pm-profile-chip">
                    {selectedMail.email}
                    <button
                      type="button"
                      className="btn-pm-chip-remove"
                      onClick={() => setSelectedMailId(null)}
                      aria-label={t('Remove linked mail')}
                    >
                      <X size={14} weight="Outline" />
                    </button>
                  </span>
                </div>
              ) : (
                <div className="pm-profile-search-wrapper">
                  <input
                    type="text"
                    className="pm-input"
                    value={mailSearch}
                    onChange={(e) => setMailSearch(e.target.value)}
                    onClick={() => setMailDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setMailDropdownOpen(false), 150)}
                    placeholder={t('Search mail...')}
                    disabled={loading}
                  />
                  {mailDropdownOpen && (
                    <div className="pm-profile-dropdown pm-profile-dropdown-up">
                      <button
                        type="button"
                        className="pm-profile-option pm-profile-option-new"
                        onClick={() => {
                          void openCreate('mail');
                          setPasswordDropdownOpen(false);
                          setPinDropdownOpen(false);
                          setMailDropdownOpen(false);
                        }}
                      >
                        {t('+ New')}
                      </button>
                      <div className="pm-profile-dropdown-divider" />
                      {filteredMails.length === 0 && (
                        <div className="pm-profile-dropdown-empty">
                          <span>{t('No matches')}</span>
                        </div>
                      )}
                      {filteredMails.slice(0, 8).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className="pm-profile-option"
                          onClick={() => {
                            setSelectedMailId(m.id);
                            setMailSearch('');
                            setMailDropdownOpen(false);
                          }}
                        >
                          {m.email}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {error && <div className="error-message">{error}</div>}

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={loading}
            >
              {t('Cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={loading}>
              {isEdit
                ? (loading ? t('Updating...') : t('Update'))
                : (loading ? t('Creating...') : t('Create'))}
            </button>
          </div>
        </form>
      </div>
      {creating && createPortal(
        <div onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
          {creating === 'mail' ? (
            <CreateMailModal profiles={allProfiles} editingEntry={null} onClose={() => setCreating(null)} onSaved={handleCreated} />
          ) : (
            <CreatePasswordModal profiles={allProfiles} editingEntry={null} onClose={() => setCreating(null)} onSaved={handleCreated} />
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
