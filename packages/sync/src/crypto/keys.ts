/**
 * Jerarquía de claves (cifrado extremo a extremo):
 *
 *   passphrase ──Argon2id──▶ clave de passphrase ─┐
 *                                                  ├─▶ envuelven ──▶ clave de datos (DEK, 256 bits aleatorios)
 *   clave de recuperación ──HKDF──▶ clave de rec. ─┘
 *
 * La DEK envuelve las claves de cada contraseña/correo y la clave privada X25519 (para compartir).
 * Supabase solo guarda cosas ya cifradas: sin la passphrase o la clave de recuperación no se puede abrir nada.
 */

import { argon2idAsync } from '@noble/hashes/argon2';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { x25519 } from '@noble/curves/ed25519';
import { open, seal } from './aead';
import type { Sealed } from './aead';
import { fromBase64, randomBytes, toBase64, toBytes, fromBytes } from './bytes';
import { formatRecoveryKey, parseRecoveryKey } from './recoveryKey';

export class WrongPassphraseError extends Error {
  constructor() {
    super('La passphrase no es correcta');
    this.name = 'WrongPassphraseError';
  }
}

export class InvalidRecoveryKeyError extends Error {
  constructor() {
    super('La clave de recuperación no es válida');
    this.name = 'InvalidRecoveryKeyError';
  }
}

export interface KdfParams {
  memoryKiB: number;
  iterations: number;
  parallelism: number;
}

/** Los parámetros viajan en `user_keys`, así que se pueden endurecer en el futuro sin romper lo existente. */
export const DEFAULT_KDF: KdfParams = { memoryKiB: 65536, iterations: 3, parallelism: 1 };

export const MIN_PASSPHRASE_LENGTH = 12;

/** Fila de `user_keys` (sin `user_id`). Todo está cifrado o es público. */
export interface UserKeysRow {
  kdf_algo: 'argon2id';
  kdf_salt: string;
  kdf_memory_kib: number;
  kdf_iterations: number;
  kdf_parallelism: number;
  wrapped_dek: string;
  dek_nonce: string;
  recovery_wrapped_dek: string;
  recovery_nonce: string;
  wrapped_private_key: string;
  private_key_nonce: string;
  key_version: number;
}

const aad = (userId: string, purpose: string): Uint8Array => toBytes(`rpbuddy:v1:${purpose}:${userId}`);

async function derivePassphraseKey(passphrase: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array> {
  return argon2idAsync(toBytes(passphrase.normalize('NFKC')), salt, {
    t: params.iterations,
    m: params.memoryKiB,
    p: params.parallelism,
    dkLen: 32,
    asyncTick: 20,
  });
}

const deriveRecoveryKey = (recoveryKey: Uint8Array): Uint8Array =>
  hkdf(sha256, recoveryKey, undefined, toBytes('rpbuddy:v1:recovery-kek'), 32);

export interface CreatedKeys {
  dek: Uint8Array;
  /** Se muestra al usuario una sola vez: no se guarda en ningún sitio */
  recoveryKey: string;
  row: UserKeysRow;
  /** Clave pública X25519 en base64, para que otros puedan compartirte cosas */
  publicKey: string;
}

export async function createUserKeys(userId: string, passphrase: string, params: KdfParams = DEFAULT_KDF): Promise<CreatedKeys> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`La passphrase debe tener al menos ${MIN_PASSPHRASE_LENGTH} caracteres`);
  }
  const dek = randomBytes(32);
  const salt = randomBytes(16);
  const recovery = randomBytes(32);

  const passphraseKey = await derivePassphraseKey(passphrase, salt, params);
  const wrappedDek = seal(passphraseKey, dek, aad(userId, 'dek'));
  const recoveryWrapped = seal(deriveRecoveryKey(recovery), dek, aad(userId, 'dek-recovery'));

  const privateKey = randomBytes(32);
  const wrappedPrivate = seal(dek, privateKey, aad(userId, 'private-key'));

  return {
    dek,
    recoveryKey: formatRecoveryKey(recovery),
    publicKey: toBase64(x25519.getPublicKey(privateKey)),
    row: {
      kdf_algo: 'argon2id',
      kdf_salt: toBase64(salt),
      kdf_memory_kib: params.memoryKiB,
      kdf_iterations: params.iterations,
      kdf_parallelism: params.parallelism,
      wrapped_dek: wrappedDek.ciphertext,
      dek_nonce: wrappedDek.nonce,
      recovery_wrapped_dek: recoveryWrapped.ciphertext,
      recovery_nonce: recoveryWrapped.nonce,
      wrapped_private_key: wrappedPrivate.ciphertext,
      private_key_nonce: wrappedPrivate.nonce,
      key_version: 1,
    },
  };
}

