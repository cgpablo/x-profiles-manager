/**
 * AccountSection - Cuenta de RP Buddy (inicio de sesión con Google) en Settings
 */

import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';

export default function AccountSection() {
  const { configured, loading, user, signIn, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!configured) return null;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-section">
      <h3>Account</h3>
      <div className="setting-item">
        {loading ? (
          <p className="section-description">Checking session…</p>
        ) : user ? (
          <>
            <div className="info-item">
              <strong>Signed in as</strong>
              <span>{user.name ? `${user.name} (${user.email})` : user.email}</span>
            </div>
            <button className="btn-secondary" onClick={() => run(signOut)} disabled={busy}>
              {busy ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        ) : (
          <>
            <p className="section-description">
              Sign in with Google to link your profiles, folders and settings to your account.
            </p>
            <button className="btn-primary" onClick={() => run(signIn)} disabled={busy}>
              {busy ? 'Waiting for the browser…' : 'Sign in with Google'}
            </button>
          </>
        )}
        {error && <p className="section-description" role="alert" style={{ color: 'var(--danger, #f4212e)' }}>{error}</p>}
      </div>
    </div>
  );
}
