export type DataProvenance = 'measured' | 'forecast' | 'modeled' | 'sample' | 'unavailable';
export type WeatherAvailability = 'fresh' | 'cached' | 'partial' | 'sample' | 'unavailable';

export type AqiCategory =
  | 'Good'
  | 'Moderate'
  | 'Unhealthy for Sensitive Groups'
  | 'Unhealthy'
  | 'Very Unhealthy'
  | 'Hazardous';

export interface LocationInfo {
  name: string;
  region?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  locationSource?: 'geolocation' | 'search' | 'preset' | 'map';
}

export interface PollutantReading {
  value: number | null;
  unit: string;
  provenance: DataProvenance;
}

export interface AirQualityMetrics {
  usAqi: number | null;
  europeanAqi: number | null;
  category: AqiCategory;
  pm25: PollutantReading;
  pm10: PollutantReading;
  no2: PollutantReading;
  o3: PollutantReading;
  so2: PollutantReading;
  co: PollutantReading;
}

export interface WeatherMetrics {
  temperatureC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  precipitationMm: number | null;
  surfacePressureHpa: number | null;
  weatherTimestamp?: string;
  boundaryLayerNote: string;
  provenance: DataProvenance;
  availability?: WeatherAvailability;
  isStale?: boolean;
  unavailableReason?: string;
  providerSource?: 'open_meteo_weather' | 'met_no_weather' | 'sample' | 'unavailable';
  attribution?: string;
}

export interface MapGridPoint {
  latitude: number;
  longitude: number;
  usAqi: number | null;
  pm25: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  precipitationMm: number | null;
  provenance: DataProvenance;
}

export interface ViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
  zoom: number;
  centerLat: number;
  centerLon: number;
  spansAntimeridian: boolean;
  key: string;
}

export interface MapGridResponse {
  points: MapGridPoint[];
  bounds: [[number, number], [number, number]];
  gridRows?: number;
  gridCols?: number;
  modelTime: string;
  fetchedAt: string;
  source: string;
  provenance: DataProvenance;
  isFallback: boolean;
}

export interface RadarMetadata {
  available: boolean;
  tileUrlTemplate: string | null;
  radarTime: string | null;
  maxNativeZoom: number;
  source: string;
  provenance: DataProvenance;
}

export type StationProvider = 'waqi' | 'openaq' | 'xkdr';
export type StationFreshness = 'live' | 'recent' | 'stale' | 'historical' | 'unknown';
export type AqiStandard = 'us_aqi' | 'eu_aqi' | 'cpcb_aqi' | 'raw_concentration';
export type ProviderId =
  | 'waqi'
  | 'openaq'
  | 'xkdr'
  | 'open_meteo_aq'
  | 'open_meteo_weather'
  | 'cloudflare_weather_proxy'
  | 'met_no_weather'
  | 'rainviewer';
export type ProviderErrorCategory =
  | 'rate_limit'
  | 'timeout'
  | 'auth'
  | 'network'
  | 'upstream_error'
  | 'parse_error'
  | 'unconfigured';

export interface StationPollutantReading {
  parameter: 'pm25' | 'pm10' | 'no2' | 'o3' | 'so2' | 'co';
  label: string;
  value: number;
  unit: string;
  isSubIndex?: boolean;
  timestamp?: string;
}

export interface GroundStation {
  id: string;
  providerId: string;
  provider: StationProvider;
  providerName: string;
  name: string;
  latitude: number;
  longitude: number;
  aqi: number | null;
  aqiScale?: string;
  pollutants: StationPollutantReading[];
  timestamp: string | null;
  freshness: StationFreshness;
  provenance: 'measured';
  stationUrl?: string;
  attribution?: string;
}

export interface ProviderStatusInfo {
  configured: boolean;
  status: 'ok' | 'unconfigured' | 'error' | 'rate_limited';
  message?: string;
}

export interface GroundStationsResponse {
  stations: GroundStation[];
  center: { latitude: number; longitude: number };
  radiusKm: number;
  fetchedAt: string;
  providers: {
    waqi: ProviderStatusInfo;
    openaq: ProviderStatusInfo;
    xkdr?: ProviderStatusInfo;
  };
}

export interface HourlyTrendPoint {
  time: string;
  label: string;
  usAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  windSpeedKmh: number | null;
  provenance: DataProvenance;
}

