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
  Layers,
  Loader2,
  MapPin,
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
import type {
  AirQualitySnapshot,
  GroundStation,
  GroundStationsResponse,
  LocationInfo,
  MapGridResponse,
  RadarMetadata,
  ViewportBounds,
} from '../../../shared/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/components/ui/primitives';

type MapLayerType = 'base' | 'air_quality' | 'stations' | 'wind' | 'precipitation';

function createStationMarkerIcon(station: GroundStation) {
  const hasAqi = station.aqi !== null;
  const color = hasAqi ? getAqiMeta(station.aqi).ringColor : '#94a3b8';
  const label = hasAqi ? String(Math.round(station.aqi!)) : '—';
  const isStale = station.freshness === 'stale';
  const borderStyle = isStale ? '2px dashed #e2e8f0' : '2px solid #f8fafc';
  const opacity = isStale ? '0.68' : '1';

  return L.divIcon({
    className: 'aeris-station-pin',
    html: `<div style="min-width:28px;height:24px;padding:0 5px;border-radius:6px;background:${color};color:#070b12;font-family:monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:${borderStyle};opacity:${opacity};box-shadow:0 2px 10px rgba(0,0,0,0.55);">${label}</div>`,
    iconSize: [30, 24],
    iconAnchor: [15, 12],
  });
}

function createClusterIcon(count: number) {
  return L.divIcon({
    className: 'aeris-station-cluster',
    html: `<div style="min-width:34px;height:28px;padding:0 7px;border-radius:8px;background:#0f172a;color:#2dd4bf;font-family:monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #2dd4bf;box-shadow:0 2px 12px rgba(0,0,0,0.65);">${count} stn</div>`,
    iconSize: [40, 28],
    iconAnchor: [20, 14],
  });
}

