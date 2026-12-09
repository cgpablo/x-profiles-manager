/**
 * Compartir perfiles con otra persona (solo lectura, con caducidad).
 *
 * El dueño envuelve la clave de cada contraseña/correo del perfil con la clave pública del destinatario (sealed
 * box), así que el servidor nunca ve nada en claro y el destinatario no necesita la passphrase del dueño. Todo el
 * control de acceso real (quién lee qué, y hasta cuándo) lo aplica Supabase con RLS.
 */

import { getSupabase } from './client';
import { safetyCode, sealToPublicKey, unwrapItemKey } from './crypto';

export type ShareDuration = '24h' | '7d' | 'forever';

export const SHARE_DURATIONS: Array<{ value: ShareDuration; label: string }> = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: 'forever', label: 'Always' },
];

const HOUR = 3_600_000;

/** Caducidad ISO para una duración. `null` = sin caducidad. */
export function expiresAtFor(duration: ShareDuration, now = Date.now()): string | null {
  if (duration === 'forever') return null;
  return new Date(now + (duration === '24h' ? 24 * HOUR : 7 * 24 * HOUR)).toISOString();
}

export interface Recipient {
  userId: string;
  displayName: string | null;
  publicKey: string;
  /** Para comprobar por otro canal que la clave es de quien se cree */
  safetyCode: string;
}

export interface OutgoingShare {
  id: string;
  profileId: string;
  recipientId: string;
  recipientEmail: string;
  recipientName: string | null;
  status: 'pending' | 'accepted';
  /** `null` = sin caducidad */
  expiresAt: string | null;
  createdAt: string;
}

export interface IncomingShare {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string | null;
  profileId: string;
  status: 'pending' | 'accepted';
  expiresAt: string | null;
  createdAt: string;
}

const isExpired = (expiresAt: string | null, now = Date.now()): boolean => !!expiresAt && Date.parse(expiresAt) <= now;

function fail(error: { message: string } | null | undefined): void {
  if (error) throw new Error(error.message);
}

/** Busca a una persona por correo. Debe estar registrada y haber activado el cifrado para poder recibir. */
export async function lookupRecipient(email: string): Promise<Recipient> {
  const clean = email.trim().toLowerCase();
  if (!clean.includes('@')) throw new Error('Enter a valid email address');
  const { data, error } = await getSupabase().rpc('find_user_for_share', { p_email: clean });
  fail(error);
  const found = (data as Array<{ user_id: string; display_name: string | null; public_key: string }> | null)?.[0];
  if (!found) {
    throw new Error('That person is not registered or has not enabled encrypted sync yet. Ask them to do it first.');
  }
  return {
    userId: found.user_id,
    displayName: found.display_name,
    publicKey: found.public_key,
    safetyCode: safetyCode(found.public_key),
  };
}

export interface ShareCandidate {
  userId: string;
  email: string;
  displayName: string | null;
}

/** Personas registradas con el cifrado activado, a las que se puede compartir. */
export async function listShareCandidates(): Promise<ShareCandidate[]> {
  const { data, error } = await getSupabase().rpc('list_share_candidates');
  fail(error);
  return ((data ?? []) as Array<{ user_id: string; email: string; display_name: string | null }>).map((r) => ({
    userId: r.user_id,
    email: r.email,
    displayName: r.display_name,
  }));
}

export async function listOutgoing(userId: string, profileId?: string): Promise<OutgoingShare[]> {
  const sb = getSupabase();
  let query = sb.from('profile_shares').select('*').eq('owner_id', userId).order('created_at', { ascending: false });
  if (profileId) query = query.eq('profile_id', profileId);
  const { data, error } = await query;
  fail(error);
  const shares = (data ?? []) as Array<Record<string, any>>;
  if (shares.length === 0) return [];
  const accounts = await sb.from('accounts').select('user_id, email, display_name').in('user_id', [...new Set(shares.map((s) => s.recipient_id))]);
  fail(accounts.error);
  const byId = new Map((accounts.data ?? []).map((a: any) => [a.user_id, a]));
  return shares.map((s) => ({
    id: s.id,
    profileId: s.profile_id,
    recipientId: s.recipient_id,
    recipientEmail: byId.get(s.recipient_id)?.email ?? '',
    recipientName: byId.get(s.recipient_id)?.display_name ?? null,
    status: s.status,
    expiresAt: s.expires_at,
    createdAt: s.created_at,
  }));
}

export async function listIncoming(userId: string): Promise<IncomingShare[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from('profile_shares').select('*').eq('recipient_id', userId).order('created_at', { ascending: false });
  fail(error);
  // Supabase ya no devuelve los caducados; se vuelve a comprobar por si el reloj del servidor y el local difieren
  const shares = ((data ?? []) as Array<Record<string, any>>).filter((s) => !isExpired(s.expires_at));
  if (shares.length === 0) return [];
  const accounts = await sb.from('accounts').select('user_id, email, display_name').in('user_id', [...new Set(shares.map((s) => s.owner_id))]);
  fail(accounts.error);
  const byId = new Map((accounts.data ?? []).map((a: any) => [a.user_id, a]));
  return shares.map((s) => ({
    id: s.id,
    ownerId: s.owner_id,
    ownerEmail: byId.get(s.owner_id)?.email ?? '',
    ownerName: byId.get(s.owner_id)?.display_name ?? null,
    profileId: s.profile_id,
    status: s.status,
    expiresAt: s.expires_at,
    createdAt: s.created_at,
  }));
}