export interface MeasuredStationSummary {
  id: string;
  name: string;
  provider: string;
  distanceKm: number;
  aqi: number | null;
  aqiScale?: AqiStandard | string;
  timestamp: string | null;
  freshness?: StationFreshness;
  attribution?: string;
  pollutants: Array<{
    parameter: string;
    label: string;
    value: number;
    unit: string;
  }>;
  stationUrl?: string;
}

export interface CanonicalObservation {
  provider: ProviderId;
  dataType: 'measured_station' | 'modeled_air_quality' | 'weather' | 'historical_context';
  provenance: DataProvenance;
  freshness: StationFreshness;
  originalAqi: number | null;
  aqiScale: AqiStandard;
  concentrations: Partial<Record<'pm25' | 'pm10' | 'no2' | 'o3' | 'so2' | 'co', { value: number; unit: string }>>;
  latitude: number;
  longitude: number;
  stationDistanceKm?: number;
  observationTime: string | null;
  fetchTime: string;
  attribution: string;
  cacheEligible: boolean;
}

export interface AirQualitySnapshot {
  location: LocationInfo;
  timestamp: string;
  fetchedAt: string;
  source: string;
  sourceUrl?: string;
  primaryProvenance: DataProvenance;
  aqiScale?: AqiStandard;
  isFallbackSample: boolean;
  isPartialLive?: boolean;
  fallbackReason?: string;
  attributionNotes?: string[];
  measuredStation?: MeasuredStationSummary;
  stationSearchNote?: string;
  observations?: CanonicalObservation[];
  airQuality: AirQualityMetrics;
  weather: WeatherMetrics;
  hourlyTrend: HourlyTrendPoint[];
}

export type BudgetTier = 'low' | 'moderate' | 'flexible';
export type CommuteMode = 'car' | 'public_transit' | 'cycling' | 'walking' | 'remote' | 'mixed';
export type SensitivityGroup = 'none' | 'children' | 'older_adults' | 'respiratory_sensitivity';

export interface FamilySchedule {
  morningCommuteWindow: string;
  schoolOrCareWindow: string;
  outdoorExerciseWindow: string;
  eveningReturnWindow: string;
}

export interface IndoorEquipment {
  hepaPurifiers: number;
  hasMerv13Hvac: boolean;
  hasCorsiRosenthalBox: boolean;
  hasIndoorPmMonitor: boolean;
  hasWindowSeals: boolean;
  hasKitchenExhaust: boolean;
}

export interface FamilyContextProfile {
  householdName: string;
  householdSize: number;
  sensitivities: SensitivityGroup[];
  schedule: FamilySchedule;
  commuteMode: CommuteMode;
  commuteDistanceKm: number;
  budgetConstraint: BudgetTier;
  equipment: IndoorEquipment;
  activityPreferences: string[];
  notes: string;
}

export interface StructuredAIContext {
  location: LocationInfo;
  environmentalData: {
    usAqi: number | null;
    category: AqiCategory;
    pm25: number | null;
    pm10: number | null;
    no2: number | null;
    o3: number | null;
    temperatureC: number | null;
    humidityPct: number | null;
    windSpeedKmh: number | null;
    primaryProvenance: DataProvenance;
    source: string;
    next12hPeakAqi: number | null;
    next12hLowestAqi: number | null;
  };
  dataTimestamps: {
    observationTime: string;
    fetchedAt: string;
  };
  userSchedule: FamilySchedule;
  userPreferences: {
    commuteMode: CommuteMode;
    commuteDistanceKm: number;
    activityPreferences: string[];
    sensitivities: SensitivityGroup[];
    notes: string;
  };
  availableResources: {
    budgetConstraint: BudgetTier;
    equipment: IndoorEquipment;
  };
}

export interface AIRecommendationOutput {
  id: string;
  title: string;
  recommendation: string;
  reasoning: string;
  confidenceOrUncertainty: string;
  relevantDataReferences: string[];
  alternativeAction: string;
  assumptions: string[];
  generatedBy: 'llm' | 'deterministic_fallback';
  providerName?: 'gemini' | 'groq' | 'deterministic_fallback';
  modelName?: string;
  aiAvailabilityNote?: string;
  generatedAt: string;
}

export interface DailyPlanBlock {
  id: string;
  timeWindow: string;
  period: 'Morning' | 'Midday' | 'Afternoon' | 'Evening';
  title: string;
  category: 'commute' | 'outdoor_alt' | 'indoor_air' | 'sustainable_routine';
  guidance: string;
  alternative: string;
  reasoning: string;
  completed: boolean;
}

