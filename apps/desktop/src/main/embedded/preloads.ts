import type { Session } from 'electron';

/** Añade un script de precarga a todas las páginas de la sesión (`registerPreloadScript` en Electron nuevos, `setPreloads` en los viejos). */
export function addPreload(session: Session, filePath: string): void {
  const modern = session as Session & { registerPreloadScript?: (script: { type: 'frame'; filePath: string }) => string };
  if (typeof modern.registerPreloadScript === 'function') modern.registerPreloadScript({ type: 'frame', filePath });
  else session.setPreloads([...session.getPreloads(), filePath]);
}
