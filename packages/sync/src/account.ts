import { getSupabase } from './client';

export type AccountRole = 'user' | 'admin';

/** Rol de la cuenta. Lo asigna un administrador con SQL: los usuarios no pueden cambiárselo (RLS y permisos de columna). */
export async function fetchAccountRole(userId: string): Promise<AccountRole> {
  const { data, error } = await getSupabase().from('accounts').select('role').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.role === 'admin' ? 'admin' : 'user';
}