export interface PlannerResponse {
  summary: AIRecommendationOutput;
  blocks: DailyPlanBlock[];
}

export interface ActionLedgerEntry {
  id: string;
  timestamp: string;
  title: string;
  category: 'transport' | 'indoor_air' | 'activity_shift' | 'source_reduction';
  notes: string;
  transportComparison?: {
    fromMode: CommuteMode;
    toMode: CommuteMode;
    distanceKm: number;
    co2SavedKg: number;
    emissionFactorSource: string;
    assumptions: string[];
  };
  exposureNote: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  structured?: {
    recommendation?: string;
    reasoning?: string;
    confidenceOrUncertainty?: string;
    relevantDataReferences?: string[];
    alternativeAction?: string;
    assumptions?: string[];
    generatedBy: 'llm' | 'deterministic_fallback';
    providerName?: 'gemini' | 'groq' | 'deterministic_fallback';
    modelName?: string;
    aiAvailabilityNote?: string;
  };
}

export type AqiScalePreference = 'us_aqi' | 'eu_aqi';
export type TemperatureUnit = 'celsius' | 'fahrenheit';
export type WindSpeedUnit = 'kmh' | 'mph';
export type ThemePreference = 'kinetic_light' | 'high_contrast';

export interface NotificationPreferences {
  emailAlertsEnabled: boolean;
  aqiThreshold: number;
  dailyBriefingDigest: boolean;
}

export interface PrivacyPreferences {
  allowAiPersonalization: boolean;
  saveSimulatorHistory: boolean;
  locationPrecision: 'city' | 'exact';
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  hasPassword: boolean;
  hasGoogleLinked: boolean;
  createdAt: string;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  avatarDataUrl: string | null;
  preferredLocation: LocationInfo | null;
  aqiScale: AqiScalePreference;
  temperatureUnit: TemperatureUnit;
  windUnit: WindSpeedUnit;
  themePreference: ThemePreference;
  notifications: NotificationPreferences;
  privacy: PrivacyPreferences;
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SavedLocation extends LocationInfo {
  id: string;
  isDefault: boolean;
  createdAt: string;
}

export interface SimulatorHistoryItem {
  id: string;
  timestamp: string;
  fromMode: CommuteMode;
  toMode: CommuteMode;
  distanceKm: number;
  co2SavedKg: number;
}

export interface UserModulePreferences {
  planner: {
    completedBlockIds: string[];
    completedDate: string | null;
  };
  simulator: {
    baselineMode: CommuteMode;
    distanceKm: number;
    history: SimulatorHistoryItem[];
  };
  indoor: {
    defaultRoom: 'bedroom' | 'kitchen' | 'living' | 'kids';
  };
}

export interface AuthSessionBundle {
  authenticated: true;
  user: AuthUser;
  profile: UserProfile;
  savedLocations: SavedLocation[];
  familyContext: FamilyContextProfile;
  ledger: ActionLedgerEntry[];
  modulePreferences: UserModulePreferences;
}

export interface AuthProvidersInfo {
  googleEnabled: boolean;
  emailDeliveryEnabled: boolean;
}

export interface ProviderTelemetry {
  provider: ProviderId;
  displayName: string;
  dataType: 'measured_station' | 'modeled_air_quality' | 'weather' | 'historical_context' | 'radar';
  configured: boolean;
  availability: 'healthy' | 'degraded' | 'rate_limited' | 'circuit_open' | 'unconfigured' | 'untested';
  circuitState: 'closed' | 'open' | 'half_open';
  circuitOpenUntil: string | null;
  cooldownUntil: string | null;
  lastSuccessAt: string | null;
  lastObservationTime: string | null;
  lastFetchTime: string | null;
  lastErrorCategory: ProviderErrorCategory | null;
  lastErrorMessage: string | null;
  recent429Count: number;
  totalRequests: number;
  cacheHits: number;
  staleCacheHits: number;
  cacheEligible: boolean;
  attribution: string;
  termsNote: string;
}

export interface ProvidersStatusResponse {
  timestamp: string;
  overallStatus: 'healthy' | 'degraded' | 'unavailable';
  cacheStats: {
    persistentEntries: number;
    inFlightRequests: number;
    waqiPersistedCount: 0;
  };
  providers: ProviderTelemetry[];
}
