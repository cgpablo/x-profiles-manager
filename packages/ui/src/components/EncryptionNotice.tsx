/**
 * EncryptionNotice - Aviso en Password/Mail Manager cuando las contraseñas y correos no se sincronizan en este dispositivo
 */

import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';
import './EncryptionSection.css';

export default function EncryptionNotice({ onGoToSettings }: { onGoToSettings?: () => void }) {
  const t = useT();
  const { user, encryption } = useAuth();
  if (!user || (encryption.state !== 'none' && encryption.state !== 'locked')) return null;

  const message =
    encryption.state === 'none'
      ? t('Passwords and emails are only stored on this device. Enable encrypted sync in Settings to use them on your other devices.')
      : t('Encrypted sync is locked on this device. Unlock it in Settings to sync your passwords and emails.');

  return (
    <div className="encryption-notice" role="status">
      <span>{message}</span>
      {onGoToSettings && <button onClick={onGoToSettings}>{t('Open Settings')}</button>}
    </div>
  );
}
