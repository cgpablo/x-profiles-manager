export { isSyncConfigured } from './config';
export { getSupabase } from './client';
export { signInWithGoogle, signOut, getSession, onAuthChange } from './auth';
export type { AuthPlatform } from './auth';
export { registerDevice, getDeviceId } from './device';
export type { DevicePlatform } from './device';
export { SyncEngine } from './engine/engine';
export type { LocalApi, SyncEngineOptions, SyncStatus, SyncActivity, SyncStep } from './engine/engine';
export type { ImageResizer, ResizedImage } from './engine/images';
export { resetSyncState } from './engine/state';
export {
  createUserKeys,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
  rewrapWithPassphrase,
  DecryptionError,
  WrongPassphraseError,
  InvalidRecoveryKeyError,
  MIN_PASSPHRASE_LENGTH,
  toBase64,
  fromBase64,
} from './crypto';
export type { UserKeysRow, CreatedKeys } from './crypto';
export {
  fetchUserKeys,
  setupEncryption,
  unlockEncryption,
  unlockEncryptionWithRecoveryKey,
  changePassphrase,
  dekStoreKey,
  encodeDek,
  decodeDek,
} from './encryption';
export type { EncryptionSetup } from './encryption';
export {
  SHARE_DURATIONS,
  expiresAtFor,
  lookupRecipient,
  listOutgoing,
  listShareCandidates,
  listIncoming,
  shareProfile,
  revokeShare,
  setShareDuration,
  acceptShare,
  leaveShare,
} from './sharing';
export type { ShareDuration, ShareCandidate, Recipient, OutgoingShare, IncomingShare, ShareRequest } from './sharing';
export { fetchAccountRole } from './account';
export type { AccountRole } from './account';
