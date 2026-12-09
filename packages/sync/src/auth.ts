import type { Session } from '@supabase/supabase-js';
import { getSupabase } from './client';

/** Lo que necesita el login de la plataforma (coincide con `PlatformAPI['auth']`). */
export interface AuthPlatform {
  begin: () => Promise<{ redirectTo: string }>;
  complete: (authUrl: string) => Promise<string>;
}

const NO_ACCESS = 'Este correo no tiene acceso a RP Buddy.';

/** Supabase informa del rechazo del trigger de acceso como un error genérico de base de datos. */
const friendlyError = (message: string): string =>
  /database error saving new user|no tiene acceso/i.test(message) ? NO_ACCESS : message;

function readCallback(callbackUrl: string): { code: string | null; error: string | null } {
  const url = new URL(callbackUrl);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const get = (key: string) => url.searchParams.get(key) ?? hash.get(key);
  return { code: get('code'), error: get('error_description') ?? get('error') };
}

export async function signInWithGoogle(platform: AuthPlatform): Promise<Session> {
  const supabase = getSupabase();
  const { redirectTo } = await platform.begin();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data.url) throw new Error(error?.message ?? 'No se pudo iniciar el inicio de sesión');

  const callback = readCallback(await platform.complete(data.url));
  if (callback.error) throw new Error(friendlyError(callback.error));
  if (!callback.code) throw new Error('El inicio de sesión no devolvió ningún código');

  const exchanged = await supabase.auth.exchangeCodeForSession(callback.code);
  if (exchanged.error || !exchanged.data.session) {
    throw new Error(friendlyError(exchanged.error?.message ?? 'No se pudo completar el inicio de sesión'));
  }
  return exchanged.data.session;
}

export async function signOut(): Promise<void> {
  const { error } = await getSupabase().auth.signOut();
  if (error) throw new Error(error.message);
}

export async function getSession(): Promise<Session | null> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw new Error(error.message);
  return data.session;
}

export function onAuthChange(listener: (session: Session | null) => void): () => void {
  const { data } = getSupabase().auth.onAuthStateChange((_event, session) => listener(session));
  return () => data.subscription.unsubscribe();
}