export interface ShareRequest {
  ownerId: string;
  /** Clave de datos del dueño: hace falta para sacar la clave de cada elemento */
  dek: Uint8Array;
  profileId: string;
  recipient: Recipient;
  duration: ShareDuration;
  /** Contraseñas y correos vinculados al perfil, y su PIN de recuperación (que es una contraseña más) */
  passwordIds: string[];
  mailIds: string[];
}

/** Comparte un perfil. Si ya estaba compartido con esa persona, se actualiza la caducidad y las claves. */
export async function shareProfile(request: ShareRequest): Promise<OutgoingShare['id']> {
  const { ownerId, dek, profileId, recipient, duration } = request;
  const sb = getSupabase();
  const passwordIds = [...new Set(request.passwordIds)];
  const mailIds = [...new Set(request.mailIds)];

  // Todo lo que se va a compartir tiene que estar ya en la nube: de ahí lee el destinatario
  const profile = await sb.from('profiles').select('id').eq('user_id', ownerId).eq('id', profileId).is('deleted_at', null);
  fail(profile.error);
  const passwords = passwordIds.length
    ? await sb.from('passwords').select('id, wrapped_item_key, item_key_nonce').eq('user_id', ownerId).is('deleted_at', null).in('id', passwordIds)
    : { data: [], error: null };
  fail(passwords.error);
  const mails = mailIds.length
    ? await sb.from('mails').select('id, wrapped_item_key, item_key_nonce').eq('user_id', ownerId).is('deleted_at', null).in('id', mailIds)
    : { data: [], error: null };
  fail(mails.error);
  if ((profile.data ?? []).length !== 1 || (passwords.data ?? []).length !== passwordIds.length || (mails.data ?? []).length !== mailIds.length) {
    throw new Error('Your profile has not finished syncing yet. Wait a few seconds and try again.');
  }

  const existing = await sb.from('profile_shares').select('id').eq('owner_id', ownerId).eq('profile_id', profileId).eq('recipient_id', recipient.userId).maybeSingle();
  fail(existing.error);

  let shareId: string;
  let created = false;
  if (existing.data) {
    shareId = existing.data.id;
    const updated = await sb.from('profile_shares').update({ expires_at: expiresAtFor(duration), updated_at: new Date().toISOString() }).eq('id', shareId);
    fail(updated.error);
  } else {
    const inserted = await sb
      .from('profile_shares')
      .insert({ owner_id: ownerId, recipient_id: recipient.userId, profile_id: profileId, expires_at: expiresAtFor(duration) })
      .select('id')
      .single();
    fail(inserted.error);
    shareId = inserted.data!.id;
    created = true;
  }

  try {
    const seal = (kind: 'pw' | 'mail', row: Record<string, any>) => {
      const itemKey = unwrapItemKey(dek, kind, row.id, {
        ciphertext: '',
        nonce: '',
        wrapped_item_key: row.wrapped_item_key,
        item_key_nonce: row.item_key_nonce,
      });
      return sealToPublicKey(recipient.publicKey, itemKey, { shareId, kind, itemId: row.id });
    };
    const passwordRows = (passwords.data ?? []).map((row: any) => ({ share_id: shareId, owner_id: ownerId, password_id: row.id, sealed_item_key: seal('pw', row) }));
    const mailRows = (mails.data ?? []).map((row: any) => ({ share_id: shareId, owner_id: ownerId, mail_id: row.id, sealed_item_key: seal('mail', row) }));

    fail((await sb.from('password_shares').delete().eq('share_id', shareId)).error);
    fail((await sb.from('mail_shares').delete().eq('share_id', shareId)).error);
    if (passwordRows.length) fail((await sb.from('password_shares').insert(passwordRows)).error);
    if (mailRows.length) fail((await sb.from('mail_shares').insert(mailRows)).error);
  } catch (error) {
    // Un reparto a medias dejaría al destinatario con elementos que no puede abrir
    if (created) await sb.from('profile_shares').delete().eq('id', shareId);
    throw error;
  }
  return shareId;
}

/** El dueño deja de compartir. El destinatario pierde el acceso de inmediato. */
export async function revokeShare(shareId: string): Promise<void> {
  fail((await getSupabase().from('profile_shares').delete().eq('id', shareId)).error);
}

export async function setShareDuration(shareId: string, duration: ShareDuration): Promise<void> {
  fail(
    (await getSupabase().from('profile_shares').update({ expires_at: expiresAtFor(duration), updated_at: new Date().toISOString() }).eq('id', shareId)).error
  );
}

export async function acceptShare(shareId: string): Promise<void> {
  fail((await getSupabase().rpc('accept_share', { p_share: shareId })).error);
}

/** El destinatario rechaza o deja de recibir un perfil compartido. */
export async function leaveShare(shareId: string): Promise<void> {
  fail((await getSupabase().from('profile_shares').delete().eq('id', shareId)).error);
}
