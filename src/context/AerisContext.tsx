import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActionLedgerEntry,
  AIRecommendationOutput,
  AirQualityMetrics,
  AirQualitySnapshot,
  ChatMessage,
  DailyPlanBlock,
  FamilyContextProfile,
  LocationInfo,
  PlannerResponse,
  StructuredAIContext,
  UserModulePreferences,
} from '../../shared/types';
import { buildStructuredAIContext, DEFAULT_FAMILY_CONTEXT } from '@/lib/contextBuilder';
import { useAuth } from '@/context/AuthContext';
import {
  buildRouteUrl,
  parseLocationRoute,
  type AppRoute,
  type ParsedRoute,
} from '@/lib/routes';

export type ModuleId =
  | 'dashboard'
  | 'map'
  | 'planner'
  | 'family'
  | 'indoor'
  | 'simulator'
  | 'ledger'
  | 'chat'
  | 'profile'
  | 'contact';

const STORAGE_FAMILY_KEY = 'aeris_family_context_v1';
const STORAGE_LEDGER_KEY = 'aeris_impact_ledger_v1';
const STORAGE_LOCATION_KEY = 'aeris_selected_location_v1';

interface AerisContextValue {
  parsedRoute: ParsedRoute;
  currentRoute: AppRoute;
  navigate: (route: AppRoute, options?: { redirectTo?: string | null; replace?: boolean }) => void;
  navigateUrl: (url: string, replace?: boolean) => void;
  activeModule: ModuleId;
  setActiveModule: (id: ModuleId) => void;
  location: LocationInfo | null;
  setLocation: (loc: LocationInfo) => void;
  clearLocation: () => void;
  onboardingMapMode: boolean;
  setOnboardingMapMode: (open: boolean) => void;
  userGeolocation: { latitude: number; longitude: number } | null;
  setUserGeolocation: (coords: { latitude: number; longitude: number } | null) => void;
  snapshot: AirQualitySnapshot | null;
  loadingSnapshot: boolean;
  snapshotError: string | null;
  refreshSnapshot: () => Promise<void>;
  familyContext: FamilyContextProfile;
  updateFamilyContext: (next: FamilyContextProfile) => void;
  structuredContext: StructuredAIContext | null;
  recommendation: AIRecommendationOutput | null;
  loadingRecommendation: boolean;
  refreshRecommendation: () => Promise<void>;
  planner: PlannerResponse | null;
  loadingPlanner: boolean;
  refreshPlanner: () => Promise<void>;
  togglePlanBlock: (blockId: string) => void;
  ledger: ActionLedgerEntry[];
  addLedgerEntry: (entry: Omit<ActionLedgerEntry, 'id' | 'timestamp'>) => void;
  removeLedgerEntry: (id: string) => void;
  chatMessages: ChatMessage[];
  sendingChat: boolean;
  sendChatMessage: (message: string) => Promise<void>;
  clearChat: () => void;
  modulePreferences: UserModulePreferences;
  updateModulePrefs: (patch: Partial<UserModulePreferences>) => void;
  formatTemperature: (tempC: number | null) => string;
  formatWindSpeed: (windKmh: number | null) => string;
  getPrimaryAqiDisplay: (metrics: AirQualityMetrics) => { value: number | null; label: string };
}

