/**
 * EncryptionSection - Cifrado extremo a extremo de contraseñas y correos (alta, desbloqueo, cambio de passphrase)
 */

import { useState } from 'react';
import { MIN_PASSPHRASE_LENGTH } from '@xpm/sync';
import type { SyncStatus } from '@xpm/sync';
import { useAuth } from '../auth/AuthContext';
import { useCapabilities } from '../hooks/usePlatformAPI';
import { useT } from '../i18n';
import { describeStep, summarizeActivity, timeAgo } from '../syncLabels';
import './EncryptionSection.css';

type Dialog = 'setup' | 'recovery-key' | 'change' | 'use-recovery' | null;

/** Estimación gruesa: longitud y variedad. Solo orienta; el mínimo real lo impone la longitud. */
function strengthOf(passphrase: string): { score: number; label: string; color: string } {
  let score = Math.min(passphrase.length / 20, 1) * 3;
  if (/[a-z]/.test(passphrase) && /[A-Z]/.test(passphrase)) score += 0.5;
  if (/\d/.test(passphrase)) score += 0.25;
  if (/[^A-Za-z0-9\s]/.test(passphrase)) score += 0.25;
  if (/\s/.test(passphrase)) score += 0.5; // frases con varias palabras
  const pct = Math.min(score / 4.5, 1);
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) return { score: Math.max(pct, 0.05), label: 'Too short', color: '#ef4444' };
  if (pct < 0.6) return { score: pct, label: 'OK', color: '#f59e0b' };
  return { score: pct, label: 'Strong', color: '#10b981' };
}

function PassphraseField({
  label,
  value,
  onChange,
  autoFocus,
  showStrength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  showStrength?: boolean;
}) {
  const t = useT();
  const strength = strengthOf(value);
  return (
    <div className="setting-item" style={{ marginBottom: 0 }}>
      <label>{label}</label>
      <input
        className="input-field"
        type="password"
        autoComplete="off"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
      />
      {showStrength && value && (
        <>
          <div className="encryption-strength" aria-hidden="true">
            <span style={{ width: `${strength.score * 100}%`, background: strength.color }} />
          </div>
          <p className="encryption-hint">{t(strength.label)}</p>
        </>
      )}
    </div>
  );
}

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/**
 * Qué está pasando con la sincronización, en directo. Con `since` solo se da por hecho un ciclo terminado
 * después de ese instante (para no enseñar como "listo" un ciclo anterior a lo que se acaba de activar).
 */
