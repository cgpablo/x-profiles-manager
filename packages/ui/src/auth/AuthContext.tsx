import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getSession,
  isSyncConfigured,
  onAuthChange,
  registerDevice,
  signInWithGoogle,
  signOut as signOutOfAccount,
} from '@xpm/sync';
import type { DevicePlatform } from '@xpm/sync';
import { getPlatformAPI } from '../platform';
import LoginScreen from '../components/LoginScreen';

export interface AccountUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

interface AuthContextValue {
  /** false si la app se compiló sin Supabase: no hay cuenta. */
  configured: boolean;
  /** Mientras se recupera la sesión guardada al arrancar. */
  loading: boolean;
  user: AccountUser | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  configured: false,
  loading: false,
  user: null,
  signIn: async () => {},
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

const DEVICE_PLATFORMS: Record<string, DevicePlatform> = {
  darwin: 'macos',
  win32: 'windows',
  linux: 'linux',
  android: 'android',
};

const toUser = (session: { user: { id: string; email?: string; user_metadata?: Record<string, unknown> } } | null): AccountUser | null => {
  if (!session) return null;
  const meta = session.user.user_metadata ?? {};
  return {
    id: session.user.id,
    email: session.user.email ?? '',
    name: (meta.full_name as string) ?? (meta.name as string) ?? null,
    avatarUrl: (meta.avatar_url as string) ?? (meta.picture as string) ?? null,
  };
};

async function registerThisDevice(userId: string): Promise<void> {
  const api = getPlatformAPI();
  const info = await api.system.getInfo().catch(() => ({}));
  await registerDevice(userId, {
    name: (info as { hostname?: string }).hostname || (api.platform === 'android' ? 'Android' : api.platform),
    platform: DEVICE_PLATFORMS[api.platform] ?? 'linux',
  });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = isSyncConfigured();
  const [loading, setLoading] = useState(configured);
  const [user, setUser] = useState<AccountUser | null>(null);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    const apply = (session: Parameters<typeof toUser>[0]) => {
      if (!active) return;
      setUser(toUser(session));
      setLoading(false);
    };
    getSession().then(apply, () => apply(null));
    const unsubscribe = onAuthChange(apply);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [configured]);

  const userId = user?.id;
  useEffect(() => {
    if (userId) registerThisDevice(userId).catch((error) => console.warn('No se pudo registrar el dispositivo', error));
  }, [userId]);

  const signIn = useCallback(async () => {
    await signInWithGoogle(getPlatformAPI().auth);
  }, []);

  const signOut = useCallback(async () => {
    await signOutOfAccount();
  }, []);

  const value = useMemo(() => ({ configured, loading, user, signIn, signOut }), [configured, loading, user, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Solo deja pasar a la app con sesión iniciada. Sin Supabase en la compilación no hay cuenta a la que
 * iniciar sesión, así que la app se muestra igualmente.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { configured, user } = useAuth();
  if (!configured || user) return <>{children}</>;
  return <LoginScreen />;
}