const AerisContext = createContext<AerisContextValue | undefined>(undefined);

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadStoredLocation(): LocationInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocationInfo>;
    if (
      typeof parsed.name === 'string' &&
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number'
    ) {
      return {
        name: parsed.name,
        region: parsed.region,
        country: parsed.country || 'Unknown',
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        timezone: parsed.timezone || 'auto',
        locationSource: parsed.locationSource,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function AerisProvider({ children }: { children: React.ReactNode }) {
  const {
    user,
    profile,
    savedLocations,
    userFamilyContext,
    userLedger,
    modulePreferences,
    saveUserLocation,
    saveUserFamilyContext,
    addUserLedgerEntry,
    removeUserLedgerEntry,
    saveUserModulePreferences,
  } = useAuth();

  const [parsedRoute, setParsedRoute] = useState<ParsedRoute>(() => parseLocationRoute());
  const [activeModule, setActiveModuleState] = useState<ModuleId>(() => {
    const initial = parseLocationRoute();
    if (initial.route === 'map') return 'map';
    if (initial.route === 'profile') return 'profile';
    if (initial.route === 'contact') return 'contact';
    return 'dashboard';
  });

  const [location, setLocationState] = useState<LocationInfo | null>(() => loadStoredLocation());
  const [onboardingMapMode, setOnboardingMapMode] = useState<boolean>(false);
  const [userGeolocation, setUserGeolocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);

  const [guestFamilyContext, setGuestFamilyContext] = useState<FamilyContextProfile>(() =>
    loadStoredJson<FamilyContextProfile>(STORAGE_FAMILY_KEY, DEFAULT_FAMILY_CONTEXT)
  );
  const [guestLedger, setGuestLedger] = useState<ActionLedgerEntry[]>(() =>
    loadStoredJson<ActionLedgerEntry[]>(STORAGE_LEDGER_KEY, [])
  );

  const [snapshot, setSnapshot] = useState<AirQualitySnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState<boolean>(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const [recommendation, setRecommendation] = useState<AIRecommendationOutput | null>(null);
  const [loadingRecommendation, setLoadingRecommendation] = useState<boolean>(false);

  const [planner, setPlanner] = useState<PlannerResponse | null>(null);
  const [loadingPlanner, setLoadingPlanner] = useState<boolean>(false);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [sendingChat, setSendingChat] = useState<boolean>(false);

  const prevUserIdRef = useRef<string | null>(null);

  const navigateUrl = useCallback((url: string, replace = false) => {
    if (typeof window !== 'undefined') {
      if (replace) {
        window.history.replaceState({}, '', url);
      } else {
        window.history.pushState({}, '', url);
      }
      const next = parseLocationRoute(window.location.pathname, window.location.search);
      setParsedRoute(next);
      if (next.route === 'profile') setActiveModuleState('profile');
      else if (next.route === 'contact') setActiveModuleState('contact');
      else if (next.route === 'map') setActiveModuleState('map');
      else if (next.route === 'app') {
        setActiveModuleState((cur) => (cur === 'profile' || cur === 'contact' ? 'dashboard' : cur));
      }
    }
  }, []);

  const navigate = useCallback(
    (route: AppRoute, options?: { redirectTo?: string | null; replace?: boolean }) => {
      const targetUrl = buildRouteUrl(route, options);
      navigateUrl(targetUrl, Boolean(options?.replace));
    },
    [navigateUrl]
  );

  useEffect(() => {
    function onPopState() {
      const next = parseLocationRoute();
      setParsedRoute(next);
      if (next.route === 'profile') setActiveModuleState('profile');
      else if (next.route === 'contact') setActiveModuleState('contact');
      else if (next.route === 'map') setActiveModuleState('map');
      else if (next.route === 'app') {
        setActiveModuleState((cur) => (cur === 'profile' || cur === 'contact' ? 'dashboard' : cur));
      }
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Synchronize authenticated user data cleanly and isolate on logout/switch
  useEffect(() => {
    const currentId = user?.id ?? null;
    if (prevUserIdRef.current !== currentId) {
      prevUserIdRef.current = currentId;
      setRecommendation(null);
      setPlanner(null);
      setChatMessages([]);
      if (currentId) {
        const preferred =
          profile?.preferredLocation ??
          savedLocations.find((l) => l.isDefault) ??
          savedLocations[0] ??
          null;
        if (preferred) {
          setLocationState((prev) =>
            prev &&
            Math.abs(prev.latitude - preferred.latitude) < 0.0005 &&
            Math.abs(prev.longitude - preferred.longitude) < 0.0005 &&
            prev.name === preferred.name
              ? prev
              : preferred
          );
        }
      } else {
        setLocationState(loadStoredLocation());
        setActiveModuleState((cur) => (cur === 'profile' ? 'dashboard' : cur));
      }
    }
  }, [user?.id, profile?.preferredLocation, savedLocations]);

  const setActiveModule = useCallback(
    (id: ModuleId) => {
      setActiveModuleState(id);
      if (id === 'profile') {
        navigate('profile');
      } else if (id === 'contact') {
        navigate('contact');
      } else if (id === 'map' && parsedRoute.route !== 'app') {
        navigate('map');
      } else if (parsedRoute.route !== 'app') {
        navigate('app');
      }
    },
    [navigate, parsedRoute.route]
  );

  const familyContext = user && userFamilyContext ? userFamilyContext : guestFamilyContext;
  const ledger = user && userLedger ? userLedger : guestLedger;

  const setLocation = useCallback(
    (loc: LocationInfo) => {
      setLocationState(loc);
      setOnboardingMapMode(false);
      if (user) {
        void saveUserLocation(loc, true).catch(() => undefined);
      } else {
        try {
          localStorage.setItem(STORAGE_LOCATION_KEY, JSON.stringify(loc));
        } catch {
          // ignore
        }
      }
    },
    [user, saveUserLocation]
  );

  const clearLocation = useCallback(() => {
    setLocationState(null);
    setSnapshot(null);
    setSnapshotError(null);
    setRecommendation(null);
    setPlanner(null);
    setOnboardingMapMode(false);
    setActiveModuleState('dashboard');
    if (!user) {
      try {
        localStorage.removeItem(STORAGE_LOCATION_KEY);
      } catch {
        // ignore
      }
    }
  }, [user]);

  const updateFamilyContext = useCallback(
    (next: FamilyContextProfile) => {
      if (user) {
        void saveUserFamilyContext(next).catch(() => undefined);
      } else {
        setGuestFamilyContext(next);
        try {
          localStorage.setItem(STORAGE_FAMILY_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
    },
    [user, saveUserFamilyContext]
  );

  const updateModulePrefs = useCallback(
    (patch: Partial<UserModulePreferences>) => {
      if (user) {
        void saveUserModulePreferences(patch).catch(() => undefined);
      }
    },
    [user, saveUserModulePreferences]
  );

  const lastAutoFetchKeyRef = useRef<string | null>(null);

  const refreshSnapshot = useCallback(async () => {
    if (!location) return;
    setLoadingSnapshot(true);
    setSnapshotError(null);
    try {
      const params = new URLSearchParams({
        lat: String(location.latitude),
        lon: String(location.longitude),
        name: location.name,
        country: location.country,
        timezone: location.timezone,
      });
      if (location.region) params.set('region', location.region);

      const res = await fetch(`/api/air-quality?${params.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to load air quality (${res.status})`);
      }
      const data = (await res.json()) as AirQualitySnapshot;
      setSnapshot(data);
    } catch (err) {
      setSnapshotError(err instanceof Error ? err.message : 'Unable to reach AERIS backend');
    } finally {
      setLoadingSnapshot(false);
    }
  }, [location]);

  useEffect(() => {
    if (!location) {
      lastAutoFetchKeyRef.current = null;
      return;
    }
    const coordKey = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;
    if (lastAutoFetchKeyRef.current === coordKey) return;
    lastAutoFetchKeyRef.current = coordKey;
    void refreshSnapshot();
  }, [location, refreshSnapshot]);

  const structuredContext = useMemo(() => {
    if (!snapshot) return null;
    return buildStructuredAIContext(snapshot, familyContext);
  }, [snapshot, familyContext]);

  const refreshRecommendation = useCallback(async () => {
    if (!structuredContext) return;
    setLoadingRecommendation(true);
    try {
      const res = await fetch('/api/ai/recommend', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: structuredContext }),
      });
      if (!res.ok) throw new Error('Recommendation request failed');
      const data = (await res.json()) as AIRecommendationOutput;
      setRecommendation(data);
    } catch {
      // keep previous or null
    } finally {
      setLoadingRecommendation(false);
    }
  }, [structuredContext]);

  const refreshPlanner = useCallback(async () => {
    if (!structuredContext) return;
    setLoadingPlanner(true);
    try {
      const res = await fetch('/api/ai/planner', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: structuredContext }),
      });
      if (!res.ok) throw new Error('Planner request failed');
      const data = (await res.json()) as PlannerResponse;
      const savedCompleted =
        user && modulePreferences.planner.completedDate === todayKey()
          ? new Set(modulePreferences.planner.completedBlockIds)
          : new Set<string>();
      setPlanner({
        ...data,
        blocks: data.blocks.map((b) => ({
          ...b,
          completed: b.completed || savedCompleted.has(b.id),
        })),
      });
    } catch {
      // ignore
    } finally {
      setLoadingPlanner(false);
    }
  }, [structuredContext, user, modulePreferences.planner.completedBlockIds, modulePreferences.planner.completedDate]);

  useEffect(() => {
    if (structuredContext) {
      void refreshRecommendation();
      void refreshPlanner();
    }
  }, [structuredContext, refreshRecommendation, refreshPlanner]);

  const togglePlanBlock = useCallback(
    (blockId: string) => {
      setPlanner((prev) => {
        if (!prev) return prev;
        const updatedBlocks: DailyPlanBlock[] = prev.blocks.map((b) =>
          b.id === blockId ? { ...b, completed: !b.completed } : b
        );
        if (user) {
          const completedBlockIds = updatedBlocks.filter((b) => b.completed).map((b) => b.id);
          void saveUserModulePreferences({
            planner: { completedBlockIds, completedDate: todayKey() },
          }).catch(() => undefined);
        }
        return { ...prev, blocks: updatedBlocks };
      });
    },
    [user, saveUserModulePreferences]
  );

  const addLedgerEntry = useCallback(
    (entry: Omit<ActionLedgerEntry, 'id' | 'timestamp'>) => {
      if (user) {
        void addUserLedgerEntry(entry).catch(() => undefined);
        return;
      }
      const newEntry: ActionLedgerEntry = {
        ...entry,
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      };
      setGuestLedger((prev) => {
        const next = [newEntry, ...prev];
        try {
          localStorage.setItem(STORAGE_LEDGER_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [user, addUserLedgerEntry]
  );

  const removeLedgerEntry = useCallback(
    (id: string) => {
      if (user) {
        void removeUserLedgerEntry(id).catch(() => undefined);
        return;
      }
      setGuestLedger((prev) => {
        const next = prev.filter((item) => item.id !== id);
        try {
          localStorage.setItem(STORAGE_LEDGER_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [user, removeUserLedgerEntry]
  );

  const sendChatMessage = useCallback(
    async (message: string) => {
      if (!structuredContext || !message.trim()) return;
      const userMsg: ChatMessage = {
        id: `usr-${Date.now()}`,
        role: 'user',
        content: message.trim(),
        timestamp: new Date().toISOString(),
      };
      setChatMessages((prev) => [...prev, userMsg]);
      setSendingChat(true);

      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context: structuredContext,
            message: userMsg.content,
            history: chatMessages.map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        if (!res.ok) {
          throw new Error('Failed to get AI response');
        }
        const reply = (await res.json()) as ChatMessage;
        setChatMessages((prev) => [...prev, reply]);
      } catch {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content:
              'I could not reach the AERIS AI service right now. Please verify the backend server is running and try again.',
            timestamp: new Date().toISOString(),
          },
        ]);
      } finally {
        setSendingChat(false);
      }
    },
    [structuredContext, chatMessages]
  );

  const clearChat = useCallback(() => {
    setChatMessages([]);
  }, []);

  const formatTemperature = useCallback(
    (tempC: number | null): string => {
      if (tempC === null || Number.isNaN(tempC)) return '—';
      if (profile?.temperatureUnit === 'fahrenheit') {
        return `${((tempC * 9) / 5 + 32).toFixed(1)}°F`;
      }
      return `${tempC.toFixed(1)}°C`;
    },
    [profile?.temperatureUnit]
  );

  const formatWindSpeed = useCallback(
    (windKmh: number | null): string => {
      if (windKmh === null || Number.isNaN(windKmh)) return '—';
      if (profile?.windUnit === 'mph') {
        return `${(windKmh * 0.621371).toFixed(1)} mph`;
      }
      return `${windKmh.toFixed(1)} km/h`;
    },
    [profile?.windUnit]
  );

  const getPrimaryAqiDisplay = useCallback(
    (metrics: AirQualityMetrics): { value: number | null; label: string } => {
      if (profile?.aqiScale === 'eu_aqi' && metrics.europeanAqi !== null) {
        return { value: metrics.europeanAqi, label: 'EU AQI' };
      }
      return { value: metrics.usAqi, label: 'US AQI' };
    },
    [profile?.aqiScale]
  );

  const value: AerisContextValue = {
    parsedRoute,
    currentRoute: parsedRoute.route,
    navigate,
    navigateUrl,
    activeModule,
    setActiveModule,
    location,
    setLocation,
    clearLocation,
    onboardingMapMode,
    setOnboardingMapMode,
    userGeolocation,
    setUserGeolocation,
    snapshot,
    loadingSnapshot,
    snapshotError,
    refreshSnapshot,
    familyContext,
    updateFamilyContext,
    structuredContext,
    recommendation,
    loadingRecommendation,
    refreshRecommendation,
    planner,
    loadingPlanner,
    refreshPlanner,
    togglePlanBlock,
    ledger,
    addLedgerEntry,
    removeLedgerEntry,
    chatMessages,
    sendingChat,
    sendChatMessage,
    clearChat,
    modulePreferences,
    updateModulePrefs,
    formatTemperature,
    formatWindSpeed,
    getPrimaryAqiDisplay,
  };

  return <AerisContext.Provider value={value}>{children}</AerisContext.Provider>;
}

export function useAeris() {
  const ctx = useContext(AerisContext);
  if (!ctx) throw new Error('useAeris must be used inside AerisProvider');
  return ctx;
}
