interface SyncEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

const env = (import.meta as unknown as { env: SyncEnv }).env;

export const supabaseUrl = env.VITE_SUPABASE_URL ?? '';
export const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY ?? '';

/** false si la app se compiló sin las variables de Supabase: la cuenta queda desactivada. */
export const isSyncConfigured = (): boolean => Boolean(supabaseUrl && supabaseAnonKey);
