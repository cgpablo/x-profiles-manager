export { DecryptionError } from './aead';
export { formatRecoveryKey, parseRecoveryKey } from './recoveryKey';
export {
  createUserKeys,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
  rewrapWithPassphrase,
  sealSecret,
  openSecret,
  keyedHash,
  DEFAULT_KDF,
  MIN_PASSPHRASE_LENGTH,
  WrongPassphraseError,
  InvalidRecoveryKeyError,
} from './keys';
export type { UserKeysRow, KdfParams, CreatedKeys, SealedSecret, SecretKind } from './keys';
export { toBase64, fromBase64 } from './bytes';
