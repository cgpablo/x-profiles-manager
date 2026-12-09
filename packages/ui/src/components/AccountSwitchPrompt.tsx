/**
 * AccountSwitchPrompt - Este dispositivo tiene datos de otra cuenta: hay que elegir qué hacer con ellos
 * antes de entrar y sincronizar, para no mezclar los datos de dos cuentas.
 */

import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { getPlatformAPI } from '../platform';
import logo from '../assets/logo.png';
import './LoginScreen.css';

export default function AccountSwitchPrompt() {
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
      setMessage('Copia de seguridad guardada.');
    });

  return (
    <main className="login-screen">
      <div className="login-card">
        <img className="login-logo" src={logo} alt="RP Buddy" />
        <h1 className="login-title">Otra cuenta en este dispositivo</h1>
        <p className="login-subtitle">
          Los datos de este dispositivo pertenecen a <strong>{previousOwnerEmail || 'otra cuenta'}</strong> y acabas de
          entrar como <strong>{user?.email}</strong>. ¿Qué quieres hacer con ellos?
        </p>

        <div className="login-options">
          <button
            className="login-option login-option-primary"
            disabled={busy}
            onClick={() => run(() => resolveOwnership('clear'))}
          >
            Empezar con los datos de esta cuenta
            <small>
              Borra de este dispositivo los perfiles, carpetas, ajustes, contraseñas y correos actuales y descarga los
              de tu cuenta. Lo que no esté en la nube de la otra cuenta (contraseñas y correos todavía no se
              sincronizan) se perderá aquí.
            </small>
          </button>
          <button className="login-option" disabled={busy} onClick={() => run(() => resolveOwnership('keep'))}>
            Subir los datos de este dispositivo a esta cuenta
            <small>Los perfiles y carpetas de la otra cuenta pasarán a la tuya y se mezclarán con lo que ya tengas.</small>
          </button>
          <button className="login-option" disabled={busy} onClick={handleBackup}>
            Guardar una copia de seguridad antes
            <small>Exporta todo lo que hay ahora en este dispositivo. Recomendado antes de borrar.</small>
          </button>
        </div>

        {message && <p className="login-hint">{message}</p>}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="login-link" disabled={busy} onClick={() => run(signOut)}>
          Cerrar sesión
        </button>
      </div>
    </main>
  );
}
