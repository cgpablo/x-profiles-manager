/**
 * AccountSection - Cuenta con la que se ha iniciado sesión y cierre de sesión (el login está en la pantalla de inicio)
 */

import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';

export default function AccountSection() {
  const t = useT();
  const { user, role, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="settings-section account-section">
      <h3>{t('Account')}</h3>
      <div className="setting-item">
        <div className="info-item">
          <strong>{t('Signed in as')}</strong>
          <span>{user.name ? `${user.name} (${user.email})` : user.email}</span>
        </div>
        <div className="info-item">
          <strong>{t('Role')}</strong>
          <span>{role === 'admin' ? t('Administrator') : role === 'user' ? t('User') : '…'}</span>
        </div>
        <div className="account-actions">
          <button className="btn-secondary" onClick={handleSignOut} disabled={busy}>
            {busy ? t('Signing out…') : t('Sign out')}
          </button>
        </div>
        {error && <p className="account-error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
