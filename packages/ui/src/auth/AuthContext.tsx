import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  changePassphrase as changeAccountPassphrase,
  dekStoreKey,
  decodeDek,
  fetchAccountRole,
  encodeDek,
  fetchUserKeys,
  getSession,
  isSyncConfigured,
  onAuthChange,
  resetSyncState,
  signInWithGoogle,
  signOut as signOutOfAccount,
  setupEncryption,
  SyncEngine,
  unlockEncryption,
  unlockEncryptionWithRecoveryKey,
} from '@xpm/sync';
import type { AccountRole, UserKeysRow } from '@xpm/sync';
import type { DevicePlatform, SyncStatus } from '@xpm/sync';
import { getPlatformAPI } from '../platform';
import { DATA_SYNCED_EVENT } from '../dataEvents';
import { resizeImage } from '../imageResize';
import LoginScreen from '../components/LoginScreen';
import AccountSwitchPrompt from '../components/AccountSwitchPrompt';
import { t } from '../i18n';

/**
 * Cifrado extremo a extremo de contraseñas y correos:
 * - `none`: la cuenta aún no lo ha configurado.
 * - `locked`: configurado, pero este dispositivo no tiene la clave (hay que escribir la passphrase).
 * - `unlocked`: este dispositivo tiene la clave y sincroniza contraseñas y correos.
 */
export type EncryptionState = 'unknown' | 'none' | 'locked' | 'unlocked';

export interface EncryptionApi {
  state: EncryptionState;
  /** false si en este dispositivo la clave no se puede guardar y se volverá a pedir al reiniciar */
  persisted: boolean;
  /** Crea las claves de la cuenta y devuelve la clave de recuperación, que solo se muestra una vez */
  enable: (passphrase: string) => Promise<string>;
  unlock: (passphrase: string) => Promise<void>;
  unlockWithRecoveryKey: (recoveryKey: string) => Promise<void>;
  /** Olvida la clave en este dispositivo: deja de sincronizar contraseñas y correos aquí */
  lock: () => Promise<void>;
  changePassphrase: (current: string, next: string) => Promise<void>;
}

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
  encryption: EncryptionApi;
  /** Rol de la cuenta. `null` mientras no se conoce (y nunca ha iniciado sesión en este dispositivo) */
  role: AccountRole | null;
  /**
   * Puede ver los ajustes avanzados. Sin Supabase en la compilación no hay cuentas ni roles, así que se
   * permite. Es una comodidad de la interfaz, no una protección: esos ajustes son locales de cada dispositivo.
   */
  isAdmin: boolean;
  /** Clave de datos de la cuenta si este dispositivo la tiene (para compartir contraseñas). `null` si está bloqueado. */
  getDek: () => Uint8Array | null;
  ownership: 'pending' | 'ok' | 'conflict';
  previousOwnerEmail: string | null;
  resolveOwnership: (choice: 'clear' | 'keep') => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** Cambian los repartos de perfiles (alguien comparte, acepta, revoca...): las listas deben recargarse. */
export const SHARES_CHANGED_EVENT = 'rpbuddy:shares-changed';

/** La sincronización ha cambiado datos locales: las pantallas que los muestran deben recargarse. */
export { DATA_SYNCED_EVENT } from '../dataEvents';

