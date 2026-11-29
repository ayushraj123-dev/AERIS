import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import L from 'leaflet';
import {
  ImageOverlay,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  CloudRain,
  Compass,
  Crosshair,
  Database,
  Droplets,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Search,
  Thermometer,
  Wind,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import {
  requestBrowserLocation,
  reverseGeocodeCoords,
  searchCities,
} from '@/lib/locationService';
import { cn, formatTimestamp, getAqiMeta, getProvenanceBadge } from '@/lib/utils';
import { renderModelFieldDataUrl } from '@/lib/mapInterpolation';
import { hasViewportMateriallyChanged, normalizeViewportBounds } from '@/lib/viewport';
import { WindStreamlineLayer } from '@/components/map/WindStreamlineLayer';
import { AERIS_SNAPPY_SPRING, AnimatedNumber, LivePulse } from '@/components/ui/motion';
import type {
  AirQualitySnapshot,
  GroundStation,
  GroundStationsResponse,
  LocationInfo,
  MapGridResponse,
  RadarMetadata,
  ViewportBounds,
} from '../../../shared/types';
import { Badge, Button, Input, Surface } from '@/components/ui/primitives';

type MapLayerType = 'air_quality' | 'stations' | 'wind' | 'precipitation' | 'base';

function createStationMarkerIcon(station: GroundStation) {
  const hasAqi = station.aqi !== null;
  const color = hasAqi ? getAqiMeta(station.aqi).ringColor : '#E2EAF3';
  const textColor =
    !hasAqi || (station.aqi! > 100 && station.aqi! <= 150) ? '#0E1726' : '#FFFFFF';
  const label = hasAqi ? String(Math.round(station.aqi!)) : '—';
  const isStale = station.freshness === 'stale';
  const borderStyle = isStale ? '2px dashed #0E1726' : '2px solid #FFFFFF';
  const opacity = isStale ? '0.72' : '1';

  return L.divIcon({
    className: 'aeris-station-pin',
    html: `<div style="min-width:28px;height:24px;padding:0 6px;border-radius:8px;background:${color};color:${textColor};font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:${borderStyle};opacity:${opacity};box-shadow:0 4px 12px rgba(14,23,38,0.28);">${label}</div>`,
    iconSize: [30, 24],
    iconAnchor: [15, 12],
  });
}

function createClusterIcon(count: number) {
  return L.divIcon({
    className: 'aeris-station-cluster',
    html: `<div style="min-width:36px;height:28px;padding:0 8px;border-radius:10px;background:#1D4ED8;color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #FFFFFF;box-shadow:0 4px 14px rgba(29,78,216,0.38);">${count} stn</div>`,
    iconSize: [42, 28],
    iconAnchor: [21, 14],
  });
}

function clusterStations(
  stations: GroundStation[],
  zoom: number
): Array<
  | { type: 'single'; station: GroundStation }
  | { type: 'cluster'; lat: number; lon: number; stations: GroundStation[] }
> {
  if (stations.length <= 24 || zoom >= 12) {
    return stations.map((station) => ({ type: 'single', station }));
  }
  const cellDeg = zoom <= 8 ? 0.08 : 0.03;
  const buckets = new Map<string, GroundStation[]>();
  for (const s of stations) {
    const key = `${Math.round(s.latitude / cellDeg)},${Math.round(s.longitude / cellDeg)}`;
    const list = buckets.get(key) ?? [];
    list.push(s);
    buckets.set(key, list);
  }
  const out: Array<
    | { type: 'single'; station: GroundStation }
    | { type: 'cluster'; lat: number; lon: number; stations: GroundStation[] }
  > = [];
  for (const group of buckets.values()) {
    if (group.length === 1) {
      out.push({ type: 'single', station: group[0] });
    } else {
      const avgLat = group.reduce((a, b) => a + b.latitude, 0) / group.length;
      const avgLon = group.reduce((a, b) => a + b.longitude, 0) / group.length;
      out.push({ type: 'cluster', lat: avgLat, lon: avgLon, stations: group });
    }
  }
  return out;
}

const SELECTED_MARKER_ICON = L.divIcon({
  className: 'aeris-selected-pin',
  html: `<div style="width:18px;height:18px;border-radius:9999px;background:#1D4ED8;border:3px solid #FFFFFF;box-shadow:0 4px 14px rgba(29,78,216,0.45);"></div>`,
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const USER_MARKER_ICON = L.divIcon({
  className: 'aeris-user-pin',
  html: `<div style="width:14px;height:14px;border-radius:9999px;background:#10B981;border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(16,185,129,0.45);"></div>`,
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

interface FlyTarget {
  lat: number;
  lon: number;
  zoom: number;
  nonce: number;
}

function MapEventController({
  flyTarget,
  onViewportChange,
  onSelectCoords,
}: {
  flyTarget: FlyTarget | null;
  onViewportChange: (vp: ViewportBounds) => void;
  onSelectCoords: (lat: number, lon: number) => void;
}) {
  const map = useMap();
  const lastNonceRef = useRef<number>(-1);

  const emitViewport = useCallback(() => {
    const b = map.getBounds();
    const vp = normalizeViewportBounds(
      b.getNorth(),
      b.getSouth(),
      b.getEast(),
      b.getWest(),
      map.getZoom()
    );
    onViewportChange(vp);
  }, [map, onViewportChange]);

  useEffect(() => {
    map.whenReady(() => {
      emitViewport();
    });
  }, [map, emitViewport]);

  useEffect(() => {
    if (!flyTarget || flyTarget.nonce === lastNonceRef.current) return;
    lastNonceRef.current = flyTarget.nonce;
    map.setView([flyTarget.lat, flyTarget.lon], flyTarget.zoom, { animate: true });
  }, [flyTarget, map]);

  useMapEvents({
    moveend() {
      emitViewport();
    },
    zoomend() {
      emitViewport();
    },
    click(e) {
      onSelectCoords(Number(e.latlng.lat.toFixed(4)), Number(e.latlng.lng.toFixed(4)));
    },
  });

  return null;
}

const LAYER_OPTIONS: Array<{ id: MapLayerType; label: string; short: string }> = [
  { id: 'air_quality', label: 'Modeled Air Quality', short: 'AQI Field' },
  { id: 'stations', label: 'Ground Stations', short: 'Stations' },
  { id: 'wind', label: 'Wind Streamlines', short: 'Wind' },
  { id: 'precipitation', label: 'Precipitation Radar', short: 'Radar' },
  { id: 'base', label: 'Base Map', short: 'Base' },
];

export function EnvironmentalMapModule({ onboardingMode = false }: { onboardingMode?: boolean }) {
  const {
    location: activeLocation,
    snapshot: activeSnapshot,
    setLocation,
    setActiveModule,
    setOnboardingMapMode,
    userGeolocation,
    setUserGeolocation,
  } = useAeris();

  const initialCenter: [number, number] = activeLocation
    ? [activeLocation.latitude, activeLocation.longitude]
    : userGeolocation
    ? [userGeolocation.latitude, userGeolocation.longitude]
    : [20, 0];
  const initialZoom = activeLocation || userGeolocation ? 10 : 3;

  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null);
  const [viewport, setViewport] = useState<ViewportBounds | null>(null);
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lon: number } | null>(
    activeLocation ? { lat: activeLocation.latitude, lon: activeLocation.longitude } : null
  );
  const [selectedSnapshot, setSelectedSnapshot] = useState<AirQualitySnapshot | null>(null);
  const [loadingPoint, setLoadingPoint] = useState<boolean>(false);
  const [pointError, setPointError] = useState<string | null>(null);

  const [activeLayer, setActiveLayer] = useState<MapLayerType>('air_quality');
  const [gridResponse, setGridResponse] = useState<MapGridResponse | null>(null);
  const [loadingGrid, setLoadingGrid] = useState<boolean>(false);
  const [radarMeta, setRadarMeta] = useState<RadarMetadata | null>(null);
  const [loadingRadar, setLoadingRadar] = useState<boolean>(false);
  const [radarTileError, setRadarTileError] = useState<boolean>(false);
  const [stationsResponse, setStationsResponse] = useState<GroundStationsResponse | null>(null);
  const [loadingStations, setLoadingStations] = useState<boolean>(false);
  const [selectedStation, setSelectedStation] = useState<GroundStation | null>(null);
  const [loadingStationDetail, setLoadingStationDetail] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LocationInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState(false);

  const snapshotCacheRef = useRef<Map<string, AirQualitySnapshot>>(new Map());
  const gridCacheRef = useRef<Map<string, MapGridResponse>>(new Map());
  const stationsCacheRef = useRef<Map<string, GroundStationsResponse>>(new Map());
  const gridAbortRef = useRef<AbortController | null>(null);
  const stationsAbortRef = useRef<AbortController | null>(null);
  const gridReqIdRef = useRef<number>(0);
  const stationsReqIdRef = useRef<number>(0);
  const lastGridVpRef = useRef<ViewportBounds | null>(null);
  const lastStationsVpRef = useRef<ViewportBounds | null>(null);

  const loadPointData = useCallback(
    async (lat: number, lon: number, knownLocation?: LocationInfo) => {
      setSelectedCoords({ lat, lon });
      setPointError(null);
      setInspectorOpen(true);
      const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      if (
        activeSnapshot &&
        Math.abs(activeSnapshot.location.latitude - lat) < 0.002 &&
        Math.abs(activeSnapshot.location.longitude - lon) < 0.002
      ) {
        snapshotCacheRef.current.set(cacheKey, activeSnapshot);
        setSelectedSnapshot(activeSnapshot);
        return;
      }
      const cached = snapshotCacheRef.current.get(cacheKey);
      if (cached && !knownLocation) {
        setSelectedSnapshot(cached);
        return;
      }

      setLoadingPoint(true);
      try {
        const resolved =
          knownLocation ?? (await reverseGeocodeCoords(lat, lon)).location;
        const params = new URLSearchParams({
          lat: String(lat),
          lon: String(lon),
          name: resolved.name,
          country: resolved.country,
          timezone: resolved.timezone,
        });
        if (resolved.region) params.set('region', resolved.region);

        const res = await fetch(`/api/air-quality?${params.toString()}`);
        if (!res.ok) throw new Error(`Failed to fetch environmental data (${res.status})`);
        const snap = (await res.json()) as AirQualitySnapshot;
        snap.location.locationSource = knownLocation?.locationSource ?? 'map';
        snapshotCacheRef.current.set(cacheKey, snap);
        setSelectedSnapshot(snap);
      } catch (err) {
        setPointError(
          err instanceof Error ? err.message : 'Unable to load environmental data for this point.'
        );
      } finally {
        setLoadingPoint(false);
      }
    },
    [activeSnapshot]
  );

  const loadGridForViewport = useCallback(async (vp: ViewportBounds, force = false) => {
    if (
      !force &&
      !hasViewportMateriallyChanged(lastGridVpRef.current, vp) &&
      gridCacheRef.current.has(vp.key)
    ) {
      return;
    }

    const cached = gridCacheRef.current.get(vp.key);
    if (cached) {
      lastGridVpRef.current = vp;
      setGridResponse(cached);
      return;
    }

    gridAbortRef.current?.abort();
    const controller = new AbortController();
    gridAbortRef.current = controller;
    const reqId = ++gridReqIdRef.current;

    setLoadingGrid(true);
    try {
      const qs = new URLSearchParams({
        north: String(vp.north),
        south: String(vp.south),
        east: String(vp.east),
        west: String(vp.west),
        zoom: String(vp.zoom),
        spansAntimeridian: String(vp.spansAntimeridian),
      });
      const res = await fetch(`/api/map-grid?${qs.toString()}`, { signal: controller.signal });
      if (!res.ok) throw new Error('Grid fetch failed');
      const data = (await res.json()) as MapGridResponse;
      if (reqId !== gridReqIdRef.current) return;
      gridCacheRef.current.set(vp.key, data);
      lastGridVpRef.current = vp;
      setGridResponse(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (reqId === gridReqIdRef.current) setGridResponse(null);
    } finally {
      if (reqId === gridReqIdRef.current) setLoadingGrid(false);
    }
  }, []);

  const fieldDataUrl = useMemo(() => {
    if (!gridResponse || gridResponse.isFallback) return null;
    return renderModelFieldDataUrl(gridResponse.points, gridResponse.bounds, 160, 160);
  }, [gridResponse]);

  const loadRadarMeta = useCallback(async () => {
    if (radarMeta) return;
    setLoadingRadar(true);
    setRadarTileError(false);
    try {
      const res = await fetch('/api/radar-meta');
      if (!res.ok) throw new Error('Radar metadata failed');
      const data = (await res.json()) as RadarMetadata;
      setRadarMeta(data);
    } catch {
      setRadarMeta({
        available: false,
        tileUrlTemplate: null,
        radarTime: null,
        maxNativeZoom: 7,
        source: 'RainViewer Radar Unavailable',
        provenance: 'sample',
      });
    } finally {
      setLoadingRadar(false);
    }
  }, [radarMeta]);

  const loadStationsForViewport = useCallback(async (vp: ViewportBounds, force = false) => {
    if (
      !force &&
      !hasViewportMateriallyChanged(lastStationsVpRef.current, vp) &&
      stationsCacheRef.current.has(vp.key)
    ) {
      return;
    }

    const cached = stationsCacheRef.current.get(vp.key);
    if (cached) {
      lastStationsVpRef.current = vp;
      setStationsResponse(cached);
      return;
    }

    stationsAbortRef.current?.abort();
    const controller = new AbortController();
    stationsAbortRef.current = controller;
    const reqId = ++stationsReqIdRef.current;

    setLoadingStations(true);
    try {
      const qs = new URLSearchParams({
        north: String(vp.north),
        south: String(vp.south),
        east: String(vp.east),
        west: String(vp.west),
        zoom: String(vp.zoom),
        spansAntimeridian: String(vp.spansAntimeridian),
      });
      const res = await fetch(`/api/ground-stations?${qs.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Ground stations fetch failed');
      const data = (await res.json()) as GroundStationsResponse;
      if (reqId !== stationsReqIdRef.current) return;
      stationsCacheRef.current.set(vp.key, data);
      lastStationsVpRef.current = vp;
      setStationsResponse(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (reqId === stationsReqIdRef.current) setStationsResponse(null);
    } finally {
      if (reqId === stationsReqIdRef.current) setLoadingStations(false);
    }
  }, []);

  const handleSelectStation = useCallback(async (station: GroundStation) => {
    setSelectedStation(station);
    setInspectorOpen(true);
    setLoadingStationDetail(true);
    try {
      const res = await fetch(
        `/api/ground-stations/detail?provider=${encodeURIComponent(
          station.provider
        )}&id=${encodeURIComponent(station.providerId)}`
      );
      if (res.ok) {
        const detailed = (await res.json()) as GroundStation;
        setSelectedStation(detailed);
      }
    } catch {
      // keep summary
    } finally {
      setLoadingStationDetail(false);
    }
  }, []);

  const clusteredStations = useMemo(
    () => clusterStations(stationsResponse?.stations ?? [], viewport?.zoom ?? initialZoom),
    [stationsResponse, viewport?.zoom, initialZoom]
  );

  useEffect(() => {
    if (activeLocation) {
      void loadPointData(activeLocation.latitude, activeLocation.longitude, activeLocation);
    }
  }, [activeLocation, loadPointData]);

  useEffect(() => {
    if (!viewport) return;
    const timer = setTimeout(() => {
      if (activeLayer === 'air_quality' || activeLayer === 'wind') {
        void loadGridForViewport(viewport);
      } else if (activeLayer === 'stations') {
        void loadStationsForViewport(viewport);
      } else if (activeLayer === 'precipitation') {
        void loadRadarMeta();
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [viewport, activeLayer, loadGridForViewport, loadStationsForViewport, loadRadarMeta]);

  useEffect(() => {
    return () => {
      gridAbortRef.current?.abort();
      stationsAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await searchCities(trimmed);
        if (!cancelled) setSearchResults(data.results);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const data = await searchCities(searchQuery);
      setSearchResults(data.results);
      if (data.results[0]) {
        handleSelectSearchResult(data.results[0]);
      }
    } finally {
      setSearching(false);
    }
  }

  function handleSelectSearchResult(loc: LocationInfo) {
    setSearchResults([]);
    setSelectedStation(null);
    setFlyTarget({ lat: loc.latitude, lon: loc.longitude, zoom: 10, nonce: Date.now() });
    void loadPointData(loc.latitude, loc.longitude, loc);
  }

  function handleMapClick(lat: number, lon: number) {
    setSelectedStation(null);
    void loadPointData(lat, lon);
  }

  async function handleUseMyLocation() {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const { location: geoLoc, coords } = await requestBrowserLocation();
      setUserGeolocation(coords);
      setSelectedStation(null);
      setFlyTarget({ lat: coords.latitude, lon: coords.longitude, zoom: 11, nonce: Date.now() });
      void loadPointData(coords.latitude, coords.longitude, geoLoc);
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : 'Unable to detect current location.');
    } finally {
      setGeoLoading(false);
    }
  }

  function handleRecenter() {
    if (selectedCoords) {
      setFlyTarget({ lat: selectedCoords.lat, lon: selectedCoords.lon, zoom: 10, nonce: Date.now() });
    } else if (activeLocation) {
      setFlyTarget({
        lat: activeLocation.latitude,
        lon: activeLocation.longitude,
        zoom: 10,
        nonce: Date.now(),
      });
    }
  }

  function handleSetAsActiveLocation() {
    if (!selectedSnapshot) return;
    setLocation(selectedSnapshot.location);
    setAppliedNotice(true);
    setTimeout(() => setAppliedNotice(false), 2200);
    if (onboardingMode) {
      setOnboardingMapMode(false);
      setActiveModule('dashboard');
    }
  }

  const aqiMeta = useMemo(
    () => getAqiMeta(selectedSnapshot?.airQuality.usAqi ?? null),
    [selectedSnapshot]
  );

  return (
    <div className={cn('space-y-3', onboardingMode && 'max-w-[1440px] mx-auto px-4 sm:px-6 py-4')}>
      {onboardingMode && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOnboardingMapMode(false)}>
              <ArrowLeft className="h-4 w-4" />
              Back to Onboarding
            </Button>
            <h1 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726]">
              Select Observation Point
            </h1>
          </div>
        </div>
      )}

      {geoError && (
        <div className="rounded-xl border border-[#F59E0B]/45 bg-[#FEF3C7] px-4 py-2 text-xs text-[#92400E] flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
          <span>{geoError}</span>
        </div>
      )}

      {/* Spatial Observatory Viewport */}
      <div
        role="region"
        aria-label="Interactive spatial air quality and weather map"
        className="relative rounded-2xl overflow-hidden border border-[#D3DCE8] bg-[#E2EAF3] shadow-[0_14px_36px_rgba(14,23,38,0.09)]"
      >
        {/* Full-Bleed Leaflet Canvas */}
        <div className="h-[520px] sm:h-[580px] lg:h-[calc(100vh-8.25rem)] min-h-[520px] w-full relative z-0">
          <MapContainer
            center={initialCenter}
            zoom={initialZoom}
            className="h-full w-full"
            scrollWheelZoom
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              className="aeris-archival-tiles"
            />
            <MapEventController
              flyTarget={flyTarget}
              onViewportChange={setViewport}
              onSelectCoords={handleMapClick}
            />

            {selectedCoords && (
              <Marker position={[selectedCoords.lat, selectedCoords.lon]} icon={SELECTED_MARKER_ICON}>
                <Popup>
                  <div className="text-xs text-slate-900 font-medium">
                    {selectedSnapshot?.location.name || 'Selected Point'}
                    <br />
                    {selectedCoords.lat.toFixed(4)}, {selectedCoords.lon.toFixed(4)}
                  </div>
                </Popup>
              </Marker>
            )}

            {userGeolocation && (
              <Marker
                position={[userGeolocation.latitude, userGeolocation.longitude]}
                icon={USER_MARKER_ICON}
              >
                <Popup>
                  <div className="text-xs text-slate-900 font-medium">Your Current Location</div>
                </Popup>
              </Marker>
            )}

            {activeLayer === 'air_quality' && fieldDataUrl && gridResponse && (
              <ImageOverlay url={fieldDataUrl} bounds={gridResponse.bounds} opacity={0.9} />
            )}

            {activeLayer === 'stations' &&
              clusteredStations.map((item, idx) =>
                item.type === 'single' ? (
                  <Marker
                    key={item.station.id}
                    position={[item.station.latitude, item.station.longitude]}
                    icon={createStationMarkerIcon(item.station)}
                    eventHandlers={{
                      click: () => void handleSelectStation(item.station),
                    }}
                  />
                ) : (
                  <Marker
                    key={`cluster-${idx}`}
                    position={[item.lat, item.lon]}
                    icon={createClusterIcon(item.stations.length)}
                    eventHandlers={{
                      click: () => {
                        setFlyTarget({
                          lat: item.lat,
                          lon: item.lon,
                          zoom: Math.min(14, (viewport?.zoom ?? initialZoom) + 2),
                          nonce: Date.now(),
                        });
                      },
                    }}
                  />
                )
              )}

            {gridResponse && (
              <WindStreamlineLayer
                points={gridResponse.points}
                bounds={gridResponse.bounds}
                active={activeLayer === 'wind' && !gridResponse.isFallback}
              />
            )}

            {activeLayer === 'precipitation' &&
              radarMeta?.available &&
              radarMeta.tileUrlTemplate &&
              !radarTileError && (
                <TileLayer
                  url={radarMeta.tileUrlTemplate}
                  maxNativeZoom={radarMeta.maxNativeZoom ?? 7}
                  maxZoom={18}
                  minZoom={1}
                  opacity={0.65}
                  zIndex={400}
                  attribution='&copy; <a href="https://www.rainviewer.com/">RainViewer</a>'
                  eventHandlers={{
                    tileerror: () => setRadarTileError(true),
                  }}
                />
              )}
          </MapContainer>
        </div>

        {/* Top-Left Floating Search & Coordinate Controls */}
        <div className="pointer-events-none absolute top-3 left-14 right-3 lg:right-[390px] z-[450] flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto relative w-full sm:w-80">
            <Surface
              variant="glass"
              className="p-1.5 flex items-center gap-1.5 bg-white border-[#D3DCE8] shadow-[0_10px_30px_rgba(14,23,38,0.1)]"
            >
              <form onSubmit={handleSearchSubmit} className="flex flex-1 items-center gap-1.5">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search city or region..."
                  aria-label="Search city on map"
                  className="h-8 py-1 text-xs border-transparent bg-transparent focus:ring-0"
                />
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  disabled={searching}
                  aria-label="Search map"
                >
                  {searching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                </Button>
              </form>
              <span className="h-4 w-px bg-[#D3DCE8]" />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleUseMyLocation()}
                disabled={geoLoading}
                title="Use current browser location"
                aria-label="Use my location"
              >
                {geoLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Compass className="h-3.5 w-3.5 text-[#0284C7]" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleRecenter}
                title="Recenter on selected point"
                aria-label="Recenter map"
              >
                <Crosshair className="h-3.5 w-3.5 text-[#059669]" />
              </Button>
            </Surface>

            {searchResults.length > 0 && (
              <div className="mt-1.5 rounded-2xl border border-[#D3DCE8] bg-white shadow-[0_14px_34px_rgba(14,23,38,0.12)] max-h-56 overflow-y-auto">
                {searchResults.map((loc, idx) => (
                  <button
                    key={`${loc.name}-${idx}`}
                    type="button"
                    onClick={() => handleSelectSearchResult(loc)}
                    className="w-full text-left px-3.5 py-2 text-xs hover:bg-[#F7FAFD] flex items-center justify-between border-b border-[#E2EAF3] last:border-b-0 cursor-pointer"
                  >
                    <span className="text-[#0E1726] font-medium truncate pr-2">
                      {loc.name}, {[loc.region, loc.country].filter(Boolean).join(', ')}
                    </span>
                    <span className="font-mono text-[#64748B] shrink-0 tabular-nums">
                      {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Toggle Inspector button on Desktop when closed */}
          {!inspectorOpen && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setInspectorOpen(true)}
              className="pointer-events-auto hidden lg:inline-flex bg-white border-[#D3DCE8] shadow-[0_10px_30px_rgba(14,23,38,0.1)]"
            >
              <PanelRightOpen className="h-3.5 w-3.5 text-[#0284C7]" />
              Telemetry
            </Button>
          )}
        </div>

        {/* Floating Layer Dock (Desktop Overlay, Mobile Below/Stacked cleanly) */}
        <div className="pointer-events-none hidden sm:flex absolute bottom-10 left-3 z-[450] max-w-[calc(100%-24px)]">
          <Surface
            variant="glass"
            className="pointer-events-auto p-1.5 flex flex-wrap items-center gap-1 bg-white border-[#D3DCE8] shadow-[0_10px_30px_rgba(14,23,38,0.1)]"
            role="group"
            aria-label="Map data layers"
          >
            {LAYER_OPTIONS.map((layer) => {
              const active = activeLayer === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    setActiveLayer(layer.id);
                    if (layer.id !== 'stations') setSelectedStation(null);
                  }}
                  className={cn(
                    'relative px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer',
                    active ? 'text-white' : 'text-[#334155] hover:text-[#0E1726]'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="aeris-map-layer-pill"
                      transition={AERIS_SNAPPY_SPRING}
                      className="absolute inset-0 rounded-xl bg-[#1D4ED8] shadow-[0_4px_12px_rgba(29,78,216,0.28)]"
                    />
                  )}
                  <span className="relative z-10">{layer.label}</span>
                </button>
              );
            })}
          </Surface>
        </div>

        {/* Right Floating Telemetry Drawer (Desktop) */}
        {inspectorOpen && (
          <div className="hidden lg:flex flex-col absolute top-3 right-3 bottom-7 w-[360px] z-[450]">
            <Surface
              variant="glass"
              className="h-full flex flex-col overflow-hidden bg-white border-[#D3DCE8] shadow-[0_10px_30px_rgba(14,23,38,0.1)]"
            >
              <div className="px-4 py-3 border-b border-[#E2EAF3] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0E1726]">
                  {selectedStation ? (
                    <>
                      <Radio className="h-4 w-4 text-[#059669]" />
                      <span className="font-[var(--font-display)] text-base">Ground Station</span>
                    </>
                  ) : (
                    <>
                      <MapPin className="h-4 w-4 text-[#1D4ED8]" />
                      <span className="font-[var(--font-display)] text-base">Location Telemetry</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {selectedStation && (
                    <Button variant="ghost" size="sm" onClick={() => setSelectedStation(null)}>
                      Point
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setInspectorOpen(false)}
                    className="p-1.5 rounded-xl text-[#64748B] hover:text-[#0E1726] hover:bg-[#E2EAF3] cursor-pointer"
                    aria-label="Collapse telemetry drawer"
                  >
                    <PanelRightClose className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 flex-1 overflow-y-auto space-y-4">
                <MapTelemetryContent
                  selectedCoords={selectedCoords}
                  selectedSnapshot={selectedSnapshot}
                  selectedStation={selectedStation}
                  loadingPoint={loadingPoint}
                  pointError={pointError}
                  loadingStationDetail={loadingStationDetail}
                  aqiMeta={aqiMeta}
                  appliedNotice={appliedNotice}
                  onRetryPoint={() =>
                    selectedCoords && void loadPointData(selectedCoords.lat, selectedCoords.lon)
                  }
                  onSetActive={handleSetAsActiveLocation}
                />
              </div>
            </Surface>
          </div>
        )}
      </div>

      {/* Mobile Layer Selector */}
      <div className="flex sm:hidden flex-wrap gap-1.5" role="group" aria-label="Mobile map layers">
        {LAYER_OPTIONS.map((layer) => (
          <button
            key={layer.id}
            type="button"
            onClick={() => {
              setActiveLayer(layer.id);
              if (layer.id !== 'stations') setSelectedStation(null);
            }}
            className={cn(
              'px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer',
              activeLayer === layer.id
                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                : 'bg-white text-[#334155] border-[#D3DCE8]'
            )}
          >
            {layer.short}
          </button>
        ))}
      </div>

      {/* Contextual Legend & Provenance Strip */}
      <Surface variant="solid" className="px-4 py-3 space-y-2 text-[11px] text-[#334155]">
        {activeLayer === 'air_quality' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[#0E1726] font-semibold">Modeled US AQI:</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[#334155]">0</span>
                <div
                  className="grid grid-cols-6 h-2.5 w-36 sm:w-48 rounded-full overflow-hidden border border-[#CBD5E1]"
                  aria-label="Discrete US AQI color scale from 0 Good to 300+ Hazardous"
                >
                  <span className="bg-[#10B981]" title="0–50 Good" />
                  <span className="bg-[#0EA5E9]" title="51–100 Moderate" />
                  <span className="bg-[#F59E0B]" title="101–150 Unhealthy for Sensitive Groups" />
                  <span className="bg-[#F97316]" title="151–200 Unhealthy" />
                  <span className="bg-[#F43F5E]" title="201–300 Very Unhealthy" />
                  <span className="bg-[#BE123C]" title="300+ Hazardous" />
                </div>
                <span className="font-mono text-[#334155]">300+</span>
              </div>
            </div>
            {gridResponse && !gridResponse.isFallback && (
              <span className="font-mono text-[#64748B] tabular-nums">
                Model time: {formatTimestamp(gridResponse.modelTime, selectedSnapshot?.location.timezone)}
              </span>
            )}
          </div>
        )}

        {activeLayer === 'wind' && gridResponse && !gridResponse.isFallback && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#0284C7] font-semibold">
              Animated 10m Wind Streamlines (Speed &amp; Direction)
            </span>
            <span className="font-mono text-[#64748B] tabular-nums">
              Model time: {formatTimestamp(gridResponse.modelTime, selectedSnapshot?.location.timezone)}
            </span>
          </div>
        )}

        {activeLayer === 'precipitation' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[#0284C7] font-semibold">Radar Reflectivity:</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[#334155]">Light</span>
                <div
                  className="grid grid-cols-4 h-2.5 w-32 rounded-full overflow-hidden border border-[#CBD5E1]"
                  aria-label="Precipitation radar intensity from light rain to heavy storm"
                >
                  <span className="bg-[#0EA5E9]" title="Light" />
                  <span className="bg-[#10B981]" title="Moderate" />
                  <span className="bg-[#F59E0B]" title="Heavy" />
                  <span className="bg-[#E11D48]" title="Storm" />
                </div>
                <span className="font-mono text-[#334155]">Heavy</span>
              </div>
            </div>
            {radarMeta?.radarTime && (
              <span className="font-mono text-[#64748B] tabular-nums">
                Radar obs: {formatTimestamp(radarMeta.radarTime, selectedSnapshot?.location.timezone)}
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-start gap-1.5">
            <Info className="h-3.5 w-3.5 text-[#0284C7] shrink-0 mt-0.5" />
            <span>
              {activeLayer === 'base' &&
                'OpenStreetMap base layer. Click anywhere to inspect modeled point telemetry.'}
              {activeLayer === 'air_quality' &&
                `Viewport-wide IDW (p=2) field from ${gridResponse?.points.length ?? 25} Open-Meteo CAMS atmospheric model points (${
                  gridResponse?.gridRows ?? 5
                }×${gridResponse?.gridCols ?? 5} adaptive grid). Modeled data—not ground monitoring stations or street-level precision.`}
              {activeLayer === 'stations' &&
                (stationsResponse &&
                !stationsResponse.providers.waqi.configured &&
                !stationsResponse.providers.openaq.configured
                  ? 'Ground station providers are not configured (WAQI_API_TOKEN / OPENAQ_API_KEY). CAMS modeled air quality remains available.'
                  : stationsResponse && stationsResponse.stations.length === 0
                  ? 'No ground monitoring stations returned within the current visible map viewport.'
                  : 'Physical ground monitoring stations across the visible viewport (WAQI / OpenAQ v3). Square badges show reported station AQI (or "—" if raw concentrations only); dashed borders indicate stale (>6h) readings.')}
              {activeLayer === 'wind' &&
                `Animated streamlines interpolated (IDW p=2) from ${gridResponse?.points.length ?? 25} Open-Meteo 10m modeled wind vectors across the visible viewport.`}
              {activeLayer === 'precipitation' &&
                (radarMeta?.available && !radarTileError
                  ? `Measured weather radar precipitation tiles from RainViewer Global Weather Radar (native zoom ≤ ${
                      radarMeta.maxNativeZoom ?? 7
                    }, scaled at higher map zoom).`
                  : 'RainViewer radar imagery is temporarily unavailable; point precipitation remains visible in the telemetry panel.')}
            </span>
          </span>

          <div className="flex items-center gap-2 shrink-0">
            {(loadingGrid || loadingRadar || loadingStations) && (
              <span className="font-mono text-[#0284C7] font-semibold">Updating layer...</span>
            )}
            {activeLayer === 'stations' &&
              stationsResponse &&
              stationsResponse.stations.length > 0 && (
                <Badge className={getProvenanceBadge('measured').className}>
                  {stationsResponse.stations.length} Measured Stations
                </Badge>
              )}
            {activeLayer === 'precipitation' && radarMeta?.available && !radarTileError && (
              <Badge className={getProvenanceBadge('measured').className}>Radar Measured</Badge>
            )}
            {activeLayer === 'precipitation' &&
              (!radarMeta?.available || radarTileError) &&
              !loadingRadar && <Badge variant="warning">Radar Unavailable</Badge>}
            {(activeLayer === 'air_quality' || activeLayer === 'wind') &&
              gridResponse &&
              !gridResponse.isFallback && (
                <Badge className={getProvenanceBadge('modeled').className}>Modeled</Badge>
              )}
            {gridResponse?.isFallback &&
              (activeLayer === 'air_quality' || activeLayer === 'wind') && (
                <Badge variant="warning">Model Grid Unavailable</Badge>
              )}
          </div>
        </div>
      </Surface>

      {/* Mobile Telemetry Card (shown below map on <lg screens) */}
      <Surface variant="solid" className="lg:hidden p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-[#E2EAF3] pb-2.5">
          <span className="text-sm font-semibold text-[#0E1726] flex items-center gap-2">
            {selectedStation ? (
              <>
                <Radio className="h-4 w-4 text-[#059669]" />
                <span className="font-[var(--font-display)] text-base">Ground Station Telemetry</span>
              </>
            ) : (
              <>
                <MapPin className="h-4 w-4 text-[#1D4ED8]" />
                <span className="font-[var(--font-display)] text-base">Selected Location Telemetry</span>
              </>
            )}
          </span>
          {selectedStation && (
            <Button variant="ghost" size="sm" onClick={() => setSelectedStation(null)}>
              Point View
            </Button>
          )}
        </div>
        <MapTelemetryContent
          selectedCoords={selectedCoords}
          selectedSnapshot={selectedSnapshot}
          selectedStation={selectedStation}
          loadingPoint={loadingPoint}
          pointError={pointError}
          loadingStationDetail={loadingStationDetail}
          aqiMeta={aqiMeta}
          appliedNotice={appliedNotice}
          onRetryPoint={() =>
            selectedCoords && void loadPointData(selectedCoords.lat, selectedCoords.lon)
          }
          onSetActive={handleSetAsActiveLocation}
        />
      </Surface>
    </div>
  );
}

function MapTelemetryContent({
  selectedCoords,
  selectedSnapshot,
  selectedStation,
  loadingPoint,
  pointError,
  loadingStationDetail,
  aqiMeta,
  appliedNotice,
  onRetryPoint,
  onSetActive,
}: {
  selectedCoords: { lat: number; lon: number } | null;
  selectedSnapshot: AirQualitySnapshot | null;
  selectedStation: GroundStation | null;
  loadingPoint: boolean;
  pointError: string | null;
  loadingStationDetail: boolean;
  aqiMeta: ReturnType<typeof getAqiMeta>;
  appliedNotice: boolean;
  onRetryPoint: () => void;
  onSetActive: () => void;
}) {
  if (selectedStation) {
    const stationMeta = getAqiMeta(selectedStation.aqi);
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-[var(--font-display)] text-lg font-bold text-[#0E1726] leading-tight">
                {selectedStation.name}
              </h3>
              <p className="text-xs text-[#334155] mt-0.5">
                {selectedStation.providerName} · ID{' '}
                <span className="font-mono">{selectedStation.providerId}</span>
              </p>
              <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                {selectedStation.latitude.toFixed(4)}, {selectedStation.longitude.toFixed(4)}
              </p>
            </div>
            <Badge className={getProvenanceBadge('measured').className}>Measured</Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <Badge
              variant={
                selectedStation.freshness === 'live'
                  ? 'mint'
                  : selectedStation.freshness === 'stale'
                  ? 'warning'
                  : 'outline'
              }
            >
              Freshness: {selectedStation.freshness}
            </Badge>
            <span className="font-mono text-[#334155] flex items-center gap-1 tabular-nums">
              <Clock className="h-3 w-3 text-[#0284C7]" />
              {selectedStation.timestamp
                ? formatTimestamp(selectedStation.timestamp, selectedSnapshot?.location.timezone)
                : 'Timestamp unavailable'}
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-3.5">
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">
            {selectedStation.aqiScale || 'Station Reported AQI'}
          </div>
          {selectedStation.aqi !== null ? (
            <div className="flex items-baseline gap-3 mt-1">
              <span
                className={cn(
                  'font-[var(--font-display)] text-4xl font-extrabold tabular-nums leading-none',
                  stationMeta.colorClass
                )}
              >
                {selectedStation.aqi}
              </span>
              <span className="text-xs font-semibold text-[#334155]">
                {stationMeta.category}
              </span>
            </div>
          ) : (
            <div className="text-xs text-[#334155] mt-1">
              Overall AQI not supplied by this provider (raw pollutant readings shown below).
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#0E1726] flex items-center justify-between">
            <span>Available Pollutant Readings</span>
            {loadingStationDetail && (
              <span className="font-mono text-[11px] text-[#0284C7]">Loading...</span>
            )}
          </div>
          {selectedStation.pollutants.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {selectedStation.pollutants.map((p) => (
                <div
                  key={p.parameter}
                  className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-2.5"
                >
                  <div className="text-[11px] text-[#334155]">{p.label}</div>
                  <div className="font-mono text-sm font-bold text-[#0E1726] mt-0.5 tabular-nums">
                    {p.value}
                  </div>
                  <div className="font-mono text-[10px] text-[#64748B]">{p.unit}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-3 text-xs text-[#334155]">
              {loadingStationDetail
                ? 'Fetching station pollutant breakdown...'
                : 'No individual pollutant breakdown reported for this station.'}
            </div>
          )}
        </div>

        {selectedStation.freshness === 'stale' && (
          <div className="rounded-xl border border-[#F59E0B]/45 bg-[#FEF3C7] px-3 py-2 text-[11px] text-[#92400E]">
            This station’s last measurement is over 6 hours old and may not reflect current conditions.
          </div>
        )}

        <div className="text-[11px] text-[#64748B] border-t border-[#E2EAF3] pt-2.5 space-y-1.5">
          <p>Physical monitoring station measurement; conditions at your exact street may differ.</p>
          {selectedStation.stationUrl && (
            <a
              href={selectedStation.stationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
            >
              View original station page
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    );
  }

  if (!selectedCoords) {
    return (
      <div className="py-12 text-center space-y-2 text-sm text-[#334155]">
        <MapPin className="h-8 w-8 text-[#64748B] mx-auto" />
        <p>Click anywhere on the map or search a city to inspect modeled air quality and weather.</p>
      </div>
    );
  }

  if (loadingPoint) {
    return (
      <div className="py-12 text-center space-y-3 text-sm text-[#334155]">
        <Loader2 className="h-7 w-7 text-[#0284C7] animate-spin mx-auto" />
        <p className="font-mono text-xs tabular-nums">
          Querying {selectedCoords.lat.toFixed(3)}, {selectedCoords.lon.toFixed(3)}...
        </p>
      </div>
    );
  }

  if (pointError) {
    return (
      <div className="rounded-xl border border-[#F43F5E]/45 bg-[#FFE4E6] p-4 text-xs text-[#9F1239] space-y-2">
        <div className="font-semibold flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4" />
          Failed to Load Coordinates
        </div>
        <p>{pointError}</p>
        <Button size="sm" variant="secondary" onClick={onRetryPoint}>
          Retry
        </Button>
      </div>
    );
  }

  if (!selectedSnapshot) return null;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-[var(--font-display)] text-xl font-bold text-[#0E1726] leading-tight">
              {selectedSnapshot.location.name}
            </h3>
            <p className="text-xs text-[#334155]">
              {[selectedSnapshot.location.region, selectedSnapshot.location.country]
                .filter(Boolean)
                .join(', ')}{' '}
              ·{' '}
              <span className="font-mono tabular-nums">
                {selectedSnapshot.location.latitude.toFixed(3)},{' '}
                {selectedSnapshot.location.longitude.toFixed(3)}
              </span>
            </p>
          </div>
          <Badge className={getProvenanceBadge(selectedSnapshot.primaryProvenance).className}>
            {getProvenanceBadge(selectedSnapshot.primaryProvenance).label}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64748B] pt-1">
          <span className="flex items-center gap-1 font-mono tabular-nums">
            <Clock className="h-3 w-3 text-[#0284C7]" />
            {formatTimestamp(selectedSnapshot.timestamp, selectedSnapshot.location.timezone)}
          </span>
          <span className="flex items-center gap-1">
            <Database className="h-3 w-3" />
            Open-Meteo
          </span>
        </div>
      </div>

      <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-3.5 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">
            <LivePulse color={aqiMeta.ringColor} />
            <span>US AQI (24h / NowCast)</span>
          </div>
          <div
            className={cn(
              'font-[var(--font-display)] text-4xl font-extrabold tabular-nums leading-none mt-1.5',
              aqiMeta.colorClass
            )}
          >
            <AnimatedNumber value={selectedSnapshot.airQuality.usAqi} decimals={0} />
          </div>
          <div className="text-xs font-semibold text-[#334155] mt-1">
            {selectedSnapshot.airQuality.category}
          </div>
        </div>
        <div className="text-right space-y-1 font-mono text-xs tabular-nums">
          {selectedSnapshot.airQuality.europeanAqi !== null && (
            <div className="text-[#64748B]">EU AQI: {selectedSnapshot.airQuality.europeanAqi}</div>
          )}
          <div className="text-[#0E1726] font-semibold">
            PM2.5:{' '}
            {selectedSnapshot.airQuality.pm25.value !== null
              ? `${selectedSnapshot.airQuality.pm25.value.toFixed(1)} µg/m³`
              : 'N/A'}
          </div>
          <div className="text-[#334155]">
            PM10:{' '}
            {selectedSnapshot.airQuality.pm10.value !== null
              ? `${selectedSnapshot.airQuality.pm10.value.toFixed(1)} µg/m³`
              : 'N/A'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 border border-[#D3DCE8] bg-[#F7FAFD] rounded-xl divide-x divide-[#D3DCE8] text-center">
        {[
          { label: 'NO₂', val: selectedSnapshot.airQuality.no2.value },
          { label: 'O₃', val: selectedSnapshot.airQuality.o3.value },
          { label: 'SO₂', val: selectedSnapshot.airQuality.so2.value },
          { label: 'CO', val: selectedSnapshot.airQuality.co.value },
        ].map((p) => (
          <div key={p.label} className="p-2">
            <div className="font-mono text-[10px] font-semibold text-[#64748B]">{p.label}</div>
            <div className="font-mono text-xs font-bold text-[#0E1726] mt-0.5 tabular-nums">
              {p.val !== null ? p.val.toFixed(0) : '—'}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl bg-[#F7FAFD] border border-[#D3DCE8] p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#0E1726]">Weather Conditions</span>
          <Badge className={getProvenanceBadge(selectedSnapshot.weather.provenance).className}>
            {getProvenanceBadge(selectedSnapshot.weather.provenance).label}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs text-[#334155] font-mono tabular-nums">
          <div className="flex items-center gap-1.5">
            <Thermometer className="h-3.5 w-3.5 text-[#F97316]" />
            <span>
              {selectedSnapshot.weather.temperatureC !== null
                ? `${selectedSnapshot.weather.temperatureC.toFixed(1)}°C`
                : 'N/A'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Droplets className="h-3.5 w-3.5 text-[#0284C7]" />
            <span>
              RH{' '}
              {selectedSnapshot.weather.humidityPct !== null
                ? `${Math.round(selectedSnapshot.weather.humidityPct)}%`
                : 'N/A'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Wind className="h-3.5 w-3.5 text-[#10B981]" />
            <span>
              {selectedSnapshot.weather.windSpeedKmh !== null
                ? `${selectedSnapshot.weather.windSpeedKmh.toFixed(1)} km/h`
                : 'N/A'}{' '}
              {selectedSnapshot.weather.windDirectionDeg !== null
                ? `(${selectedSnapshot.weather.windDirectionDeg}°)`
                : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <CloudRain className="h-3.5 w-3.5 text-[#0EA5E9]" />
            <span>
              {selectedSnapshot.weather.precipitationMm !== null
                ? `${selectedSnapshot.weather.precipitationMm.toFixed(1)} mm`
                : 'N/A'}
            </span>
          </div>
        </div>
      </div>

      <Button type="button" size="lg" onClick={onSetActive} className="w-full">
        {appliedNotice ? (
          <>
            <Check className="h-4 w-4" />
            Observatory Location Updated
          </>
        ) : (
          <>
            <MapPin className="h-4 w-4" />
            Set as Active Observatory Location
          </>
        )}
      </Button>
    </div>
  );
}
