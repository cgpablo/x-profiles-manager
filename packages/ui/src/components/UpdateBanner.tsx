/**
 * UpdateBanner - Aviso de que hay una versión nueva en GitHub, con enlace a la descarga
 */

import { useEffect } from 'react';
import { getPlatformAPI } from '../platform';
import { dismissUpdate, runUpdateCheck, useUpdateState } from '../updates/updateStore';
import './UpdateBanner.css';

const RECHECK_MS = 60 * 60 * 1000;

export default function UpdateBanner() {
  const { update, dismissed, current } = useUpdateState();

  useEffect(() => {
    void runUpdateCheck();
    // La app puede estar abierta días: se vuelve a mirar cada hora (la caché evita consultar de más)
    const timer = setInterval(() => void runUpdateCheck(), RECHECK_MS);
    return () => clearInterval(timer);
  }, []);

  if (!update || dismissed) return null;

  const open = (url: string) => void getPlatformAPI().shell.openExternal(url);

  return (
    <div className="update-banner" role="status">
      <span className="update-banner-text">
        <strong>RP Buddy {update.version}</strong> is available{current ? ` (you have ${current})` : ''}.
      </span>
      <span className="update-banner-actions">
        <button className="update-banner-btn update-banner-primary" onClick={() => open(update.downloadUrl ?? update.url)}>
          Download
        </button>
        {update.downloadUrl && (
          <button className="update-banner-btn" onClick={() => open(update.url)}>
            What&apos;s new
          </button>
        )}
        <button className="update-banner-btn" onClick={dismissUpdate} aria-label="Dismiss until the next version">
          Later
        </button>
      </span>
    </div>
  );
}