function clusterStations(
  stations: GroundStation[],
  zoom: number
): Array<{ type: 'single'; station: GroundStation } | { type: 'cluster'; lat: number; lon: number; stations: GroundStation[] }> {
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
  html: `<div style="width:18px;height:18px;border-radius:9999px;background:#14b8a6;border:3px solid #ecfeff;box-shadow:0 0 14px rgba(20,184,166,0.85);"></div>`,
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const USER_MARKER_ICON = L.divIcon({
  className: 'aeris-user-pin',
  html: `<div style="width:14px;height:14px;border-radius:9999px;background:#38bdf8;border:2.5px solid #082f49;box-shadow:0 0 12px rgba(56,189,248,0.85);"></div>`,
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

export function EnvironmentalMapModule({ onboardingMode = false }: { onboardingMode?: boolean }) {
  const {
    location: activeLocation,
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

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LocationInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState(false);

  // Client-side caches, abort controllers, and request IDs to prevent stale responses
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
      const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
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
    []
  );

  const loadGridForViewport = useCallback(async (vp: ViewportBounds, force = false) => {
    if (!force && !hasViewportMateriallyChanged(lastGridVpRef.current, vp) && gridCacheRef.current.has(vp.key)) {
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
    setLoadingStationDetail(true);
    try {
      const res = await fetch(
        `/api/ground-stations/detail?provider=${encodeURIComponent(station.provider)}&id=${encodeURIComponent(
          station.providerId
        )}`
      );
      if (res.ok) {
        const detailed = (await res.json()) as GroundStation;
        setSelectedStation(detailed);
      }
    } catch {
      // Keep summary station data if detail fetch fails
    } finally {
      setLoadingStationDetail(false);
    }
  }, []);

  const clusteredStations = useMemo(
    () => clusterStations(stationsResponse?.stations ?? [], viewport?.zoom ?? initialZoom),
    [stationsResponse, viewport?.zoom, initialZoom]
  );

  // Load initial active location point telemetry on mount if present
  useEffect(() => {
    if (activeLocation) {
      void loadPointData(activeLocation.latitude, activeLocation.longitude, activeLocation);
    }
  }, [activeLocation, loadPointData]);

  // Debounced viewport-driven layer fetching on pan/zoom or layer switch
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

  // Cleanup any pending abort controllers on unmount
  useEffect(() => {
    return () => {
      gridAbortRef.current?.abort();
      stationsAbortRef.current?.abort();
    };
  }, []);

  // Debounced search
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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={cn('space-y-5', onboardingMode && 'max-w-7xl mx-auto px-4 sm:px-6 py-6')}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {onboardingMode && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setOnboardingMapMode(false)}
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
            )}
            <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-slate-50">
              Environmental Intelligence Map
            </h1>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            Click anywhere on the map or search a city to inspect modeled air quality and weather conditions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleUseMyLocation()}
            disabled={geoLoading}
          >
            {geoLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Compass className="h-3.5 w-3.5 text-sky-400" />
            )}
            Use My Location
          </Button>
          <Button variant="secondary" size="sm" onClick={handleRecenter}>
            <Crosshair className="h-3.5 w-3.5 text-teal-400" />
            Recenter
          </Button>
        </div>
      </div>

      {geoError && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{geoError}</span>
        </div>
      )}

      {/* Search & Layer Controls Bar */}
      <Card>
        <CardContent className="pt-4 pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search city on map..."
                aria-label="Search city on map"
              />
              <Button type="submit" variant="secondary" size="md" disabled={searching}>
                {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </form>
            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 z-[1000] rounded-xl border border-slate-700 bg-[#0D1420] shadow-2xl max-h-56 overflow-y-auto">
                {searchResults.map((loc, idx) => (
                  <button
                    key={`${loc.name}-${idx}`}
                    type="button"
                    onClick={() => handleSelectSearchResult(loc)}
                    className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-800/80 flex items-center justify-between border-b border-slate-800/60 last:border-b-0 cursor-pointer"
                  >
                    <span className="text-slate-100 font-medium">
                      {loc.name}, {[loc.region, loc.country].filter(Boolean).join(', ')}
                    </span>
                    <span className="font-mono text-slate-400">
                      {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Map data layers">
            <span className="text-xs text-slate-400 flex items-center gap-1 mr-1">
              <Layers className="h-3.5 w-3.5 text-teal-400" />
              Layer:
            </span>
            {(
              [
                { id: 'air_quality', label: 'Modeled Air Quality' },
                { id: 'stations', label: 'Ground Stations (Measured)' },
                { id: 'wind', label: 'Wind Streamlines (Modeled)' },
                { id: 'precipitation', label: 'Precipitation Radar' },
                { id: 'base', label: 'Base Map' },
              ] as Array<{ id: MapLayerType; label: string }>
            ).map((layer) => (
              <button
                key={layer.id}
                type="button"
                onClick={() => {
                  setActiveLayer(layer.id);
                  if (layer.id !== 'stations') {
                    setSelectedStation(null);
                  }
                }}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer',
                  activeLayer === layer.id
                    ? 'bg-teal-500/15 text-teal-300 border-teal-500/40'
                    : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                )}
              >
                {layer.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Main Split: Interactive Map + Selected Location Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Map Canvas */}
        <Card className="lg:col-span-7 xl:col-span-8 overflow-hidden relative">
          <div className="h-[420px] sm:h-[520px] w-full relative z-0">
            <MapContainer
              center={initialCenter}
              zoom={initialZoom}
              className="h-full w-full"
              scrollWheelZoom
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                className="aeris-dark-tiles"
              />
              <MapEventController
                flyTarget={flyTarget}
                onViewportChange={setViewport}
                onSelectCoords={handleMapClick}
              />

              {/* Selected Coordinates Marker */}
              {selectedCoords && (
                <Marker
                  position={[selectedCoords.lat, selectedCoords.lon]}
                  icon={SELECTED_MARKER_ICON}
                >
                  <Popup>
                    <div className="text-xs text-slate-900 font-medium">
                      {selectedSnapshot?.location.name || 'Selected Point'}
                      <br />
                      {selectedCoords.lat.toFixed(4)}, {selectedCoords.lon.toFixed(4)}
                    </div>
                  </Popup>
                </Marker>
              )}

              {/* User Geolocation Marker (when explicitly granted) */}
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

              {/* Continuous IDW Atmospheric Model Field Overlay (25 Open-Meteo CAMS samples) */}
              {activeLayer === 'air_quality' && fieldDataUrl && gridResponse && (
                <ImageOverlay
                  url={fieldDataUrl}
                  bounds={gridResponse.bounds}
                  opacity={0.92}
                />
              )}

              {/* Ground Monitoring Stations Layer (Measured WAQI / OpenAQ v3) */}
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

              {/* Animated Wind Streamline Canvas Overlay (Open-Meteo 10m modeled wind field) */}
              {gridResponse && (
                <WindStreamlineLayer
                  points={gridResponse.points}
                  bounds={gridResponse.bounds}
                  active={activeLayer === 'wind' && !gridResponse.isFallback}
                />
              )}

              {/* Live RainViewer Weather Radar Tile Overlay (capped at RainViewer maxNativeZoom=7) */}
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

          {/* Truthful Layer Attribution & Legend Footer */}
          <div className="px-4 py-3 border-t border-slate-800/80 bg-[#090F1A] space-y-2 text-[11px] text-slate-400">
            {activeLayer === 'air_quality' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-slate-300 font-medium">Modeled US AQI:</span>
                  <div className="flex items-center gap-1.5">
                    <span>0</span>
                    <div
                      className="h-2.5 w-36 sm:w-48 rounded-full border border-slate-700"
                      style={{
                        background:
                          'linear-gradient(90deg, #34d399 0%, #2dd4bf 20%, #fbbf24 40%, #fb923c 60%, #fb7185 80%, #ef4444 100%)',
                      }}
                      aria-label="Continuous US AQI color scale from 0 Good to 300+ Hazardous"
                    />
                    <span>300+</span>
                  </div>
                </div>
                {gridResponse && !gridResponse.isFallback && (
                  <span className="font-mono text-slate-400">
                    Model time: {formatTimestamp(gridResponse.modelTime, selectedSnapshot?.location.timezone)}
                  </span>
                )}
              </div>
            )}

            {activeLayer === 'wind' && gridResponse && !gridResponse.isFallback && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-teal-300 font-medium">
                  Animated 10m Wind Streamlines (Speed &amp; Direction)
                </span>
                <span className="font-mono text-slate-400">
                  Model time: {formatTimestamp(gridResponse.modelTime, selectedSnapshot?.location.timezone)}
                </span>
              </div>
            )}

            {activeLayer === 'precipitation' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sky-300 font-medium">Radar Reflectivity:</span>
                  <div className="flex items-center gap-1.5">
                    <span>Light</span>
                    <div
                      className="h-2.5 w-32 rounded-full border border-slate-700"
                      style={{
                        background:
                          'linear-gradient(90deg, #38bdf8 0%, #22c55e 40%, #eab308 70%, #ef4444 100%)',
                      }}
                      aria-label="Precipitation radar intensity from light rain to heavy storm"
                    />
                    <span>Heavy</span>
                  </div>
                </div>
                {radarMeta?.radarTime && (
                  <span className="font-mono text-slate-400">
                    Radar obs: {formatTimestamp(radarMeta.radarTime, selectedSnapshot?.location.timezone)}
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-start gap-1.5">
                <Info className="h-3.5 w-3.5 text-teal-400 shrink-0 mt-0.5" />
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
                  <span className="text-teal-300">Updating layer...</span>
                )}
                {activeLayer === 'stations' && stationsResponse && stationsResponse.stations.length > 0 && (
                  <Badge className={getProvenanceBadge('measured').className}>
                    {stationsResponse.stations.length} Measured Stations
                  </Badge>
                )}
                {activeLayer === 'precipitation' && radarMeta?.available && !radarTileError && (
                  <Badge className={getProvenanceBadge('measured').className}>Radar Measured</Badge>
                )}
                {activeLayer === 'precipitation' && (!radarMeta?.available || radarTileError) && !loadingRadar && (
                  <Badge variant="warning">Radar Unavailable</Badge>
                )}
                {(activeLayer === 'air_quality' || activeLayer === 'wind') &&
                  gridResponse &&
                  !gridResponse.isFallback && (
                    <Badge className={getProvenanceBadge('modeled').className}>Modeled</Badge>
                  )}
                {gridResponse?.isFallback && activeLayer !== 'precipitation' && (
                  <Badge variant="warning">Model Grid Unavailable</Badge>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Selected Location Details Panel */}
        <Card className="lg:col-span-5 xl:col-span-4 flex flex-col">
          <CardHeader className="border-b border-slate-800/70 pb-3 flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              {selectedStation ? (
                <>
                  <Radio className="h-4 w-4 text-emerald-400" />
                  Ground Station Telemetry
                </>
              ) : (
                <>
                  <MapPin className="h-4 w-4 text-teal-400" />
                  Selected Location Telemetry
                </>
              )}
            </CardTitle>
            {selectedStation && (
              <Button variant="ghost" size="sm" onClick={() => setSelectedStation(null)}>
                Point View
              </Button>
            )}
          </CardHeader>

          <CardContent className="pt-4 flex-1 flex flex-col justify-between space-y-4">
            {selectedStation ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-[var(--font-display)] text-base font-bold text-slate-50 leading-tight">
                        {selectedStation.name}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {selectedStation.providerName} • ID:{' '}
                        <span className="font-mono">{selectedStation.providerId}</span>
                      </p>
                      <p className="text-[11px] font-mono text-slate-400">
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
                    <span className="font-mono text-slate-400 flex items-center gap-1">
                      <Clock className="h-3 w-3 text-teal-400" />
                      {selectedStation.timestamp
                        ? formatTimestamp(selectedStation.timestamp, selectedSnapshot?.location.timezone)
                        : 'Timestamp unavailable'}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    {selectedStation.aqiScale || 'Station Reported AQI'}
                  </div>
                  {selectedStation.aqi !== null ? (
                    <div className="flex items-baseline gap-3 mt-1">
                      <span
                        className={cn(
                          'font-[var(--font-display)] text-3xl font-bold',
                          getAqiMeta(selectedStation.aqi).colorClass
                        )}
                      >
                        {selectedStation.aqi}
                      </span>
                      <span className="text-xs text-slate-300">
                        {getAqiMeta(selectedStation.aqi).category}
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 mt-1">
                      Overall AQI not supplied by this provider (raw pollutant readings shown below).
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-200 flex items-center justify-between">
                    <span>Available Pollutant Readings</span>
                    {loadingStationDetail && (
                      <span className="text-[11px] text-teal-300">Loading details...</span>
                    )}
                  </div>
                  {selectedStation.pollutants.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2">
                      {selectedStation.pollutants.map((p) => (
                        <div
                          key={p.parameter}
                          className="rounded-lg bg-slate-900/65 border border-slate-800 p-2.5"
                        >
                          <div className="text-[11px] text-slate-400">{p.label}</div>
                          <div className="font-mono text-sm font-semibold text-slate-100 mt-0.5">
                            {p.value}
                          </div>
                          <div className="text-[10px] text-slate-400">{p.unit}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-slate-900/50 border border-slate-800/80 p-3 text-xs text-slate-400">
                      {loadingStationDetail
                        ? 'Fetching station pollutant breakdown...'
                        : 'No individual pollutant breakdown reported for this station.'}
                    </div>
                  )}
                </div>

                {selectedStation.freshness === 'stale' && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    This station’s last measurement is more than 6 hours old and may not reflect current conditions.
                  </div>
                )}

                <div className="text-[11px] text-slate-400 border-t border-slate-800/70 pt-2.5 space-y-1.5">
                  <p>
                    Physical monitoring station measurement; conditions at your exact street may differ.
                  </p>
                  {selectedStation.stationUrl && (
                    <a
                      href={selectedStation.stationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-teal-300 hover:underline"
                    >
                      View original station page
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ) : !selectedCoords ? (
              <div className="py-12 text-center space-y-2 text-sm text-slate-400">
                <MapPin className="h-8 w-8 text-slate-600 mx-auto" />
                <p>Click anywhere on the map or search a city to inspect live modeled air quality and weather.</p>
              </div>
            ) : loadingPoint ? (
              <div className="py-12 text-center space-y-3 text-sm text-slate-400">
                <Loader2 className="h-7 w-7 text-teal-400 animate-spin mx-auto" />
                <p>
                  Loading environmental telemetry for {selectedCoords.lat.toFixed(3)},{' '}
                  {selectedCoords.lon.toFixed(3)}...
                </p>
              </div>
            ) : pointError ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200 space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" />
                  Failed to Load Coordinates
                </div>
                <p>{pointError}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void loadPointData(selectedCoords.lat, selectedCoords.lon)}
                >
                  Retry
                </Button>
              </div>
            ) : selectedSnapshot ? (
              <>
                <div className="space-y-4">
                  {/* Location & Provenance */}
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-[var(--font-display)] text-lg font-bold text-slate-50 leading-tight">
                          {selectedSnapshot.location.name}
                        </h3>
                        <p className="text-xs text-slate-400">
                          {[selectedSnapshot.location.region, selectedSnapshot.location.country]
                            .filter(Boolean)
                            .join(', ')}{' '}
                          •{' '}
                          <span className="font-mono">
                            {selectedSnapshot.location.latitude.toFixed(3)},{' '}
                            {selectedSnapshot.location.longitude.toFixed(3)}
                          </span>
                        </p>
                      </div>
                      <Badge className={getProvenanceBadge(selectedSnapshot.primaryProvenance).className}>
                        {getProvenanceBadge(selectedSnapshot.primaryProvenance).label}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-1">
                      <span className="flex items-center gap-1 font-mono">
                        <Clock className="h-3 w-3 text-teal-400" />
                        {formatTimestamp(selectedSnapshot.timestamp, selectedSnapshot.location.timezone)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Database className="h-3 w-3 text-slate-400" />
                        Open-Meteo
                      </span>
                    </div>
                  </div>

                  {/* AQI Hero Box */}
                  <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-slate-400">
                        US AQI (24h / NowCast)
                      </div>
                      <div className={cn('font-[var(--font-display)] text-3xl font-bold', aqiMeta.colorClass)}>
                        {selectedSnapshot.airQuality.usAqi ?? '—'}
                      </div>
                      <div className="text-xs text-slate-300 mt-0.5">{selectedSnapshot.airQuality.category}</div>
                    </div>
                    <div className="text-right space-y-1">
                      {selectedSnapshot.airQuality.europeanAqi !== null && (
                        <div className="text-xs font-mono text-slate-300">
                          EU AQI: {selectedSnapshot.airQuality.europeanAqi}
                        </div>
                      )}
                      <div className="text-xs font-mono text-slate-300">
                        PM2.5:{' '}
                        {selectedSnapshot.airQuality.pm25.value !== null
                          ? `${selectedSnapshot.airQuality.pm25.value.toFixed(1)} µg/m³`
                          : 'N/A'}
                      </div>
                      <div className="text-xs font-mono text-slate-400">
                        PM10:{' '}
                        {selectedSnapshot.airQuality.pm10.value !== null
                          ? `${selectedSnapshot.airQuality.pm10.value.toFixed(1)} µg/m³`
                          : 'N/A'}
                      </div>
                    </div>
                  </div>

                  {/* Secondary Pollutants */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { label: 'NO₂', val: selectedSnapshot.airQuality.no2.value },
                      { label: 'O₃', val: selectedSnapshot.airQuality.o3.value },
                      { label: 'SO₂', val: selectedSnapshot.airQuality.so2.value },
                      { label: 'CO', val: selectedSnapshot.airQuality.co.value },
                    ].map((p) => (
                      <div
                        key={p.label}
                        className="rounded-lg bg-slate-900/60 border border-slate-800/80 p-2"
                      >
                        <div className="text-[10px] text-slate-400">{p.label}</div>
                        <div className="font-mono text-xs font-semibold text-slate-200 mt-0.5">
                          {p.val !== null ? p.val.toFixed(0) : '—'}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Weather Metrics */}
                  <div className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">Weather Conditions</span>
                      <Badge className={getProvenanceBadge(selectedSnapshot.weather.provenance).className}>
                        {getProvenanceBadge(selectedSnapshot.weather.provenance).label}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
                      <div className="flex items-center gap-1.5">
                        <Thermometer className="h-3.5 w-3.5 text-teal-400" />
                        <span>
                          {selectedSnapshot.weather.temperatureC !== null
                            ? `${selectedSnapshot.weather.temperatureC.toFixed(1)}°C`
                            : 'N/A'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Droplets className="h-3.5 w-3.5 text-sky-400" />
                        <span>
                          RH{' '}
                          {selectedSnapshot.weather.humidityPct !== null
                            ? `${Math.round(selectedSnapshot.weather.humidityPct)}%`
                            : 'N/A'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Wind className="h-3.5 w-3.5 text-emerald-400" />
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
                        <CloudRain className="h-3.5 w-3.5 text-sky-300" />
                        <span>
                          Precip:{' '}
                          {selectedSnapshot.weather.precipitationMm !== null
                            ? `${selectedSnapshot.weather.precipitationMm.toFixed(1)} mm`
                            : 'N/A'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action Button */}
                <Button
                  type="button"
                  size="lg"
                  onClick={handleSetAsActiveLocation}
                  className="w-full"
                >
                  {appliedNotice ? (
                    <>
                      <Check className="h-4 w-4" />
                      Active Dashboard Location Updated
                    </>
                  ) : (
                    <>
                      <MapPin className="h-4 w-4" />
                      Set as Active Dashboard Location
                    </>
                  )}
                </Button>
              </>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </motion.div>
  );
}
