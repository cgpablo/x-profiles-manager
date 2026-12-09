import { gcm } from '@noble/ciphers/aes';
import { fromBase64, randomBytes, toBase64 } from './bytes';

/** Todo se cifra con AES-256-GCM (cifra y autentica). El `aad` ata el texto cifrado a su contexto. */
export class DecryptionError extends Error {
  constructor(message = 'No se pudo descifrar: clave incorrecta o datos dañados') {
    super(message);
    this.name = 'DecryptionError';
  }
}

export interface Sealed {
  ciphertext: string;
  nonce: string;
}

export function seal(key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Sealed {
  const nonce = randomBytes(12);
  return { ciphertext: toBase64(gcm(key, nonce, aad).encrypt(plaintext)), nonce: toBase64(nonce) };
}

export function open(key: Uint8Array, sealed: Sealed, aad: Uint8Array): Uint8Array {
  try {
    return gcm(key, fromBase64(sealed.nonce), aad).decrypt(fromBase64(sealed.ciphertext));
  } catch {
    throw new DecryptionError();
  }
}
