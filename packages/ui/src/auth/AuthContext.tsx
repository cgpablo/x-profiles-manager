import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSession,
  isSyncConfigured,
  onAuthChange,
  signInWithGoogle,
  signOut as signOutOfAccount,
  SyncEngine,
} from '@xpm/sync';
import type { DevicePlatform, SyncStatus } from '@xpm/sync';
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
  /** Estado de la sincronización con la nube (solo con sesión iniciada) */
  syncStatus: SyncStatus | null;
  syncNow: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** La sincronización ha cambiado datos locales: las pantallas que los muestran deben recargarse. */
export const DATA_SYNCED_EVENT = 'rpbuddy:data-synced';

const AuthContext = createContext<AuthContextValue>({
  configured: false,
  loading: false,
  user: null,
  syncStatus: null,
  syncNow: async () => {},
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

async function deviceInfo(): Promise<{ name: string; platform: DevicePlatform }> {
  const api = getPlatformAPI();
  const info = await api.system.getInfo().catch(() => ({}));
  return {
    name: (info as { hostname?: string }).hostname || (api.platform === 'android' ? 'Android' : api.platform),
    platform: DEVICE_PLATFORMS[api.platform] ?? 'linux',
  };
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

  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) {
      setSyncStatus(null);
      return;
    }
    let cancelled = false;
    let unsubscribe = () => {};
    deviceInfo().then((device) => {
      if (cancelled) return;
      const engine = new SyncEngine({
        userId,
        device,
        local: getPlatformAPI().sync,
        onLocalDataChanged: () => window.dispatchEvent(new Event(DATA_SYNCED_EVENT)),
      });
      engineRef.current = engine;
      unsubscribe = engine.subscribe(setSyncStatus);
      setSyncStatus(engine.getStatus());
      engine.start();
    });
    return () => {
      cancelled = true;
      unsubscribe();
      engineRef.current?.stop();
      engineRef.current = null;
    };
  }, [userId]);

  const syncNow = useCallback(async () => {
    await engineRef.current?.syncNow();
  }, []);

  const signIn = useCallback(async () => {
    await signInWithGoogle(getPlatformAPI().auth);
  }, []);

  const signOut = useCallback(async () => {
    await signOutOfAccount();
  }, []);

  const value = useMemo(
    () => ({ configured, loading, user, syncStatus, syncNow, signIn, signOut }),
    [configured, loading, user, syncStatus, syncNow, signIn, signOut]
  );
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
