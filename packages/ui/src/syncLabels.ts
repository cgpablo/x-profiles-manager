import { t } from './i18n';
import type { SyncActivity, SyncStatus } from '@xpm/sync';

const NAMES: Array<[keyof SyncActivity['pushed'], string, string]> = [
  ['passwords', 'password', 'passwords'],
  ['mails', 'email', 'emails'],
  ['profiles', 'profile', 'profiles'],
  ['folders', 'folder', 'folders'],
  ['drafts', 'draft', 'drafts'],
  ['sidebarLinks', 'sidebar link', 'sidebar links'],
  ['shared', 'shared profile', 'shared profiles'],
  ['images', 'image', 'images'],
];

const plural = (n: number, one: string, many: string) => `${n} ${t(n === 1 ? one : many)}`;

/** "↑ 3 passwords · ↓ 1 email": lo que un ciclo ha subido (↑) y bajado (↓). Vacío si no movió nada. */
export function summarizeActivity(activity: SyncActivity | null): string {
  if (!activity) return '';
  const parts: string[] = [];
  for (const [key, one, many] of NAMES) {
    const up = activity.pushed[key] ?? 0;
    const down = activity.pulled[key] ?? 0;
    if (up) parts.push(`↑ ${plural(up, one, many)}`);
    if (down) parts.push(`↓ ${plural(down, one, many)}`);
  }
  return parts.join(' · ');
}

export function describeStep(status: SyncStatus): string {
  if (status.state !== 'syncing') return '';
  if (status.step === 'downloading') return t('Checking for changes from your other devices…');
  if (status.step === 'uploading') return t('Encrypting and uploading…');
  return t('Preparing…');
}

export function timeAgo(timestamp: number | null): string {
  if (!timestamp) return t('never');
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return t('just now');
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? t('{n} min ago', { n: minutes }) : t('{n} h ago', { n: Math.round(minutes / 60) });
}
