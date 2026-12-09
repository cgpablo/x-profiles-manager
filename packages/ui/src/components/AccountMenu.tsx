/**
 * AccountMenu - Avatar de la cuenta en la cabecera, con un menú para ver el usuario y cerrar sesión
 */

import { useEffect, useRef, useState } from 'react';
import type { SyncStatus } from '@xpm/sync';
import { useAuth } from '../auth/AuthContext';
import { describeStep, timeAgo } from '../syncLabels';
import type { AccountUser } from '../auth/AuthContext';
import './AccountMenu.css';
import './Sharing.css';

function describeSync(status: SyncStatus | null): string {
  if (!status) return '';
  if (status.state === 'syncing') return describeStep(status);
  if (status.state === 'offline') return 'Offline: changes will sync when you reconnect';
  if (status.state === 'error') return `Sync error: ${status.message}`;
  if (!status.lastSyncedAt) return 'Not synced yet';
  return `Synced ${timeAgo(status.lastSyncedAt)}`;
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

export default function AccountMenu() {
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
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-avatar-btn"
        onClick={() => setOpen((value) => !value)}
        title={label}
        aria-label={`Account: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar user={user} />
        {!!syncStatus?.pendingShares && <span className="account-avatar-badge" aria-hidden="true" />}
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
              Sync now
            </button>
          </div>
          {!!syncStatus?.pendingShares && (
            <p className="account-popover-note account-popover-note-info">
              {syncStatus.pendingShares === 1 ? '1 profile is' : `${syncStatus.pendingShares} profiles are`} waiting for you to
              accept. Open Settings → Sharing.
            </p>
          )}
          {!!syncStatus?.skippedImages && (
            <p className="account-popover-note">
              {syncStatus.skippedImages === 1 ? '1 profile image is' : `${syncStatus.skippedImages} profile images are`} not
              synced (the file is missing or could not be converted).
            </p>
          )}
          <button type="button" role="menuitem" className="account-popover-signout" onClick={handleSignOut} disabled={busy}>
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
          {error && <p className="account-popover-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
