/**
 * UpdateBanner - Aviso de que hay una versión nueva en GitHub. En Android la instala desde la propia app;
 * en el resto de plataformas lleva a la descarga.
 */

import { useEffect, useState } from 'react';
import { getPlatformAPI } from '../platform';
import { dismissUpdate, installAutoUpdate, runUpdateCheck, useUpdateState } from '../updates/updateStore';
import './UpdateBanner.css';

const RECHECK_MS = 60 * 60 * 1000;

export default function UpdateBanner() {
  const { update, dismissed, current, auto } = useUpdateState();
  const [installing, setInstalling] = useState(false);
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void runUpdateCheck();
    // La app puede estar abierta días: se vuelve a mirar cada hora (la caché evita consultar de más)
    const timer = setInterval(() => void runUpdateCheck(), RECHECK_MS);
    return () => clearInterval(timer);
  }, []);

  // Windows instalado con Setup: la app se actualiza sola, no se lleva a nadie a descargar nada
  if (auto) {
    if (dismissed) return null;
    if (auto.phase === 'downloading') {
      return (
        <div className="update-banner" role="status">
          <span className="update-banner-text">
            Downloading <strong>RP Buddy {auto.version}</strong>… {auto.percent ?? 0}%
          </span>
        </div>
      );
    }
    if (auto.phase === 'ready') {
      return (
        <div className="update-banner" role="status">
          <span className="update-banner-text">
            <strong>RP Buddy {auto.version}</strong> is ready to install{current ? ` (you have ${current})` : ''}. It will also install when you close the app.
          </span>
          <span className="update-banner-actions">
            <button className="update-banner-btn update-banner-primary" onClick={installAutoUpdate}>
              Restart now
            </button>
            <button className="update-banner-btn" onClick={dismissUpdate} aria-label="Dismiss until the next version">
              Later
            </button>
          </span>
        </div>
      );
    }
    return null;
  }

  if (!update || dismissed) return null;

  const api = getPlatformAPI();
  const open = (url: string) => void api.shell.openExternal(url);
  const installUpdate = api.system.installUpdate;
  const canInstall = !!installUpdate && !!update.downloadUrl;

  const install = async () => {
    if (!installUpdate || !update.downloadUrl) return;
    setInstalling(true);
    setPercent(0);
    setMessage(null);
    try {
      await installUpdate(update.downloadUrl, setPercent);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      setMessage(
        text === 'needs-permission'
          ? 'Allow "Install unknown apps" for RP Buddy in the settings that just opened, then tap Update again.'
          : text
      );
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="update-banner" role="status">
      <span className="update-banner-text">
        <strong>RP Buddy {update.version}</strong> is available{current ? ` (you have ${current})` : ''}.
        {installing && ` Downloading… ${percent}%`}
        {message && ` ${message}`}
      </span>
      <span className="update-banner-actions">
        {canInstall ? (
          <button className="update-banner-btn update-banner-primary" onClick={() => void install()} disabled={installing}>
            Update
          </button>
        ) : (
          <button className="update-banner-btn update-banner-primary" onClick={() => open(update.downloadUrl ?? update.url)}>
            Download
          </button>
        )}
        {update.downloadUrl && (
          <button className="update-banner-btn" onClick={() => open(update.url)}>
            What&apos;s new
          </button>
        )}
        <button className="update-banner-btn" onClick={dismissUpdate} aria-label="Dismiss until the next version" disabled={installing}>
          Later
        </button>
      </span>
    </div>
  );
}
