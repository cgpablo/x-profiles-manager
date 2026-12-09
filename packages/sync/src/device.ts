import { getSupabase } from './client';

export type DevicePlatform = 'macos' | 'windows' | 'linux' | 'android';

const DEVICE_ID_KEY = 'rpbuddy.deviceId';

/** Identificador estable de este dispositivo: se crea una vez y vive en el almacenamiento local. */
export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

/** Da de alta este dispositivo en la cuenta, o actualiza su nombre y su última conexión. */
export async function registerDevice(userId: string, info: { name: string; platform: DevicePlatform }): Promise<string> {
  const id = getDeviceId();
  const now = new Date().toISOString();
  const { error } = await getSupabase()
    .from('devices')
    .upsert(
      { id, user_id: userId, name: info.name, platform: info.platform, last_seen_at: now, client_updated_at: now, deleted_at: null },
      { onConflict: 'id' }
    );
  if (error) throw new Error(error.message);
  return id;
}
