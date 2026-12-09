/**
 * AccountMenu - Avatar de la cuenta en la cabecera, con un menú para ver el usuario y cerrar sesión
 */

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { AccountUser } from '../auth/AuthContext';
import './AccountMenu.css';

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
  const { user, signOut } = useAuth();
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
          <button type="button" role="menuitem" className="account-popover-signout" onClick={handleSignOut} disabled={busy}>
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
          {error && <p className="account-popover-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
