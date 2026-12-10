/**
 * AccountSwitchPrompt - Este dispositivo tiene datos de otra cuenta: hay que elegir qué hacer con ellos
 * antes de entrar y sincronizar, para no mezclar los datos de dos cuentas.
 */

import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';
import { getPlatformAPI } from '../platform';
import logo from '../assets/logo.png';
import './LoginScreen.css';

export default function AccountSwitchPrompt() {
  const t = useT();
  const { user, previousOwnerEmail, resolveOwnership, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = () =>
    run(async () => {
      await getPlatformAPI().backup.export();
      setMessage(t('Backup saved.'));
    });

  return (
    <main className="login-screen">
      <div className="login-card">
        <img className="login-logo" src={logo} alt="RP Buddy" />
        <h1 className="login-title">{t('Another account on this device')}</h1>
        <p className="login-subtitle">
          {t('The data on this device belongs to')} <strong>{previousOwnerEmail || t('another account')}</strong>{' '}
          {t('and you just signed in as')} <strong>{user?.email}</strong>. {t('What do you want to do with it?')}
        </p>

        <div className="login-options">
          <button
            className="login-option login-option-primary"
            disabled={busy}
            onClick={() => run(() => resolveOwnership('clear'))}
          >
            {t('Start with this account’s data')}
            <small>
              {t('Deletes the current profiles, folders, settings, passwords and emails from this device and downloads those of your account. Anything that is not in the other account’s cloud (passwords and emails are not synced yet) will be lost here.')}
            </small>
          </button>
          <button className="login-option" disabled={busy} onClick={() => run(() => resolveOwnership('keep'))}>
            {t('Upload this device’s data to this account')}
            <small>{t('The other account’s profiles and folders will move to yours and be merged with what you already have.')}</small>
          </button>
          <button className="login-option" disabled={busy} onClick={handleBackup}>
            {t('Save a backup first')}
            <small>{t('Exports everything currently on this device. Recommended before deleting.')}</small>
          </button>
        </div>

        {message && <p className="login-hint">{message}</p>}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="login-link" disabled={busy} onClick={() => run(signOut)}>
          {t('Sign out')}
        </button>
      </div>
    </main>
  );
}