const AuthContext = createContext<AuthContextValue>({
  configured: false,
  loading: false,
  user: null,
  syncStatus: null,
  syncNow: async () => {},
  encryption: {
    state: 'unknown',
    persisted: true,
    enable: async () => '',
    unlock: async () => {},
    unlockWithRecoveryKey: async () => {},
    lock: async () => {},
    changePassphrase: async () => {},
  },
  role: null,
  isAdmin: true,
  getDek: () => null,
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

/** Vacía los datos locales de la cuenta anterior, incluidos contraseñas, correos y borradores. */
async function clearLocalData(): Promise<void> {
  const api = getPlatformAPI();
  await api.system.clearAllData();
  for (const password of await api.passwords.getAll().catch(() => [])) {
    await api.passwords.delete(password.id).catch(() => {});
  }
  for (const mail of await api.mails.getAll().catch(() => [])) {
    await api.mails.delete(mail.id).catch(() => {});
  }
  for (const draft of await api.drafts.getAll().catch(() => [])) {
    await api.drafts.delete(draft.id).catch(() => {});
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

  // Rol: se lee al iniciar sesión y se recuerda en el dispositivo para que, sin conexión, un admin no pierda sus ajustes
  const [role, setRole] = useState<AccountRole | null>(null);
  const roleUserId = user?.id;
  useEffect(() => {
    if (!roleUserId) {
      setRole(null);
      return;
    }
    const cacheKey = `rpbuddy.role.${roleUserId}`;
    const cached = localStorage.getItem(cacheKey);
    setRole(cached === 'admin' || cached === 'user' ? cached : null);
    let cancelled = false;
    fetchAccountRole(roleUserId).then(
      (fresh) => {
        if (cancelled) return;
        localStorage.setItem(cacheKey, fresh);
        setRole(fresh);
      },
      (error) => console.warn('No se pudo leer el rol de la cuenta', error)
    );
    return () => {
      cancelled = true;
    };
  }, [roleUserId]);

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

  const [encryptionState, setEncryptionState] = useState<EncryptionState>('unknown');
  const [persisted, setPersisted] = useState(true);
  const [dek, setDek] = useState<Uint8Array | null>(null);
  const dekRef = useRef<Uint8Array | null>(null);
  dekRef.current = dek;
  const keysRowRef = useRef<UserKeysRow | null>(null);

  // Al iniciar sesión: ¿la cuenta tiene cifrado? ¿y este dispositivo tiene la clave?
  useEffect(() => {
    setDek(null);
    keysRowRef.current = null;
    if (!userId || ownership !== 'ok') {
      setEncryptionState('unknown');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const row = await fetchUserKeys(userId);
        if (cancelled) return;
        keysRowRef.current = row;
        if (!row) return setEncryptionState('none');
        const stored = await getPlatformAPI().secureStore.get(dekStoreKey(userId)).catch(() => null);
        if (cancelled) return;
        if (stored) {
          setDek(decodeDek(stored));
          setEncryptionState('unlocked');
        } else {
          setEncryptionState('locked');
        }
      } catch (error) {
        // Sin red no sabemos cómo está la cuenta: se trata como bloqueada y se reintentará al volver a entrar
        console.warn('No se pudo comprobar el cifrado de la cuenta', error);
        if (!cancelled) setEncryptionState('locked');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, ownership]);

  const storeDek = useCallback(
    async (key: Uint8Array) => {
      if (!userId) return;
      const saved = await getPlatformAPI()
        .secureStore.set(dekStoreKey(userId), encodeDek(key))
        .catch(() => false);
      setPersisted(saved);
      setDek(key);
      setEncryptionState('unlocked');
    },
    [userId]
  );

  const requireRow = async (): Promise<UserKeysRow> => {
    const row = keysRowRef.current ?? (userId ? await fetchUserKeys(userId) : null);
    if (!row) throw new Error(t('This account does not have encryption set up'));
    keysRowRef.current = row;
    return row;
  };

  const encryption = useMemo<EncryptionApi>(
    () => ({
      state: encryptionState,
      persisted,
      enable: async (passphrase) => {
        if (!userId) throw new Error(t('You are not signed in'));
        const created = await setupEncryption(userId, passphrase);
        keysRowRef.current = await fetchUserKeys(userId);
        await storeDek(created.dek);
        return created.recoveryKey;
      },
      unlock: async (passphrase) => {
        if (!userId) return;
        await storeDek(await unlockEncryption(userId, await requireRow(), passphrase));
      },
      unlockWithRecoveryKey: async (recoveryKey) => {
        if (!userId) return;
        await storeDek(unlockEncryptionWithRecoveryKey(userId, await requireRow(), recoveryKey));
      },
      lock: async () => {
        if (!userId) return;
        await getPlatformAPI().secureStore.remove(dekStoreKey(userId)).catch(() => {});
        setDek(null);
        setEncryptionState('locked');
      },
      changePassphrase: async (current, next) => {
        if (!userId) return;
        // Se exige la passphrase actual aunque la clave ya esté en el dispositivo: es una operación delicada
        const key = await unlockEncryption(userId, await requireRow(), current);
        await changeAccountPassphrase(userId, key, next);
        keysRowRef.current = await fetchUserKeys(userId);
      },
    }),
    // requireRow solo usa refs y userId
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [encryptionState, persisted, userId, storeDek]
  );

  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  // El motor espera a saber si este dispositivo tiene la clave: arrancar sin ella y luego con ella
  // re-subiría todos los perfiles en cada inicio (el PIN forma parte de la fila del perfil).
  const encryptionKnown = encryptionState !== 'unknown';
  useEffect(() => {
    if (!userId || ownership !== 'ok' || !encryptionKnown) {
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
        dek: dekRef.current,
        resizeImage,
        onLocalDataChanged: () => window.dispatchEvent(new Event(DATA_SYNCED_EVENT)),
        onSharesChanged: () => window.dispatchEvent(new Event(SHARES_CHANGED_EVENT)),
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
  }, [userId, ownership, encryptionKnown]);

  // La clave aparece o desaparece (desbloqueo, bloqueo): el motor empieza o deja de sincronizar secretos
  useEffect(() => {
    engineRef.current?.setDek(dek);
  }, [dek]);

  const getDek = useCallback(() => dekRef.current, []);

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
    () => ({
      configured,
      loading,
      user,
      syncStatus,
      syncNow,
      encryption,
      role,
      isAdmin: !configured || role === 'admin',
      getDek,
      ownership,
      previousOwnerEmail,
      resolveOwnership,
      signIn,
      signOut,
    }),
    [configured, loading, user, syncStatus, syncNow, encryption, role, getDek, ownership, previousOwnerEmail, resolveOwnership, signIn, signOut]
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