function SyncProgress({
  status,
  since,
  idleLabel,
  onRetry,
}: {
  status: SyncStatus | null;
  since?: number;
  idleLabel: string;
  onRetry?: () => void;
}) {
  const t = useT();
  const finished = status && status.state === 'idle' && (!since || (status.lastSyncedAt ?? 0) >= since);
  const summary = status ? summarizeActivity(status.lastActivity && (!since || status.lastActivity.at >= since) ? status.lastActivity : null) : '';

  if (!status || (!finished && status.state !== 'error' && status.state !== 'offline')) {
    return (
      <div className="sync-progress" role="status">
        <div className="sync-progress-row">
          <Spinner />
          <span>{status?.state === 'syncing' ? describeStep(status) : t('Starting…')}</span>
        </div>
      </div>
    );
  }

  if (status.state === 'error' || status.state === 'offline') {
    return (
      <div className="sync-progress sync-progress-error" role="alert">
        <div className="sync-progress-row">
          <span className="sync-progress-check">!</span>
          <span>{status.state === 'offline' ? t('You are offline. It will sync when you reconnect.') : status.message}</span>
        </div>
        {onRetry && (
          <div className="encryption-actions" style={{ marginTop: 0 }}>
            <button className="btn-secondary" onClick={onRetry}>{t('Try again')}</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sync-progress" role="status">
      <div className="sync-progress-row">
        <span className="sync-progress-check">✓</span>
        <span>{idleLabel}</span>
      </div>
      <div className="sync-progress-detail">
        {summary ? `${summary} · ` : ''}
        {timeAgo(status.lastSyncedAt)}
      </div>
    </div>
  );
}

function Modal({ title, onClose, busy, children, footer }: {
  title: string;
  onClose?: () => void;
  busy: boolean;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="modal-overlay" onClick={() => !busy && onClose?.()}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="modal-header">
          <h2>{title}</h2>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">{footer}</div>
      </div>
    </div>
  );
}

export default function EncryptionSection() {
  const t = useT();
  const { user, encryption, syncStatus, syncNow } = useAuth();
  const caps = useCapabilities();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [current, setCurrent] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const [enabledAt, setEnabledAt] = useState(0);

  if (!user || encryption.state === 'unknown') return null;

  const reset = () => {
    setDialog(null);
    setPassphrase('');
    setConfirm('');
    setCurrent('');
    setRecoveryInput('');
    setRecoveryKey('');
    setAcknowledged(false);
    setCopied(false);
    setError(null);
  };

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

  const passphraseProblem =
    passphrase.length < MIN_PASSPHRASE_LENGTH
      ? t('At least {count} characters', { count: MIN_PASSPHRASE_LENGTH })
      : passphrase !== confirm
        ? t('The passphrases do not match')
        : null;

  const handleEnable = () =>
    run(async () => {
      const startedAt = Date.now();
      const key = await encryption.enable(passphrase);
      setEnabledAt(startedAt);
      setRecoveryKey(key);
      setPassphrase('');
      setConfirm('');
      setDialog('recovery-key');
    });

  const handleUnlock = () =>
    run(async () => {
      await encryption.unlock(current);
      reset();
    });

  const handleUnlockWithRecovery = () =>
    run(async () => {
      await encryption.unlockWithRecoveryKey(recoveryInput);
      reset();
    });

  const handleChange = () =>
    run(async () => {
      await encryption.changePassphrase(current, passphrase);
      reset();
    });

  const copyRecoveryKey = async () => {
    await navigator.clipboard.writeText(recoveryKey).catch(() => {});
    setCopied(true);
  };

  const downloadRecoveryKey = () => {
    const blob = new Blob(
      [`${t('RP Buddy recovery key')}\n${user.email}\n\n${recoveryKey}\n\n${t('Keep this somewhere safe. Anyone with it (and access to your account) can read your passwords.')}\n`],
      { type: 'text/plain' }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rp-buddy-recovery-key.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="settings-section">
      <h3>{t('App sync')}</h3>

      {encryption.state === 'none' && (
        <div className="setting-item">
          <p className="section-description">
            {t('Sync your passwords and emails across your devices. They are encrypted on this device with a passphrase only you know, so nobody else can read them, not even us. Without it (or the recovery key) they cannot be recovered.')}
          </p>
          <button className="btn-primary" onClick={() => setDialog('setup')}>
            {t('Enable encrypted sync')}
          </button>
        </div>
      )}

      {encryption.state === 'locked' && (
        <div className="setting-item">
          <div className="encryption-status">
            <span className="encryption-dot encryption-dot-off" /> {t('Locked on this device')}
          </div>
          <p className="section-description">
            {t('This account has encrypted sync, but this device does not have the key yet. Enter your passphrase to sync passwords and emails here.')}
          </p>
          <div className="encryption-fields">
            <PassphraseField label={t('Passphrase')} value={current} onChange={setCurrent} />
          </div>
          <div className="encryption-actions">
            <button className="btn-primary" onClick={handleUnlock} disabled={busy || !current}>
              {busy ? t('Unlocking (this takes a few seconds)…') : t('Unlock')}
            </button>
            <button className="btn-secondary" onClick={() => setDialog('use-recovery')} disabled={busy}>
              {t('Use recovery key')}
            </button>
          </div>
          {error && dialog === null && <p className="encryption-error" role="alert">{error}</p>}
        </div>
      )}

      {encryption.state === 'unlocked' && (
        <div className="setting-item">
          <div className="encryption-status">
            <span className="encryption-dot encryption-dot-on" /> {t('Encrypted sync is on')}
          </div>
          <SyncProgress status={syncStatus} idleLabel={t('Passwords and emails are up to date')} onRetry={() => void syncNow()} />
          {!encryption.persisted && (
            <p className="encryption-hint">
              {t('This device cannot store the key securely, so you will be asked for the passphrase again next time.')}
            </p>
          )}
          <div className="encryption-actions">
            <button className="btn-secondary" onClick={() => setDialog('change')}>
              {t('Change passphrase')}
            </button>
            <button className="btn-secondary" onClick={() => run(encryption.lock)} disabled={busy}>
              {t('Lock on this device')}
            </button>
          </div>
          <p className="encryption-hint">
            {t('Locking removes the key from this device. Your local passwords stay, but they stop syncing until you unlock again.')}
          </p>
        </div>
      )}

      {dialog === 'setup' && (
        <Modal
          title={t('Enable encrypted sync')}
          onClose={reset}
          busy={busy}
          footer={
            <>
              <button className="btn-secondary" onClick={reset} disabled={busy}>{t('Cancel')}</button>
              <button className="btn-primary" onClick={handleEnable} disabled={busy || passphraseProblem !== null}>
                {busy ? t('Creating keys…') : t('Continue')}
              </button>
            </>
          }
        >
          <p>
            {t('Choose a passphrase. It never leaves this device, and')} <strong>{t('we cannot recover it')}</strong>. {t('A long phrase of several words works best.')}
          </p>
          <div className="encryption-fields">
            <PassphraseField label={t('Passphrase')} value={passphrase} onChange={setPassphrase} autoFocus showStrength />
            <PassphraseField label={t('Repeat passphrase')} value={confirm} onChange={setConfirm} />
          </div>
          {passphrase && passphraseProblem && <p className="encryption-hint">{passphraseProblem}</p>}
          {busy && (
            <div className="sync-progress" role="status">
              <div className="sync-progress-row">
                <Spinner />
                <span>{t('Creating your encryption keys…')}</span>
              </div>
              <div className="sync-progress-detail">{t('This takes a few seconds on purpose: it protects against guessing.')}</div>
            </div>
          )}
          {error && <p className="encryption-error" role="alert">{error}</p>}
        </Modal>
      )}

      {dialog === 'recovery-key' && (
        <Modal
          title={t('Save your recovery key')}
          busy={false}
          footer={
            <button className="btn-primary" onClick={reset} disabled={!acknowledged}>
              {t('Done')}
            </button>
          }
        >
          <div className="sync-progress">
            <div className="sync-progress-row">
              <span className="sync-progress-check">✓</span>
              <span>{t('Encryption keys created')}</span>
            </div>
          </div>
          <SyncProgress
            status={syncStatus}
            since={enabledAt}
            idleLabel={t('Passwords and emails encrypted and synced')}
            onRetry={() => void syncNow()}
          />
          <p>
            {t('If you forget your passphrase, this key is the')} <strong>{t('only')}</strong> {t('way to get your passwords back. It is shown just once. Store it somewhere safe, like a password manager or a printed copy.')}
          </p>
          <div className="recovery-key-box">{recoveryKey}</div>
          <div className="encryption-actions">
            <button className="btn-secondary" onClick={copyRecoveryKey}>{copied ? t('Copied') : t('Copy')}</button>
            {!caps.browserView && (
              <button className="btn-secondary" onClick={downloadRecoveryKey}>{t('Save as file')}</button>
            )}
          </div>
          <label className="recovery-ack">
            <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
            <span>{t('I have saved my recovery key')}</span>
          </label>
        </Modal>
      )}

      {dialog === 'use-recovery' && (
        <Modal
          title={t('Unlock with recovery key')}
          onClose={reset}
          busy={busy}
          footer={
            <>
              <button className="btn-secondary" onClick={reset} disabled={busy}>{t('Cancel')}</button>
              <button className="btn-primary" onClick={handleUnlockWithRecovery} disabled={busy || !recoveryInput.trim()}>
                {busy ? t('Unlocking…') : t('Unlock')}
              </button>
            </>
          }
        >
          <p>{t('Enter the recovery key you saved when you enabled encrypted sync.')}</p>
          <div className="encryption-fields">
            <input
              className="input-field"
              autoComplete="off"
              autoFocus
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-…"
              value={recoveryInput}
              onChange={(e) => setRecoveryInput(e.target.value)}
            />
          </div>
          {error && <p className="encryption-error" role="alert">{error}</p>}
        </Modal>
      )}

      {dialog === 'change' && (
        <Modal
          title={t('Change passphrase')}
          onClose={reset}
          busy={busy}
          footer={
            <>
              <button className="btn-secondary" onClick={reset} disabled={busy}>{t('Cancel')}</button>
              <button
                className="btn-primary"
                onClick={handleChange}
                disabled={busy || !current || passphraseProblem !== null}
              >
                {busy ? t('Changing…') : t('Change passphrase')}
              </button>
            </>
          }
        >
          <p>{t('Your passwords are not re-encrypted: only the key that protects them changes. Your recovery key keeps working.')}</p>
          <div className="encryption-fields">
            <PassphraseField label={t('Current passphrase')} value={current} onChange={setCurrent} autoFocus />
            <PassphraseField label={t('New passphrase')} value={passphrase} onChange={setPassphrase} showStrength />
            <PassphraseField label={t('Repeat new passphrase')} value={confirm} onChange={setConfirm} />
          </div>
          {passphrase && passphraseProblem && <p className="encryption-hint">{passphraseProblem}</p>}
          {error && <p className="encryption-error" role="alert">{error}</p>}
        </Modal>
      )}
    </div>
  );
}
