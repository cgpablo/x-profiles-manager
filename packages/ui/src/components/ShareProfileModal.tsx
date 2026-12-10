/**
 * ShareProfileModal - Comparte un perfil con otra persona (solo lectura, con caducidad) y gestiona sus repartos
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  SHARE_DURATIONS,
  listOutgoing,
  listShareCandidates,
  lookupRecipient,
  revokeShare,
  setShareDuration,
  shareProfile,
} from '@xpm/sync';
import type { OutgoingShare, Recipient, ShareCandidate, ShareDuration } from '@xpm/sync';
import { X } from 'reicon-react';
import type { BrowserProfile } from '@xpm/core';
import { SHARES_CHANGED_EVENT, useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';
import { getPlatformAPI } from '../platform';
import { durationOf, expiryLabel } from '../sharing/format';
import './CreateProfileModal.css';
import './CreatePasswordModal.css';
import './Sharing.css';

interface Props {
  profile: BrowserProfile;
  onClose: () => void;
}

export default function ShareProfileModal({ profile, onClose }: Props) {
  const t = useT();
  const { user, encryption, getDek, syncNow } = useAuth();
  const [email, setEmail] = useState('');
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [duration, setDuration] = useState<ShareDuration>('24h');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ShareCandidate[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [shares, setShares] = useState<OutgoingShare[]>([]);
  const [contents, setContents] = useState({ passwords: [] as string[], mails: [] as string[], pin: false });

  const userId = user?.id;

  const loadShares = useCallback(async () => {
    if (!userId) return;
    try {
      setShares(await listOutgoing(userId, profile.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [userId, profile.id]);

  useEffect(() => {
    void loadShares();
    window.addEventListener(SHARES_CHANGED_EVENT, loadShares);
    return () => window.removeEventListener(SHARES_CHANGED_EVENT, loadShares);
  }, [loadShares]);

  useEffect(() => {
    listShareCandidates().then(setCandidates).catch(() => setCandidates([]));
  }, []);

  const alreadyShared = useMemo(() => new Set(shares.map((sh) => sh.recipientEmail.toLowerCase())), [shares]);
  const filteredCandidates = useMemo(() => {
    const q = email.trim().toLowerCase();
    return candidates.filter(
      (c) =>
        !alreadyShared.has(c.email.toLowerCase()) &&
        (!q || c.email.toLowerCase().includes(q) || (c.displayName ?? '').toLowerCase().includes(q))
    );
  }, [candidates, email, alreadyShared]);

  const pickCandidate = (c: ShareCandidate) => {
    setEmail(c.email);
    setDropdownOpen(false);
    run(async () => {
      setRecipient(await lookupRecipient(c.email));
    });
  };

  // Lo que viaja con el perfil: sus contraseñas, su PIN y sus correos vinculados
  useEffect(() => {
    const api = getPlatformAPI();
    Promise.all([api.passwords.getAll().catch(() => []), api.mails.getAll().catch(() => [])]).then(([passwords, mails]) => {
      const linked = passwords.filter((p) => p.profileIds.includes(profile.id)).map((p) => p.id);
      const pin = !!profile.pinPasswordId && passwords.some((p) => p.id === profile.pinPasswordId);
      setContents({
        passwords: pin && profile.pinPasswordId ? [...new Set([...linked, profile.pinPasswordId])] : linked,
        mails: mails.filter((m) => m.profileIds.includes(profile.id)).map((m) => m.id),
        pin,
      });
    });
  }, [profile.id, profile.pinPasswordId]);

  const hasSecrets = contents.passwords.length > 0 || contents.mails.length > 0;
  const needsUnlock = hasSecrets && encryption.state !== 'unlocked';
  const lines = useMemo(() => {
    const items = [t('the profile (name, picture, X account, character info)')];
    const logins = contents.passwords.length - (contents.pin ? 1 : 0);
    if (logins > 0) items.push(logins === 1 ? t('1 password') : t('{count} passwords', { count: logins }));
    if (contents.pin) items.push(t('the recovery PIN'));
    if (contents.mails.length > 0) items.push(contents.mails.length === 1 ? t('1 email') : t('{count} emails', { count: contents.mails.length }));
    return items.join(', ');
  }, [contents, t]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLookup = () =>
    run(async () => {
      setRecipient(await lookupRecipient(email));
    });

  const handleShare = () =>
    run(async () => {
      if (!user || !recipient) return;
      const dek = getDek() ?? (hasSecrets ? null : new Uint8Array(32));
      if (!dek) throw new Error(t('Unlock encrypted sync in Settings to share passwords.'));
      // Lo que se comparte tiene que estar ya en la nube: se pone al día antes
      await syncNow();
      await shareProfile({
        ownerId: user.id,
        dek,
        profileId: profile.id,
        recipient,
        duration,
        passwordIds: contents.passwords,
        mailIds: contents.mails,
      });
      setNotice(t('Shared with {name}. They will see it as soon as they accept it.', { name: recipient.displayName || email }));
      setRecipient(null);
      setEmail('');
      await loadShares();
    });

  // Escape cierra el diálogo (salvo mientras se está compartiendo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  if (!user) return null;

  // Va al <body>: este diálogo se abre desde la tarjeta del perfil, que se desplaza al pasar el ratón (transform).
  // Dentro de ella, un `position: fixed` se colocaría respecto a la tarjeta y parpadearía.
  return createPortal(
    <div
      className="modal-overlay"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onClose();
      }}
      // React propaga los eventos de un portal por el árbol de la tarjeta: se cortan para que no abran su menú
      // contextual ni su arrastre mientras el diálogo está abierto
      onContextMenu={(e) => e.stopPropagation()}
      onDragStart={(e) => e.stopPropagation()}
      onDragOver={(e) => e.stopPropagation()}
      onDrop={(e) => e.stopPropagation()}
    >
      <div className="modal-content profile-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <h2>{t('Share “{name}”', { name: profile.name })}</h2>
          <button className="modal-close" onClick={onClose} disabled={busy} aria-label={t('Close')}><X size={14} weight="Outline" /></button>
        </div>
        <div className="modal-form">
          <p>
            {t('The other person can open this profile and log in to it, but cannot edit it. Only you can change or stop sharing. Make sure you trust them: anyone who can log in can also see the credentials.')}
          </p>
          <div className="share-contents">
            <strong>{t('Shared:')}</strong> {lines}. <strong>{t('Not shared:')}</strong> {t('your folder structure and drafts.')}
          </div>

          {needsUnlock && (
            <p className="share-error" role="alert">
              {t('This profile has passwords or emails. Enable or unlock encrypted sync in Settings first, so they can be shared securely.')}
            </p>
          )}

          {!needsUnlock && (
            <>
              <div className="pm-field-group" style={{ marginBottom: '0.75rem' }}>
                <label className="pm-field-label">{t('Share with')}</label>
                <div className="share-inline">
                  <div className="pm-profile-search-wrapper" style={{ flex: 1 }}>
                    <input
                      className="pm-input"
                      type="text"
                      placeholder={t('Search by name or email…')}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setRecipient(null);
                        setError(null);
                        setDropdownOpen(true);
                      }}
                      onClick={() => setDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setDropdownOpen(false), 150)}
                      onKeyDown={(e) => e.key === 'Enter' && email.trim() && !busy && handleLookup()}
                      disabled={busy}
                    />
                    {dropdownOpen && filteredCandidates.length === 0 && !email.trim() && (
                      <div className="pm-profile-dropdown">
                        <div className="pm-profile-dropdown-empty">
                          <span>
                            {candidates.length === 0
                              ? t('Nobody else is available yet. They need to sign in to RP Buddy and enable encrypted sync first.')
                              : t('Everyone available already has this profile.')}
                          </span>
                        </div>
                      </div>
                    )}
                    {dropdownOpen && filteredCandidates.length > 0 && (
                      <div className="pm-profile-dropdown">
                        {filteredCandidates.slice(0, 8).map((c) => (
                          <button key={c.userId} type="button" className="pm-profile-option share-candidate" onClick={() => pickCandidate(c)}>
                            <span>{c.displayName || c.email}</span>
                            {c.displayName && <span className="share-candidate-email">{c.email}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button className="share-btn" onClick={handleLookup} disabled={busy || !email.trim()}>
                    {t('Find')}
                  </button>
                </div>
              </div>

              {recipient && (
                <>
                  <div className="share-contents">
                    <strong>{recipient.displayName || email}</strong> {t('found. Safety code:')}{' '}
                    <span className="share-code">{recipient.safetyCode}</span>
                    <br />
                    {t('Ask them to confirm this code (they can see it in their RP Buddy) to be sure it is really them.')}
                  </div>
                  <div className="setting-item" style={{ marginBottom: '0.75rem' }}>
                    <label>{t('For how long?')}</label>
                    <select className="share-select" value={duration} onChange={(e) => setDuration(e.target.value as ShareDuration)}>
                      {SHARE_DURATIONS.map((d) => (
                        <option key={d.value} value={d.value}>{t(d.label)}</option>
                      ))}
                    </select>
                  </div>
                  <button className="btn-primary" onClick={handleShare} disabled={busy}>
                    {busy ? t('Sharing…') : t('Share profile')}
                  </button>
                </>
              )}
            </>
          )}

          {notice && <p className="share-ok" role="status">{notice}</p>}
          {error && <p className="share-error" role="alert">{error}</p>}

          <h3 style={{ margin: '1.25rem 0 0.25rem', fontSize: '0.95rem' }}>{t('Currently shared with')}</h3>
          {shares.length === 0 ? (
            <p className="share-empty">{t('Nobody yet.')}</p>
          ) : (
            <div className="share-list">
              {shares.map((share) => (
                <div key={share.id} className="share-row">
                  <div className="share-row-info">
                    <span className="share-row-title">{share.recipientName || share.recipientEmail}</span>
                    <span className="share-row-meta">
                      {share.recipientEmail} · {share.status === 'pending' ? t('waiting for them to accept') : t('accepted')} ·{' '}
                      {expiryLabel(share.expiresAt)}
                    </span>
                  </div>
                  <div className="share-row-actions">
                    <select
                      className="share-select"
                      value={durationOf(share.expiresAt)}
                      disabled={busy}
                      onChange={(e) =>
                        run(async () => {
                          await setShareDuration(share.id, e.target.value as ShareDuration);
                          await loadShares();
                        })
                      }
                      aria-label={t('Change how long it is shared')}
                    >
                      {SHARE_DURATIONS.map((d) => (
                        <option key={d.value} value={d.value}>{t(d.label)}</option>
                      ))}
                    </select>
                    <button
                      className="share-btn share-btn-danger"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          if (!window.confirm(t('Stop sharing with {name}? They lose access immediately.', { name: share.recipientName || share.recipientEmail }))) return;
                          await revokeShare(share.id);
                          await loadShares();
                        })
                      }
                    >
                      {t('Stop sharing')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {shares.length > 0 && (
            <p className="encryption-hint">
              {t('Stopping removes their access to the profile. If they already saw a password, change it on X to be sure.')}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
