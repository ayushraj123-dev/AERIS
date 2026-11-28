import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  ActionLedgerEntry,
  AuthProvidersInfo,
  AuthSessionBundle,
  AuthUser,
  FamilyContextProfile,
  LocationInfo,
  SavedLocation,
  UserModulePreferences,
  UserProfile,
} from '../../shared/types';
import { DEFAULT_FAMILY_CONTEXT, DEFAULT_MODULE_PREFERENCES } from '../../shared/defaults';

interface AuthContextValue {
  initializing: boolean;
  user: AuthUser | null;
  profile: UserProfile | null;
  savedLocations: SavedLocation[];
  userFamilyContext: FamilyContextProfile | null;
  userLedger: ActionLedgerEntry[] | null;
  modulePreferences: UserModulePreferences;
  providers: AuthProvidersInfo;
  pendingVerificationPath: string | null;
  refreshSession: () => Promise<AuthSessionBundle | null>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    acceptedTerms: boolean;
  }) => Promise<{ bundle: AuthSessionBundle; devVerificationPath?: string; verificationDelivered?: boolean }>;
  login: (payload: {
    email: string;
    password: string;
    rememberMe?: boolean;
  }) => Promise<AuthSessionBundle>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<{
    message: string;
    delivered: boolean;
    devResetPath?: string;
  }>;
  resetPassword: (payload: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<void>;
  verifyEmail: (token: string) => Promise<{ emailVerified: boolean; email: string }>;
  resendVerification: () => Promise<{ delivered: boolean; devVerificationPath?: string }>;
  updateProfile: (
    updates: Partial<{
      displayName: string;
      preferredLocation: LocationInfo | null;
      aqiScale: 'us_aqi' | 'eu_aqi';
      temperatureUnit: 'celsius' | 'fahrenheit';
      windUnit: 'kmh' | 'mph';
      themePreference: 'kinetic_light' | 'high_contrast';
      notifications: UserProfile['notifications'];
      privacy: UserProfile['privacy'];
      onboardingCompleted: boolean;
    }>
  ) => Promise<UserProfile>;
  uploadAvatar: (dataUrl: string) => Promise<UserProfile>;
  removeAvatar: () => Promise<UserProfile>;
  changePassword: (payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<void>;
  deleteAccount: (payload: { confirmation: string; currentPassword?: string }) => Promise<void>;
  saveUserLocation: (location: LocationInfo, makeDefault?: boolean) => Promise<SavedLocation[]>;
  setDefaultSavedLocation: (locationId: string) => Promise<LocationInfo>;
  removeSavedLocation: (locationId: string) => Promise<SavedLocation[]>;
  saveUserFamilyContext: (next: FamilyContextProfile) => Promise<FamilyContextProfile>;
  addUserLedgerEntry: (entry: Omit<ActionLedgerEntry, 'id' | 'timestamp'>) => Promise<ActionLedgerEntry>;
  removeUserLedgerEntry: (entryId: string) => Promise<void>;
  saveUserModulePreferences: (patch: Partial<UserModulePreferences>) => Promise<UserModulePreferences>;
  setPendingVerificationPath: (path: string | null) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [userFamilyContext, setUserFamilyContext] = useState<FamilyContextProfile | null>(null);
  const [userLedger, setUserLedger] = useState<ActionLedgerEntry[] | null>(null);
  const [modulePreferences, setModulePreferences] = useState<UserModulePreferences>(
    DEFAULT_MODULE_PREFERENCES
  );
  const [providers, setProviders] = useState<AuthProvidersInfo>({
    googleEnabled: false,
    emailDeliveryEnabled: false,
  });
  const [pendingVerificationPath, setPendingVerificationPath] = useState<string | null>(null);

  const applyBundle = useCallback((bundle: AuthSessionBundle | null) => {
    if (!bundle) {
      setUser(null);
      setProfile(null);
      setSavedLocations([]);
      setUserFamilyContext(null);
      setUserLedger(null);
      setModulePreferences(DEFAULT_MODULE_PREFERENCES);
      setPendingVerificationPath(null);
      return;
    }
    setUser(bundle.user);
    setProfile(bundle.profile);
    setSavedLocations(bundle.savedLocations);
    setUserFamilyContext(bundle.familyContext ?? DEFAULT_FAMILY_CONTEXT);
    setUserLedger(bundle.ledger ?? []);
    setModulePreferences(bundle.modulePreferences ?? DEFAULT_MODULE_PREFERENCES);
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthSessionBundle | null> => {
    try {
      const [sessionRes, provRes] = await Promise.all([
        fetch('/api/auth/session', { credentials: 'include' }),
        fetch('/api/auth/providers'),
      ]);
      if (provRes.ok) {
        setProviders((await provRes.json()) as AuthProvidersInfo);
      }
      if (!sessionRes.ok) {
        applyBundle(null);
        return null;
      }
      const data = (await sessionRes.json()) as { authenticated: boolean } & Partial<AuthSessionBundle>;
      if (data.authenticated && data.user && data.profile) {
        const bundle = data as AuthSessionBundle;
        applyBundle(bundle);
        return bundle;
      }
      applyBundle(null);
      return null;
    } catch {
      applyBundle(null);
      return null;
    } finally {
      setInitializing(false);
    }
  }, [applyBundle]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      confirmPassword: string;
      acceptedTerms: boolean;
    }) => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrThrow<
        AuthSessionBundle & { verificationDelivered?: boolean; devVerificationPath?: string }
      >(res);
      applyBundle(data);
      if (data.devVerificationPath) {
        setPendingVerificationPath(data.devVerificationPath);
      }
      return {
        bundle: data,
        verificationDelivered: data.verificationDelivered,
        devVerificationPath: data.devVerificationPath,
      };
    },
    [applyBundle]
  );

  const login = useCallback(
    async (payload: { email: string; password: string; rememberMe?: boolean }) => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const bundle = await parseJsonOrThrow<AuthSessionBundle>(res);
      applyBundle(bundle);
      return bundle;
    },
    [applyBundle]
  );

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined);
    applyBundle(null);
  }, [applyBundle]);

  const requestPasswordReset = useCallback(async (email: string) => {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    return parseJsonOrThrow<{ message: string; delivered: boolean; devResetPath?: string }>(res);
  }, []);

  const resetPassword = useCallback(
    async (payload: { token: string; newPassword: string; confirmPassword: string }) => {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      await parseJsonOrThrow<{ success: boolean }>(res);
      applyBundle(null);
    },
    [applyBundle]
  );

  const verifyEmail = useCallback(
    async (token: string) => {
      const res = await fetch('/api/auth/verify-email', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = await parseJsonOrThrow<{ emailVerified: boolean; email: string }>(res);
      setUser((prev) => (prev ? { ...prev, emailVerified: true } : prev));
      setPendingVerificationPath(null);
      return data;
    },
    []
  );

  const resendVerification = useCallback(async () => {
    const res = await fetch('/api/auth/resend-verification', {
      method: 'POST',
      credentials: 'include',
    });
    const data = await parseJsonOrThrow<{ delivered: boolean; devVerificationPath?: string }>(res);
    if (data.devVerificationPath) {
      setPendingVerificationPath(data.devVerificationPath);
    }
    return data;
  }, []);

  const updateProfile = useCallback(
    async (
      updates: Partial<{
        displayName: string;
        preferredLocation: LocationInfo | null;
        aqiScale: 'us_aqi' | 'eu_aqi';
        temperatureUnit: 'celsius' | 'fahrenheit';
        windUnit: 'kmh' | 'mph';
        themePreference: 'kinetic_light' | 'high_contrast';
        notifications: UserProfile['notifications'];
        privacy: UserProfile['privacy'];
        onboardingCompleted: boolean;
      }>
    ) => {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await parseJsonOrThrow<{ profile: UserProfile }>(res);
      setProfile(data.profile);
      return data.profile;
    },
    []
  );

  const uploadAvatar = useCallback(async (dataUrl: string) => {
    const res = await fetch('/api/profile/avatar', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl }),
    });
    const data = await parseJsonOrThrow<{ profile: UserProfile }>(res);
    setProfile(data.profile);
    return data.profile;
  }, []);

  const removeAvatar = useCallback(async () => {
    const res = await fetch('/api/profile/avatar', {
      method: 'DELETE',
      credentials: 'include',
    });
    const data = await parseJsonOrThrow<{ profile: UserProfile }>(res);
    setProfile(data.profile);
    return data.profile;
  }, []);

  const changePassword = useCallback(
    async (payload: { currentPassword: string; newPassword: string; confirmPassword: string }) => {
      const res = await fetch('/api/profile/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      await parseJsonOrThrow<{ success: boolean }>(res);
      setUser((prev) => (prev ? { ...prev, hasPassword: true } : prev));
    },
    []
  );

  const deleteAccount = useCallback(
    async (payload: { confirmation: string; currentPassword?: string }) => {
      const res = await fetch('/api/account', {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      await parseJsonOrThrow<{ success: boolean }>(res);
      applyBundle(null);
    },
    [applyBundle]
  );

  const saveUserLocation = useCallback(async (location: LocationInfo, makeDefault = true) => {
    const res = await fetch('/api/locations', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location, makeDefault }),
    });
    const data = await parseJsonOrThrow<{ savedLocations: SavedLocation[] }>(res);
    setSavedLocations(data.savedLocations);
    if (makeDefault) {
      setProfile((prev) => (prev ? { ...prev, preferredLocation: location } : prev));
    }
    return data.savedLocations;
  }, []);

  const setDefaultSavedLocation = useCallback(async (locationId: string) => {
    const res = await fetch(`/api/locations/${encodeURIComponent(locationId)}/default`, {
      method: 'PATCH',
      credentials: 'include',
    });
    const data = await parseJsonOrThrow<{
      savedLocations: SavedLocation[];
      preferredLocation: LocationInfo;
    }>(res);
    setSavedLocations(data.savedLocations);
    setProfile((prev) =>
      prev ? { ...prev, preferredLocation: data.preferredLocation } : prev
    );
    return data.preferredLocation;
  }, []);

  const removeSavedLocation = useCallback(async (locationId: string) => {
    const res = await fetch(`/api/locations/${encodeURIComponent(locationId)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    const data = await parseJsonOrThrow<{ savedLocations: SavedLocation[] }>(res);
    setSavedLocations(data.savedLocations);
    return data.savedLocations;
  }, []);

  const saveUserFamilyContext = useCallback(async (next: FamilyContextProfile) => {
    setUserFamilyContext(next);
    const res = await fetch('/api/family-context', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ familyContext: next }),
    });
    const data = await parseJsonOrThrow<{ familyContext: FamilyContextProfile }>(res);
    setUserFamilyContext(data.familyContext);
    return data.familyContext;
  }, []);

  const addUserLedgerEntry = useCallback(async (entry: Omit<ActionLedgerEntry, 'id' | 'timestamp'>) => {
    const res = await fetch('/api/ledger', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry }),
    });
    const data = await parseJsonOrThrow<{ entry: ActionLedgerEntry }>(res);
    setUserLedger((prev) => [data.entry, ...(prev ?? [])]);
    return data.entry;
  }, []);

  const removeUserLedgerEntry = useCallback(async (entryId: string) => {
    setUserLedger((prev) => (prev ?? []).filter((item) => item.id !== entryId));
    const res = await fetch(`/api/ledger/${encodeURIComponent(entryId)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    await parseJsonOrThrow<{ success: boolean }>(res);
  }, []);

  const saveUserModulePreferences = useCallback(async (patch: Partial<UserModulePreferences>) => {
    setModulePreferences((prev) => ({
      planner: patch.planner ? { ...prev.planner, ...patch.planner } : prev.planner,
      simulator: patch.simulator ? { ...prev.simulator, ...patch.simulator } : prev.simulator,
      indoor: patch.indoor ? { ...prev.indoor, ...patch.indoor } : prev.indoor,
    }));
    const res = await fetch('/api/preferences/modules', {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await parseJsonOrThrow<{ modulePreferences: UserModulePreferences }>(res);
    setModulePreferences(data.modulePreferences);
    return data.modulePreferences;
  }, []);

  const value: AuthContextValue = {
    initializing,
    user,
    profile,
    savedLocations,
    userFamilyContext,
    userLedger,
    modulePreferences,
    providers,
    pendingVerificationPath,
    refreshSession,
    register,
    login,
    logout,
    requestPasswordReset,
    resetPassword,
    verifyEmail,
    resendVerification,
    updateProfile,
    uploadAvatar,
    removeAvatar,
    changePassword,
    deleteAccount,
    saveUserLocation,
    setDefaultSavedLocation,
    removeSavedLocation,
    saveUserFamilyContext,
    addUserLedgerEntry,
    removeUserLedgerEntry,
    saveUserModulePreferences,
    setPendingVerificationPath,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
