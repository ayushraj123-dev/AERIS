import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  ActionLedgerEntry,
  AIRecommendationOutput,
  AirQualitySnapshot,
  ChatMessage,
  DailyPlanBlock,
  FamilyContextProfile,
  LocationInfo,
  PlannerResponse,
  StructuredAIContext,
} from '../../shared/types';
import { buildStructuredAIContext, DEFAULT_FAMILY_CONTEXT } from '@/lib/contextBuilder';

export type ModuleId =
  | 'dashboard'
  | 'map'
  | 'planner'
  | 'family'
  | 'indoor'
  | 'simulator'
  | 'ledger'
  | 'chat';

const STORAGE_FAMILY_KEY = 'aeris_family_context_v1';
const STORAGE_LEDGER_KEY = 'aeris_impact_ledger_v1';
const STORAGE_LOCATION_KEY = 'aeris_selected_location_v1';

interface AerisContextValue {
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

export function AerisProvider({ children }: { children: React.ReactNode }) {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [location, setLocationState] = useState<LocationInfo | null>(() => loadStoredLocation());
  const [onboardingMapMode, setOnboardingMapMode] = useState<boolean>(false);
  const [userGeolocation, setUserGeolocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [familyContext, setFamilyContext] = useState<FamilyContextProfile>(() =>
    loadStoredJson<FamilyContextProfile>(STORAGE_FAMILY_KEY, DEFAULT_FAMILY_CONTEXT)
  );
  const [ledger, setLedger] = useState<ActionLedgerEntry[]>(() =>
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

  const setLocation = useCallback((loc: LocationInfo) => {
    setLocationState(loc);
    setOnboardingMapMode(false);
    try {
      localStorage.setItem(STORAGE_LOCATION_KEY, JSON.stringify(loc));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const clearLocation = useCallback(() => {
    setLocationState(null);
    setSnapshot(null);
    setSnapshotError(null);
    setRecommendation(null);
    setPlanner(null);
    setOnboardingMapMode(false);
    setActiveModule('dashboard');
    try {
      localStorage.removeItem(STORAGE_LOCATION_KEY);
    } catch {
      // ignore
    }
  }, []);

  const updateFamilyContext = useCallback((next: FamilyContextProfile) => {
    setFamilyContext(next);
    try {
      localStorage.setItem(STORAGE_FAMILY_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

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

      const res = await fetch(`/api/air-quality?${params.toString()}`);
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
    if (location) {
      void refreshSnapshot();
    }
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context: structuredContext }),
      });
      if (!res.ok) throw new Error('Planner request failed');
      const data = (await res.json()) as PlannerResponse;
      setPlanner(data);
    } catch {
      // ignore
    } finally {
      setLoadingPlanner(false);
    }
  }, [structuredContext]);

  useEffect(() => {
    if (structuredContext) {
      void refreshRecommendation();
      void refreshPlanner();
    }
  }, [structuredContext, refreshRecommendation, refreshPlanner]);

  const togglePlanBlock = useCallback((blockId: string) => {
    setPlanner((prev) => {
      if (!prev) return prev;
      const updatedBlocks: DailyPlanBlock[] = prev.blocks.map((b) =>
        b.id === blockId ? { ...b, completed: !b.completed } : b
      );
      return { ...prev, blocks: updatedBlocks };
    });
  }, []);

  const addLedgerEntry = useCallback((entry: Omit<ActionLedgerEntry, 'id' | 'timestamp'>) => {
    const newEntry: ActionLedgerEntry = {
      ...entry,
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    setLedger((prev) => {
      const next = [newEntry, ...prev];
      try {
        localStorage.setItem(STORAGE_LEDGER_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const removeLedgerEntry = useCallback((id: string) => {
    setLedger((prev) => {
      const next = prev.filter((item) => item.id !== id);
      try {
        localStorage.setItem(STORAGE_LEDGER_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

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

  const value: AerisContextValue = {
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
  };

  return <AerisContext.Provider value={value}>{children}</AerisContext.Provider>;
}

export function useAeris() {
  const ctx = useContext(AerisContext);
  if (!ctx) throw new Error('useAeris must be used inside AerisProvider');
  return ctx;
}
