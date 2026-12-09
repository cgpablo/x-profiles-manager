import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getSession,
  isSyncConfigured,
  onAuthChange,
  resetSyncState,
  signInWithGoogle,
  signOut as signOutOfAccount,
  SyncEngine,
} from '@xpm/sync';
import type { DevicePlatform, SyncStatus } from '@xpm/sync';
import { getPlatformAPI } from '../platform';
import LoginScreen from '../components/LoginScreen';
import AccountSwitchPrompt from '../components/AccountSwitchPrompt';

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
  /**
   * Los datos de este dispositivo pertenecen a la cuenta con la que se iniciaron. Si inicia sesión otra,
   * hay que decidir qué hacer con ellos antes de dejarla pasar y sincronizar.
   */
  ownership: 'pending' | 'ok' | 'conflict';
  previousOwnerEmail: string | null;
  resolveOwnership: (choice: 'clear' | 'keep') => Promise<void>;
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
  ownership: 'ok',
  previousOwnerEmail: null,
  resolveOwnership: async () => {},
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

const OWNER_KEY = 'rpbuddy.dataOwner';
const OWNER_EMAIL_KEY = 'rpbuddy.dataOwnerEmail';

/** Vacía los datos locales de la cuenta anterior, incluidas contraseñas y correos (aún no se sincronizan). */
async function clearLocalData(): Promise<void> {
  const api = getPlatformAPI();
  await api.system.clearAllData();
  for (const password of await api.passwords.getAll().catch(() => [])) {
    await api.passwords.delete(password.id).catch(() => {});
  }
  for (const mail of await api.mails.getAll().catch(() => [])) {
    await api.mails.delete(mail.id).catch(() => {});
  }
}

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

  const [ownership, setOwnership] = useState<'pending' | 'ok' | 'conflict'>('pending');
  const [previousOwnerEmail, setPreviousOwnerEmail] = useState<string | null>(null);

  const userId = user?.id;
  const userEmail = user?.email;
  useEffect(() => {
    if (!userId) {
      setOwnership('pending');
      return;
    }
    const owner = localStorage.getItem(OWNER_KEY);
    // Sin dueño anterior son datos de antes de existir las cuentas: se adoptan
    if (!owner || owner === userId) {
      localStorage.setItem(OWNER_KEY, userId);
      localStorage.setItem(OWNER_EMAIL_KEY, userEmail ?? '');
      setOwnership('ok');
    } else {
      setPreviousOwnerEmail(localStorage.getItem(OWNER_EMAIL_KEY));
      setOwnership('conflict');
    }
  }, [userId, userEmail]);

  const resolveOwnership = useCallback(
    async (choice: 'clear' | 'keep') => {
      if (!userId) return;
      if (choice === 'clear') await clearLocalData();
      // Sea cual sea la elección, esta cuenta empieza sin historial de sincronización: así lo que falte
      // en local no se interpreta como un borrado que habría que propagar a la nube.
      resetSyncState(userId);
      localStorage.setItem(OWNER_KEY, userId);
      localStorage.setItem(OWNER_EMAIL_KEY, userEmail ?? '');
      setOwnership('ok');
    },
    [userId, userEmail]
  );

  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  useEffect(() => {
    if (!userId || ownership !== 'ok') {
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
  }, [userId, ownership]);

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
    () => ({ configured, loading, user, syncStatus, syncNow, ownership, previousOwnerEmail, resolveOwnership, signIn, signOut }),
    [configured, loading, user, syncStatus, syncNow, ownership, previousOwnerEmail, resolveOwnership, signIn, signOut]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Solo deja pasar a la app con sesión iniciada. Sin Supabase en la compilación no hay cuenta a la que
 * iniciar sesión, así que la app se muestra igualmente.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { configured, user, ownership } = useAuth();
  if (!configured) return <>{children}</>;
  if (!user) return <LoginScreen />;
  if (ownership === 'conflict') return <AccountSwitchPrompt />;
  if (ownership === 'pending') return null;
  return <>{children}</>;
}
