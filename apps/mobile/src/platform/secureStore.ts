import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { PlatformAPI } from '@xpm/core';

const FILE = 'xpm/secure-store.json';

async function readAll(): Promise<Record<string, string>> {
  try {
    const result = await Filesystem.readFile({ path: FILE, directory: Directory.Data, encoding: Encoding.UTF8 });
    return JSON.parse(result.data as string) as Record<string, string>;
  } catch {
    return {};
  }
}

const writeAll = (values: Record<string, string>) =>
  Filesystem.writeFile({
    path: FILE,
    directory: Directory.Data,
    data: JSON.stringify(values),
    encoding: Encoding.UTF8,
    recursive: true,
  });

/**
 * Secretos de este dispositivo en el almacenamiento privado de la app: ninguna otra app puede leerlo sin
 * acceso root. Más adelante se puede pasar al Keystore de Android sin cambiar nada fuera de este fichero.
 */
export function createMobileSecureStore(): PlatformAPI['secureStore'] {
  return {
    get: async (key) => (await readAll())[key] ?? null,
    set: async (key, value) => {
      const values = await readAll();
      values[key] = value;
      await writeAll(values);
      return true;
    },
    remove: async (key) => {
      const values = await readAll();
      if (!(key in values)) return;
      delete values[key];
      await writeAll(values);
    },
  };
}
