/**
 * Almacén de secretos de desktop. Los valores se cifran con `safeStorage` de Electron, que guarda la clave en el
 * llavero del sistema (Keychain en macOS, DPAPI en Windows, libsecret/kwallet en Linux).
 */

import * as fs from 'fs';
import * as path from 'path';
import { app, safeStorage } from 'electron';

const filePath = () => path.join(app.getPath('userData'), 'secure-store.json');

/** En Linux sin llavero `safeStorage` cae a un cifrado con clave fija: eso no protege nada, así que no se usa. */
function available(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform === 'linux') {
    const backend = (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
    if (backend === 'basic_text' || backend === 'unknown') return false;
  }
  return true;
}

function readAll(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(filePath(), 'utf-8')) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeAll(values: Record<string, string>): void {
  fs.writeFileSync(filePath(), JSON.stringify(values), { encoding: 'utf-8', mode: 0o600 });
}

export const secureStore = {
  get(key: string): string | null {
    const stored = readAll()[key];
    if (!stored || !available()) return null;
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'));
    } catch {
      return null;
    }
  },

  set(key: string, value: string): boolean {
    if (!available()) return false;
    const values = readAll();
    values[key] = safeStorage.encryptString(value).toString('base64');
    writeAll(values);
    return true;
  },

  remove(key: string): void {
    const values = readAll();
    if (!(key in values)) return;
    delete values[key];
    writeAll(values);
  },
};
