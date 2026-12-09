/** Cuánto le queda a un reparto: "expires in 3 h", "no expiry"... Acepta ms, fecha ISO o `null`. */
export function expiryLabel(expiresAt: number | string | null | undefined, now = Date.now()): string {
  if (expiresAt === null || expiresAt === undefined) return 'no expiry';
  const at = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt);
  const left = at - now;
  if (left <= 0) return 'expired';
  const minutes = Math.ceil(left / 60_000);
  if (minutes < 60) return `expires in ${minutes} min`;
  const hours = Math.ceil(left / 3_600_000);
  if (hours < 48) return `expires in ${hours} h`;
  return `expires in ${Math.ceil(left / 86_400_000)} days`;
}

/** Duración que corresponde a una caducidad actual, para preseleccionarla en el desplegable. */
export function durationOf(expiresAt: string | null): '24h' | '7d' | 'forever' {
  if (!expiresAt) return 'forever';
  return Date.parse(expiresAt) - Date.now() > 2 * 86_400_000 ? '7d' : '24h';
}
