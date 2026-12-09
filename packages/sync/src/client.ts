import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { isSyncConfigured, supabaseAnonKey, supabaseUrl } from './config';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!isSyncConfigured()) throw new Error('Supabase no está configurado en esta compilación');
  client ??= createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      // El retorno del login lo recoge cada plataforma, no el navegador del webview
      detectSessionInUrl: false,
      storageKey: 'rpbuddy.auth',
    },
  });
  return client;
}
