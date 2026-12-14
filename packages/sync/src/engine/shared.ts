/**
 * Lo que otras personas han compartido con este usuario: se lee de la nube, se descifra con su clave privada y
 * se devuelve como el conjunto completo que debe haber ahora en este dispositivo.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { SharedMailData, SharedPasswordData, SharedProfileData, SharedSet } from '@xpm/core';
import { openFromPrivateKey, openSecretWithKey } from '../crypto';
import type { ImageSync } from './images';

type Row = Record<string, any>;

export interface SharedFetchResult {
  set: SharedSet;
  /** Repartos sin aceptar todavía */
  pending: number;
  /** El primer momento en que caduca algo de lo recibido (ms). `null` si nada caduca */
  nextExpiry: number | null;
  /** Elementos que no se han podido descifrar (clave sellada ilegible) */
  undecryptable: number;
}

function check(error: { message: string } | null | undefined): void {
  if (error) throw new Error(error.message);
}

export async function fetchSharedSet(sb: SupabaseClient, userId: string, privateKey: Uint8Array, images: ImageSync): Promise<SharedFetchResult> {
  const now = Date.now();
  const sharesResult = await sb.from('profile_shares').select('*').eq('recipient_id', userId);
  check(sharesResult.error);
  const live = ((sharesResult.data ?? []) as Row[]).filter((s) => !s.expires_at || Date.parse(s.expires_at) > now);
  const accepted = live.filter((s) => s.status === 'accepted');

  const result: SharedFetchResult = {
    set: { profiles: [], passwords: [], mails: [] },
    pending: live.length - accepted.length,
    nextExpiry: null,
    undecryptable: 0,
  };
  if (accepted.length === 0) return result;

  const owners = await sb.from('accounts').select('user_id, email, display_name').in('user_id', [...new Set(accepted.map((s) => s.owner_id))]);
  check(owners.error);
  const ownerLabel = new Map(((owners.data ?? []) as Row[]).map((a) => [a.user_id, a.display_name || a.email || 'Someone']));

  const passwordsById = new Map<string, SharedPasswordData>();
  const mailsById = new Map<string, SharedMailData>();

  for (const share of accepted) {
    const profileRows = await sb.from('profiles').select('*').eq('id', share.profile_id).eq('user_id', share.owner_id).is('deleted_at', null);
    check(profileRows.error);
    const profile = (profileRows.data ?? [])[0] as Row | undefined;
    if (!profile) continue;

    const links = await sb.from('profile_fc_links').select('kind, value, url, position').eq('profile_id', profile.id).eq('user_id', share.owner_id).is('deleted_at', null);
    check(links.error);
    const fc: SharedProfileData['fcInfo'] = {};
    for (const link of ((links.data ?? []) as Row[]).sort((a, b) => a.position - b.position)) {
      if (link.kind === 'ig') (fc.ig ??= []).push(link.value);
      else if (link.kind === 'x') (fc.x ??= []).push(link.value);
      else if (link.kind === 'tiktok') (fc.tiktok ??= []).push(link.value);
      else (fc.sc ??= []).push({ text: link.value, url: link.url });
    }

    // Contraseñas y correos del reparto: se abren con la clave sellada para este usuario
    const passwordShares = await sb.from('password_shares').select('password_id, sealed_item_key').eq('share_id', share.id);
    check(passwordShares.error);
    const mailShares = await sb.from('mail_shares').select('mail_id, sealed_item_key').eq('share_id', share.id);
    check(mailShares.error);

    type Fetched = { data: Row[] | null; error: { message: string } | null };
    const passwordRows: Fetched = (passwordShares.data ?? []).length
      ? await sb.from('passwords').select('id, name, ciphertext, nonce').is('deleted_at', null).in('id', (passwordShares.data as Row[]).map((p) => p.password_id))
      : { data: [], error: null };
    check(passwordRows.error);
    const mailRows: Fetched = (mailShares.data ?? []).length
      ? await sb.from('mails').select('id, email_ciphertext, nonce').is('deleted_at', null).in('id', (mailShares.data as Row[]).map((m) => m.mail_id))
      : { data: [], error: null };
    check(mailRows.error);

    const pinId: string | null = profile.pin_password_id ?? null;
    let pinPasswordId: string | undefined;

    for (const row of (passwordRows.data ?? []) as Row[]) {
      const sealed = (passwordShares.data as Row[]).find((p) => p.password_id === row.id)!.sealed_item_key;
      try {
        const itemKey = openFromPrivateKey(privateKey, sealed, { shareId: share.id, kind: 'pw', itemId: row.id });
        const value = openSecretWithKey(itemKey, 'pw', row.id, { ciphertext: row.ciphertext, nonce: row.nonce });
        const isPin = row.id === pinId;
        if (isPin) pinPasswordId = row.id;
        const entry: SharedPasswordData = passwordsById.get(row.id) ?? { id: row.id, name: row.name, value, profileIds: [], shareId: share.id };
        // El PIN no es la contraseña de inicio de sesión: no se enlaza al perfil
        if (!isPin && !entry.profileIds.includes(profile.id)) entry.profileIds.push(profile.id);
        passwordsById.set(row.id, entry);
      } catch {
        result.undecryptable++;
      }
    }
    for (const row of (mailRows.data ?? []) as Row[]) {
      const sealed = (mailShares.data as Row[]).find((m) => m.mail_id === row.id)!.sealed_item_key;
      try {
        const itemKey = openFromPrivateKey(privateKey, sealed, { shareId: share.id, kind: 'mail', itemId: row.id });
        const email = openSecretWithKey(itemKey, 'mail', row.id, { ciphertext: row.email_ciphertext, nonce: row.nonce });
        const entry: SharedMailData = mailsById.get(row.id) ?? { id: row.id, email, profileIds: [], shareId: share.id };
        if (!entry.profileIds.includes(profile.id)) entry.profileIds.push(profile.id);
        mailsById.set(row.id, entry);
      } catch {
        result.undecryptable++;
      }
    }

    const imagePath = profile.image_path ? (await images.ensureLocal(profile.image_path)) ?? undefined : undefined;
    const expiresAt = share.expires_at ? Date.parse(share.expires_at) : null;
    if (expiresAt && (result.nextExpiry === null || expiresAt < result.nextExpiry)) result.nextExpiry = expiresAt;

    result.set.profiles.push({
      id: profile.id,
      name: profile.name,
      color: profile.color,
      icon: profile.icon,
      xAccount: profile.x_account ?? undefined,
      fcInfo: Object.keys(fc).length ? fc : undefined,
      imagePath,
      pinPasswordId,
      createdAt: Date.parse(profile.created_at) || now,
      folderId: share.recipient_folder_id ?? undefined,
      orderIndex: share.recipient_sort_order ?? undefined,
      label: share.recipient_label === 'inactive' ? 'inactive' : 'active',
      sharedFrom: { shareId: share.id, ownerId: share.owner_id, ownerLabel: ownerLabel.get(share.owner_id) ?? 'Someone', expiresAt },
    });
  }

  result.set.passwords = [...passwordsById.values()];
  result.set.mails = [...mailsById.values()];
  return result;
}