export async function unlockWithPassphrase(userId: string, row: UserKeysRow, passphrase: string): Promise<Uint8Array> {
  const key = await derivePassphraseKey(passphrase, fromBase64(row.kdf_salt), {
    memoryKiB: row.kdf_memory_kib,
    iterations: row.kdf_iterations,
    parallelism: row.kdf_parallelism,
  });
  try {
    return open(key, { ciphertext: row.wrapped_dek, nonce: row.dek_nonce }, aad(userId, 'dek'));
  } catch {
    throw new WrongPassphraseError();
  }
}

export function unlockWithRecoveryKey(userId: string, row: UserKeysRow, recoveryKeyText: string): Uint8Array {
  const recovery = parseRecoveryKey(recoveryKeyText);
  if (!recovery) throw new InvalidRecoveryKeyError();
  try {
    return open(
      deriveRecoveryKey(recovery),
      { ciphertext: row.recovery_wrapped_dek, nonce: row.recovery_nonce },
      aad(userId, 'dek-recovery')
    );
  } catch {
    throw new InvalidRecoveryKeyError();
  }
}

/** Vuelve a envolver la misma clave de datos con otra passphrase. Nada de lo ya cifrado cambia. */
export async function rewrapWithPassphrase(
  userId: string,
  dek: Uint8Array,
  newPassphrase: string,
  params: KdfParams = DEFAULT_KDF
): Promise<Pick<UserKeysRow, 'kdf_salt' | 'kdf_memory_kib' | 'kdf_iterations' | 'kdf_parallelism' | 'wrapped_dek' | 'dek_nonce'>> {
  if (newPassphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`La passphrase debe tener al menos ${MIN_PASSPHRASE_LENGTH} caracteres`);
  }
  const salt = randomBytes(16);
  const wrapped = seal(await derivePassphraseKey(newPassphrase, salt, params), dek, aad(userId, 'dek'));
  return {
    kdf_salt: toBase64(salt),
    kdf_memory_kib: params.memoryKiB,
    kdf_iterations: params.iterations,
    kdf_parallelism: params.parallelism,
    wrapped_dek: wrapped.ciphertext,
    dek_nonce: wrapped.nonce,
  };
}

// ───────────────────────── Contraseñas y correos ─────────────────────────

export type SecretKind = 'pw' | 'mail';

export interface SealedSecret {
  ciphertext: string;
  nonce: string;
  wrapped_item_key: string;
  item_key_nonce: string;
}

/**
 * Cada elemento se cifra con su propia clave aleatoria, y esa clave se guarda envuelta con la DEK.
 * Así se podrá compartir un elemento envolviendo solo su clave para otra persona.
 */
export function sealSecret(dek: Uint8Array, kind: SecretKind, id: string, plaintext: string): SealedSecret {
  const itemKey = randomBytes(32);
  const body = seal(itemKey, toBytes(plaintext), toBytes(`rpbuddy:v1:${kind}:${id}`));
  const wrapped = seal(dek, itemKey, toBytes(`rpbuddy:v1:${kind}-key:${id}`));
  return {
    ciphertext: body.ciphertext,
    nonce: body.nonce,
    wrapped_item_key: wrapped.ciphertext,
    item_key_nonce: wrapped.nonce,
  };
}

export function openSecret(dek: Uint8Array, kind: SecretKind, id: string, sealed: SealedSecret): string {
  const itemKey = open(
    dek,
    { ciphertext: sealed.wrapped_item_key, nonce: sealed.item_key_nonce } as Sealed,
    toBytes(`rpbuddy:v1:${kind}-key:${id}`)
  );
  return fromBytes(open(itemKey, { ciphertext: sealed.ciphertext, nonce: sealed.nonce }, toBytes(`rpbuddy:v1:${kind}:${id}`)));
}

/** Huella con clave (HMAC): sirve para detectar cambios sin que el estado local permita adivinar la contraseña. */
export const keyedHash = (dek: Uint8Array, value: string): string =>
  toBase64(hmac(sha256, dek, toBytes(value)).subarray(0, 16));
