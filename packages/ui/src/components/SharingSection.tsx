/**
 * SharingSection - Perfiles que te han compartido (aceptar, rechazar, dejar de recibir) y los que compartes tú
 */

import { useCallback, useEffect, useState } from 'react';
import { SHARE_DURATIONS, acceptShare, leaveShare, listIncoming, listOutgoing, revokeShare, setShareDuration } from '@xpm/sync';
import type { IncomingShare, OutgoingShare, ShareDuration } from '@xpm/sync';
import { DATA_SYNCED_EVENT, SHARES_CHANGED_EVENT, useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';
import { getPlatformAPI } from '../platform';
import type { BrowserProfile } from '@xpm/core';
import ProfileAvatar from './ProfileAvatar';
import { durationOf, expiryLabel } from '../sharing/format';
import './Sharing.css';

export default function SharingSection() {
  const t = useT();
  const { user, encryption, syncNow } = useAuth();
  const [incoming, setIncoming] = useState<IncomingShare[]>([]);
  const [outgoing, setOutgoing] = useState<OutgoingShare[]>([]);
  const [localProfiles, setLocalProfiles] = useState<Map<string, BrowserProfile>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [inc, out, profiles] = await Promise.all([listIncoming(userId), listOutgoing(userId), getPlatformAPI().profiles.getAll()]);
      setIncoming(inc);
      setOutgoing(out);
      setLocalProfiles(new Map(profiles.map((p) => [p.id, p])));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [userId]);

  useEffect(() => {
    void load();
    window.addEventListener(SHARES_CHANGED_EVENT, load);
    window.addEventListener(DATA_SYNCED_EVENT, load);
    return () => {
      window.removeEventListener(SHARES_CHANGED_EVENT, load);
      window.removeEventListener(DATA_SYNCED_EVENT, load);
    };
  }, [load]);

  if (!user) return null;

  const act = async (id: string, action: () => Promise<void>, thenSync = false) => {
    setBusyId(id);
    setError(null);
    try {
      await action();
      await load();
      if (thenSync) void syncNow();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const pending = incoming.filter((s) => s.status === 'pending');
  const accepted = incoming.filter((s) => s.status === 'accepted');
  const profileName = (s: IncomingShare) => localProfiles.get(s.profileId)?.name ?? t('Shared profile');
  const avatar = (profileId: string) => (
    <ProfileAvatar
      className="share-row-avatar"
      profile={localProfiles.get(profileId) ?? { id: profileId, name: '?', color: '#6b7280' }}
    />
  );

  return (
    <>
    <div className="settings-section">
      <h3>{t('Shared with you')}</h3>
      <div className="setting-item">
        {encryption.state !== 'unlocked' && incoming.length > 0 && (
          <p className="encryption-hint">{t('Unlock encrypted sync above to receive the profiles shared with you.')}</p>
        )}
        {incoming.length === 0 ? (
          <p className="share-empty">{t('Nobody has shared a profile with you.')}</p>
        ) : (
          <div className="share-list">
            {[...pending, ...accepted].map((share) => (
              <div key={share.id} className="share-row">
                <div className="share-row-lead">
                {avatar(share.profileId)}
                <div className="share-row-info">
                  <span className="share-row-title">
                    {profileName(share)}
                  </span>
                  <span className="share-row-meta">
                    {t('from {name}', { name: share.ownerName || t('Someone') })} · {share.status === 'pending' ? t('not accepted yet') : t('accepted')} ·{' '}
                    {expiryLabel(share.expiresAt)}
                  </span>
                </div>
                </div>
                <div className="share-row-actions">
                  {share.status === 'pending' ? (
                    <>
                      <button
                        className="share-btn share-btn-primary"
                        disabled={busyId === share.id}
                        onClick={() => act(share.id, () => acceptShare(share.id), true)}
                      >
                        {t('Accept')}
                      </button>
                      <button className="share-btn" disabled={busyId === share.id} onClick={() => act(share.id, () => leaveShare(share.id))}>
                        {t('Decline')}
                      </button>
                    </>
                  ) : (
                    <button
                      className="share-btn share-btn-danger"
                      disabled={busyId === share.id}
                      onClick={() => {
                        if (window.confirm(t('Stop receiving "{name}"? It will be removed from this device.', { name: profileName(share) }))) {
                          void act(share.id, () => leaveShare(share.id), true);
                        }
                      }}
                    >
                      {t('Remove')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>

    <div className="settings-section">
      <h3>{t('Shared by you')}</h3>
      <div className="setting-item">
        {outgoing.length === 0 ? (
          <p className="share-empty">{t('You have not shared any profile. Use the share button on a profile card.')}</p>
        ) : (
          <div className="share-list">
            {outgoing.map((share) => (
              <div key={share.id} className="share-row">
                <div className="share-row-lead">
                {avatar(share.profileId)}
                <div className="share-row-info">
                  <span className="share-row-title">{localProfiles.get(share.profileId)?.name ?? t('Profile')}</span>
                  <span className="share-row-meta">
                    {t('with {name}', { name: share.recipientName || share.recipientEmail })} · {share.status === 'pending' ? t('not accepted yet') : t('accepted')} ·{' '}
                    {expiryLabel(share.expiresAt)}
                  </span>
                </div>
                </div>
                <div className="share-row-actions">
                  <select
                    className="share-select"
                    value={durationOf(share.expiresAt)}
                    disabled={busyId === share.id}
                    onChange={(e) => act(share.id, () => setShareDuration(share.id, e.target.value as ShareDuration))}
                    aria-label={t('Change how long it is shared')}
                  >
                    {SHARE_DURATIONS.map((d) => (
                      <option key={d.value} value={d.value}>{t(d.label)}</option>
                    ))}
                  </select>
                  <button
                    className="share-btn share-btn-danger"
                    disabled={busyId === share.id}
                    onClick={() => {
                      if (window.confirm(t('Stop sharing with {name}? They lose access immediately.', { name: share.recipientName || share.recipientEmail }))) {
                        void act(share.id, () => revokeShare(share.id));
                      }
                    }}
                  >
                    {t('Stop sharing')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {error && <p className="share-error" role="alert">{error}</p>}
    </div>
    </>
  );
}
