/**
 * Alta, desbloqueo y cambio de passphrase del cifrado extremo a extremo de la cuenta.
 * Supabase solo guarda lo que ya sale cifrado de aquí (tabla `user_keys`) y la clave pública.
 */

import { getSupabase } from './client';
import {
  createUserKeys,
  rewrapWithPassphrase,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
  toBase64,
  fromBase64,
} from './crypto';
import type { UserKeysRow } from './crypto';

export async function fetchUserKeys(userId: string): Promise<UserKeysRow | null> {
  const { data, error } = await getSupabase().from('user_keys').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { user_id: _userId, created_at: _created, updated_at: _updated, ...row } = data as Record<string, unknown>;
  return row as unknown as UserKeysRow;
}

export interface EncryptionSetup {
  dek: Uint8Array;
  /** Se muestra una sola vez: no se guarda en ningún sitio */
  recoveryKey: string;
}

/** Crea las claves de la cuenta. Falla si ya existen (p. ej. configuradas desde otro dispositivo a la vez). */
export async function setupEncryption(userId: string, passphrase: string): Promise<EncryptionSetup> {
  const created = await createUserKeys(userId, passphrase);
  const sb = getSupabase();
  const inserted = await sb.from('user_keys').insert({ user_id: userId, ...created.row });
  if (inserted.error) {
    throw new Error(
      inserted.error.code === '23505'
        ? 'Esta cuenta ya tiene el cifrado configurado desde otro dispositivo. Desbloquéalo con tu passphrase.'
        : inserted.error.message
    );
  }
  const published = await sb.from('accounts').update({ public_key: created.publicKey }).eq('user_id', userId);
  if (published.error) throw new Error(published.error.message);
  return { dek: created.dek, recoveryKey: created.recoveryKey };
}

export const unlockEncryption = (userId: string, row: UserKeysRow, passphrase: string) =>
  unlockWithPassphrase(userId, row, passphrase);

export const unlockEncryptionWithRecoveryKey = (userId: string, row: UserKeysRow, recoveryKey: string) =>
  unlockWithRecoveryKey(userId, row, recoveryKey);

/** Cambia la passphrase. Lo ya cifrado no cambia: solo se vuelve a envolver la misma clave de datos. */
export async function changePassphrase(userId: string, dek: Uint8Array, newPassphrase: string): Promise<void> {
  const rewrapped = await rewrapWithPassphrase(userId, dek, newPassphrase);
  const { error } = await getSupabase().from('user_keys').update(rewrapped).eq('user_id', userId);
  if (error) throw new Error(error.message);
}

/** Cómo se guarda la clave de datos en el almacén seguro de cada dispositivo. */
export const dekStoreKey = (userId: string): string => `dek.${userId}`;
export const encodeDek = (dek: Uint8Array): string => toBase64(dek);
export const decodeDek = (value: string): Uint8Array => fromBase64(value);
