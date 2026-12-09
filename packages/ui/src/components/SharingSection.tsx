/**
 * SharingSection - Perfiles que te han compartido (aceptar, rechazar, dejar de recibir) y los que compartes tú
 */

import { useCallback, useEffect, useState } from 'react';
import { SHARE_DURATIONS, acceptShare, leaveShare, listIncoming, listOutgoing, revokeShare, setShareDuration } from '@xpm/sync';
import type { IncomingShare, OutgoingShare, ShareDuration } from '@xpm/sync';
import { DATA_SYNCED_EVENT, SHARES_CHANGED_EVENT, useAuth } from '../auth/AuthContext';
import { getPlatformAPI } from '../platform';
import { durationOf, expiryLabel } from '../sharing/format';
import './Sharing.css';

export default function SharingSection() {
  const { user, encryption, syncNow } = useAuth();
  const [incoming, setIncoming] = useState<IncomingShare[]>([]);
  const [outgoing, setOutgoing] = useState<OutgoingShare[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userId = user?.id;

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const [inc, out, profiles] = await Promise.all([listIncoming(userId), listOutgoing(userId), getPlatformAPI().profiles.getAll()]);
      setIncoming(inc);
      setOutgoing(out);
      setNames(new Map(profiles.map((p) => [p.id, p.name])));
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
  const owner = (s: IncomingShare) => s.ownerName || s.ownerEmail || 'Someone';

  return (
    <div className="settings-section">
      <h3>Sharing</h3>
      <div className="setting-item">
        <label>Shared with you</label>
        {encryption.state !== 'unlocked' && incoming.length > 0 && (
          <p className="encryption-hint">Unlock encrypted sync above to receive the profiles shared with you.</p>
        )}
        {incoming.length === 0 ? (
          <p className="share-empty">Nobody has shared a profile with you.</p>
        ) : (
          <div className="share-list">
            {[...pending, ...accepted].map((share) => (
              <div key={share.id} className="share-row">
                <div className="share-row-info">
                  <span className="share-row-title">
                    {share.status === 'pending' ? `${owner(share)} wants to share a profile` : `Profile from ${owner(share)}`}
                  </span>
                  <span className="share-row-meta">
                    {share.ownerEmail} · {expiryLabel(share.expiresAt)}
                  </span>
                </div>
                <div className="share-row-actions">
                  {share.status === 'pending' ? (
                    <>
                      <button
                        className="share-btn share-btn-primary"
                        disabled={busyId === share.id}
                        onClick={() => act(share.id, () => acceptShare(share.id), true)}
                      >
                        Accept
                      </button>
                      <button className="share-btn" disabled={busyId === share.id} onClick={() => act(share.id, () => leaveShare(share.id))}>
                        Decline
                      </button>
                    </>
                  ) : (
                    <button
                      className="share-btn share-btn-danger"
                      disabled={busyId === share.id}
                      onClick={() => {
                        if (window.confirm(`Stop receiving this profile from ${owner(share)}? It will be removed from this device.`)) {
                          void act(share.id, () => leaveShare(share.id), true);
                        }
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="setting-item">
        <label>Shared by you</label>
        {outgoing.length === 0 ? (
          <p className="share-empty">You have not shared any profile. Use the share button on a profile card.</p>
        ) : (
          <div className="share-list">
            {outgoing.map((share) => (
              <div key={share.id} className="share-row">
                <div className="share-row-info">
                  <span className="share-row-title">{names.get(share.profileId) ?? 'Profile'}</span>
                  <span className="share-row-meta">
                    with {share.recipientName || share.recipientEmail} · {share.status === 'pending' ? 'not accepted yet' : 'accepted'} ·{' '}
                    {expiryLabel(share.expiresAt)}
                  </span>
                </div>
                <div className="share-row-actions">
                  <select
                    className="share-select"
                    value={durationOf(share.expiresAt)}
                    disabled={busyId === share.id}
                    onChange={(e) => act(share.id, () => setShareDuration(share.id, e.target.value as ShareDuration))}
                    aria-label="Change how long it is shared"
                  >
                    {SHARE_DURATIONS.map((d) => (
                      <option key={d.value} value={d.value}>{d.label}</option>
                    ))}
                  </select>
                  <button
                    className="share-btn share-btn-danger"
                    disabled={busyId === share.id}
                    onClick={() => {
                      if (window.confirm(`Stop sharing with ${share.recipientName || share.recipientEmail}? They lose access immediately.`)) {
                        void act(share.id, () => revokeShare(share.id));
                      }
                    }}
                  >
                    Stop sharing
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {error && <p className="share-error" role="alert">{error}</p>}
    </div>
  );
}
