export { isSyncConfigured } from './config';
export { getSupabase } from './client';
export { signInWithGoogle, signOut, getSession, onAuthChange } from './auth';
export type { AuthPlatform } from './auth';
export { registerDevice, getDeviceId } from './device';
export type { DevicePlatform } from './device';
export { SyncEngine } from './engine/engine';
export type { LocalApi, SyncEngineOptions, SyncStatus } from './engine/engine';
export { resetSyncState } from './engine/state';
