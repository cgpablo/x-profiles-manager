/**
 * NotificationBadge - Notificaciones pendientes de X de un perfil: el número que el navegador vio en el título de la
 * pestaña, en este dispositivo o en otro de la cuenta. Pasadas unas horas sin renovarse se atenúa (puede estar desfasado).
 */

import React from 'react';
import type { BrowserProfile } from '@xpm/core';
import { useT } from '../i18n';
import { timeAgo } from '../syncLabels';
import { isNotificationStale } from '../notifications';
import './NotificationBadge.css';

interface NotificationBadgeProps {
  profile: Pick<BrowserProfile, 'notificationCount' | 'notificationsAt'>;
}

export default function NotificationBadge({ profile }: NotificationBadgeProps) {
  const t = useT();
  const count = profile.notificationCount ?? 0;
  if (count <= 0) return null;

  const stale = isNotificationStale(profile);
  const seen = t('{count} notifications · last seen {when}', { count, when: timeAgo(profile.notificationsAt ?? null) });
  return (
    <span className={`notification-badge${stale ? ' stale' : ''}`} title={stale ? `${seen} (${t('may be out of date')})` : seen}>
      {count > 99 ? '99+' : count}
    </span>
  );
}
