/**
 * Almacén de secretos de desktop. Los valores se cifran con `safeStorage` de Electron, que guarda la clave en el
 * llavero del sistema (Keychain en macOS, DPAPI en Windows, libsecret/kwallet en Linux).
 */

import * as fs from 'fs';
import * as path from 'path';
import { app, safeStorage } from 'electron';

const filePath = () => path.join(app.getPath('userData'), 'secure-store.json');

/** En Linux sin llavero `safeStorage` cae a un cifrado con clave fija: eso no protege nada, así que no se usa. */
function computeAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  if (process.platform === 'linux') {
    const backend = (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
    if (backend === 'basic_text' || backend === 'unknown') return false;
  }
  return true;
}

// Cada acceso al llavero puede abrir un aviso del sistema, así que se hace como mucho una vez por arranque
let availableCache: boolean | null = null;
const available = (): boolean => (availableCache ??= computeAvailable());

/** Valores ya descifrados en esta sesión (en memoria del proceso principal; nunca se escriben en claro). */
const decrypted = new Map<string, string | null>();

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
    if (decrypted.has(key)) return decrypted.get(key) ?? null;
    const stored = readAll()[key];
    // Sin nada guardado no se toca el llavero
    if (!stored) return null;
    if (!available()) return null;
    let value: string | null = null;
    try {
      value = safeStorage.decryptString(Buffer.from(stored, 'base64'));
    } catch {
      value = null;
    }
    decrypted.set(key, value);
    return value;
  },

  set(key: string, value: string): boolean {
    if (!available()) return false;
    const values = readAll();
    values[key] = safeStorage.encryptString(value).toString('base64');
    writeAll(values);
    decrypted.set(key, value);
    return true;
  },

  remove(key: string): void {
    decrypted.delete(key);
    const values = readAll();
    if (!(key in values)) return;
    delete values[key];
    writeAll(values);
  },
};
