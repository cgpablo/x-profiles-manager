/**
 * Aviso interno de que los datos locales (perfiles, carpetas, ajustes) han cambiado y las pantallas deben
 * recargarlos. Lo lanza el motor de sincronización al recibir cambios de otro dispositivo, y las partes de la
 * interfaz que modifican datos que no se consultan periódicamente (p. ej. la etiqueta de una carpeta).
 */
export const DATA_SYNCED_EVENT = 'rpbuddy:data-synced';

export const notifyLocalDataChanged = (): void => {
  window.dispatchEvent(new Event(DATA_SYNCED_EVENT));
};
