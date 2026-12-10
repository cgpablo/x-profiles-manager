/**
 * Notificaciones pendientes de X de un perfil: el número que el navegador vio en el título de la pestaña, en este
 * dispositivo o en otro de la cuenta. Pasadas unas horas sin renovarse ya no se dan por buenas.
 */

import type { BrowserProfile } from '@xpm/core';

export const NOTIFICATIONS_STALE_MS = 6 * 60 * 60 * 1000;

type WithNotifications = Pick<BrowserProfile, 'notificationCount' | 'notificationsAt'>;

export const isNotificationStale = (profile: WithNotifications): boolean =>
  !profile.notificationsAt || Date.now() - profile.notificationsAt > NOTIFICATIONS_STALE_MS;

/** Notificaciones que se dan por buenas (las que llevan el círculo rojo): 0 si no hay o están desfasadas. */
export const freshUnread = (profile: WithNotifications): number =>
  (profile.notificationCount ?? 0) > 0 && !isNotificationStale(profile) ? profile.notificationCount! : 0;
