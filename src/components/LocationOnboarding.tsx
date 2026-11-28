import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Compass,
  Globe2,
  Loader2,
  Lock,
  Map as MapIcon,
  MapPin,
  Search,
  Wind,
} from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import {
  PRESET_CITIES,
  requestBrowserLocation,
  searchCities,
} from '@/lib/locationService';
import type { LocationInfo } from '../../shared/types';
import { Badge, Button, Card, CardContent, Input } from '@/components/ui/primitives';

export function LocationOnboarding() {
  const { setLocation, setUserGeolocation, setOnboardingMapMode } = useAeris();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LocationInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Debounced city search
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      setHasSearched(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const data = await searchCities(trimmed);
        if (!cancelled) {
          setResults(data.results);
          setHasSearched(true);
        }
      } catch (err) {
        if (!cancelled) {
          setSearchError(
            err instanceof Error ? err.message : 'Unable to search cities right now.'
          );
          setResults([]);
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  async function handleManualSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const data = await searchCities(query);
      setResults(data.results);
      setHasSearched(true);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : 'Unable to search cities right now.'
      );
      setResults([]);
      setHasSearched(true);
    } finally {
      setSearching(false);
    }
  }

  async function handleUseCurrentLocation() {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const { location, coords } = await requestBrowserLocation();
      setUserGeolocation(coords);
      setLocation(location);
    } catch (err) {
      setGeoError(
        err instanceof Error
          ? err.message
          : 'Could not access your location. Please search for a city or use the map.'
      );
    } finally {
      setGeoLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-3xl space-y-6"
      >
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-3 px-4 py-2 rounded-2xl border border-teal-500/25 bg-teal-500/10">
            <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 flex items-center justify-center">
              <Wind className="h-4 w-4 text-slate-950" />
            </div>
            <span className="font-[var(--font-display)] font-bold tracking-tight text-lg text-slate-50">
              AERIS
            </span>
            <Badge variant="mint">Urban Air Intelligence</Badge>
          </div>

          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Select Your Monitoring Location
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-xl mx-auto leading-relaxed">
            AERIS needs a city or coordinates to load local air quality, weather dispersion, and
            context-aware family guidance. We never assume a default city or request your location
            automatically.
          </p>
        </div>

        {/* Main Onboarding Card */}
        <Card className="border-slate-800/90">
          <CardContent className="pt-6 space-y-6">
            {/* Primary Actions: Browser Geolocation & Interactive Map */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Button
                type="button"
                size="lg"
                onClick={() => void handleUseCurrentLocation()}
                disabled={geoLoading}
                className="w-full justify-center"
              >
                {geoLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Compass className="h-4 w-4" />
                )}
                {geoLoading ? 'Detecting Location...' : 'Use My Current Location'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => setOnboardingMapMode(true)}
                className="w-full justify-center"
              >
                <MapIcon className="h-4 w-4 text-teal-400" />
                Choose Location on Map
              </Button>
            </div>

            <div className="flex items-start gap-2 text-xs text-slate-400 bg-slate-900/60 border border-slate-800/80 rounded-xl px-3.5 py-2.5">
              <Lock className="h-3.5 w-3.5 text-teal-400 shrink-0 mt-0.5" />
              <span>
                Browser location permission is completely optional and only requested when you click
                <strong className="text-slate-200"> Use My Current Location</strong>. Your selected
                city is saved locally in your browser.
              </span>
            </div>

            {geoError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-200"
              >
                <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                <span>{geoError}</span>
              </div>
            )}

            {/* City Search */}
            <div className="space-y-3">
              <label
                htmlFor="onboarding-city-search"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-400"
              >
                Search Any City Worldwide
              </label>
              <form onSubmit={handleManualSearchSubmit} className="flex gap-2">
                <Input
                  id="onboarding-city-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Type a city name (e.g., Delhi, Tokyo, Paris, Chicago)..."
                />
                <Button type="submit" variant="secondary" disabled={searching || !query.trim()}>
                  {searching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Search</span>
                </Button>
              </form>

              {searchError && (
                <div className="text-xs text-rose-300 flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {searchError}
                </div>
              )}

              {hasSearched && !searching && results.length === 0 && !searchError && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-xs text-slate-400">
                  No matching cities found for &ldquo;{query}&rdquo;. Try another spelling or pick
                  coordinates directly on the map.
                </div>
              )}

              {results.length > 0 && (
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {results.map((loc, idx) => (
                    <button
                      key={`${loc.name}-${loc.latitude}-${idx}`}
                      type="button"
                      onClick={() => setLocation(loc)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-800/80 bg-slate-900/70 hover:border-teal-500/45 hover:bg-slate-800/75 flex items-center justify-between transition cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <MapPin className="h-4 w-4 text-teal-400 shrink-0" />
                        <div>
                          <div className="text-sm font-medium text-slate-100">{loc.name}</div>
                          <div className="text-xs text-slate-400">
                            {[loc.region, loc.country].filter(Boolean).join(', ')}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Suggested / Preset Cities */}
            <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Globe2 className="h-3.5 w-3.5 text-teal-400" />
                  Suggested Example Cities
                </span>
                <span className="text-[11px] text-slate-400">Optional quick-select</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESET_CITIES.map((city) => (
                  <button
                    key={city.name}
                    type="button"
                    onClick={() => setLocation(city)}
                    className="px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900/70 hover:border-teal-500/40 hover:text-teal-200 text-xs text-slate-300 transition cursor-pointer"
                  >
                    {city.name}, {city.country}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
