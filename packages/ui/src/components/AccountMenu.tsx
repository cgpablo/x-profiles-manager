/**
 * AccountMenu - Avatar de la cuenta en la cabecera, con un menú para ver el usuario y cerrar sesión
 */

import { useContext, useEffect, useRef, useState } from 'react';
import { Bell, Share } from 'reicon-react';
import type { SyncStatus } from '@xpm/sync';
import { useAuth } from '../auth/AuthContext';
import { describeStep, timeAgo } from '../syncLabels';
import { t, useT } from '../i18n';
import { NavigationContext } from '../navigation';
import { getPlatformAPI } from '../platform';
import { DATA_SYNCED_EVENT } from '../dataEvents';
import { freshUnread } from '../notifications';
import type { BrowserProfile } from '@xpm/core';
import type { AccountUser } from '../auth/AuthContext';
import './AccountMenu.css';
import './Sharing.css';
import './NotificationBadge.css';

function describeSync(status: SyncStatus | null): string {
  if (!status) return '';
  if (status.state === 'syncing') return describeStep(status);
  if (status.state === 'offline') return t('Offline: changes will sync when you reconnect');
  if (status.state === 'error') return t('Sync error: {message}', { message: status.message });
  if (!status.lastSyncedAt) return t('Not synced yet');
  return t('Synced {time}', { time: timeAgo(status.lastSyncedAt) });
}

function Avatar({ user, large }: { user: AccountUser; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase();
  return (
    <span className={`account-avatar${large ? ' account-avatar-lg' : ''}`} aria-hidden="true">
      {user.avatarUrl && !failed ? (
        <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        initial
      )}
    </span>
  );
}

function NotificationBell() {
  const t = useT();
  const { syncStatus } = useAuth();
  const { goToSharedAccounts } = useContext(NavigationContext);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const pending = syncStatus?.pendingShares ?? 0;
  const [unreadProfiles, setUnreadProfiles] = useState<Array<{ profile: BrowserProfile; count: number }>>([]);

  // Perfiles con el círculo rojo (notificaciones pendientes de X), de más a menos
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const profiles = await getPlatformAPI().profiles.getAll();
        if (cancelled) return;
        setUnreadProfiles(
          profiles
            .map((profile) => ({ profile, count: freshUnread(profile) }))
            .filter((entry) => entry.count > 0)
            .sort((a, b) => b.count - a.count)
        );
      } catch {
        /* se reintenta en el siguiente aviso */
      }
    };
    void load();
    const interval = setInterval(load, 5000);
    window.addEventListener(DATA_SYNCED_EVENT, load);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener(DATA_SYNCED_EVENT, load);
    };
  }, []);

  /**
   * Abre el perfil en el navegador integrado de la app (webview) si ese es el que se usa; si no, enfoca su ventana. Con el
   * navegador integrado se lanza siempre: si el perfil ya estaba abierto allí, simplemente se muestra, y si solo estaba
   * abierto en un navegador externo, se abre en el webview en lugar de enfocar esa otra ventana.
   */
  const openProfile = async (profile: BrowserProfile) => {
    setOpen(false);
    try {
      const api = getPlatformAPI();
      const inApp = api.capabilities.browserView || (await api.settings.get()).browserMode === 'embedded';
      if (profile.isActive && !inApp) await api.launcher.focusWindow(profile.id);
      else await api.launcher.launch(profile.id);
    } catch (error) {
      console.error('Could not open the profile', error);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-avatar-btn account-bell-btn"
        onClick={() => setOpen((value) => !value)}
        title={t('Notifications')}
        aria-label={t('Notifications')}
        aria-expanded={open}
      >
        <Bell size={16} weight="Outline" />
        {(pending > 0 || unreadProfiles.length > 0) && <span className="account-avatar-badge" aria-hidden="true" />}
      </button>
      {open && (
        <div className="account-popover account-notifications">
          {pending > 0 && (
            <div className="account-notification-section">
              <Share size={12} weight="Outline" />
              <span>{t('Shared profiles')}</span>
            </div>
          )}
          {pending > 0 && (
            <button
              type="button"
              className="account-notification"
              onClick={() => {
                setOpen(false);
                goToSharedAccounts();
              }}
            >
              {pending === 1
                ? t('1 profile is waiting for you to accept. Click to manage your shared accounts.')
                : t('{count} profiles are waiting for you to accept. Click to manage your shared accounts.', { count: pending })}
            </button>
          )}
          {unreadProfiles.length > 0 && (
            <div className="account-notification-section">
              <Bell size={12} weight="Outline" />
              <span>{t('Profile notifications')}</span>
            </div>
          )}
          {unreadProfiles.map(({ profile, count }) => (
            <button
              key={profile.id}
              type="button"
              className="account-notification account-notification-profile"
              title={t('Open {name}', { name: profile.name })}
              onClick={() => openProfile(profile)}
            >
              <span className="account-notification-name">{profile.name}</span>
              <span className="notification-badge">{count > 99 ? '99+' : count}</span>
            </button>
          ))}
          {pending === 0 && unreadProfiles.length === 0 && (
            <p className="account-notification account-notification-empty">{t('No new notifications.')}</p>
          )}
        </div>
      )}
    </div>
  );
}

export default function AccountMenu() {
  const t = useT();
  const { user, signOut, syncStatus, syncNow } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await signOut();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const label = user.name ? `${user.name} (${user.email})` : user.email;

  return (
    <div className="account-cluster">
    <NotificationBell />
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-avatar-btn"
        onClick={() => setOpen((value) => !value)}
        title={label}
        aria-label={t('Account: {label}', { label })}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar user={user} />
      </button>
      {open && (
        <div className="account-popover" role="menu">
          <div className="account-popover-user">
            <Avatar user={user} large />
            <div className="account-popover-info">
              {user.name && <span className="account-popover-name">{user.name}</span>}
              <span className="account-popover-email">{user.email}</span>
            </div>
          </div>
          <div className={`account-popover-sync${syncStatus?.state === 'error' ? ' account-popover-sync-error' : ''}`}>
            <span>{describeSync(syncStatus)}</span>
            <button
              type="button"
              className="account-popover-sync-btn"
              onClick={() => void syncNow()}
              disabled={syncStatus?.state === 'syncing'}
            >
              {t('Sync now')}
            </button>
          </div>
          {!!syncStatus?.skippedImages && (
            <p className="account-popover-note">
              {syncStatus.skippedImages === 1
                ? t('1 profile image is not synced (the file is missing or could not be converted).')
                : t('{count} profile images are not synced (the file is missing or could not be converted).', { count: syncStatus.skippedImages })}
            </p>
          )}
          <button type="button" role="menuitem" className="account-popover-signout" onClick={handleSignOut} disabled={busy}>
            {busy ? t('Signing out…') : t('Sign out')}
          </button>
          {error && <p className="account-popover-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
    </div>
  );
}
