import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Compass,
  Globe2,
  Loader2,
  Lock,
  LogIn,
  Map as MapIcon,
  MapPin,
  Search,
  UserPlus,
  Wind,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAeris } from '@/context/AerisContext';
import {
  PRESET_CITIES,
  requestBrowserLocation,
  searchCities,
} from '@/lib/locationService';
import type { LocationInfo } from '../../shared/types';
import { AtmosphericCanvas } from './AtmosphericCanvas';
import { ThemeToggle } from './ThemeToggle';
import { AERIS_SPRING, LivePulse } from './ui/motion';
import { Badge, Button, Input, Surface } from '@/components/ui/primitives';

export function LocationOnboarding() {
  const { user } = useAuth();
  const { setLocation, setUserGeolocation, setOnboardingMapMode, navigate } = useAeris();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LocationInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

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
    <div className="relative min-h-screen flex items-center justify-center px-4 py-12">
      <AtmosphericCanvas activeModule="dashboard" usAqi={null} />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={AERIS_SPRING}
        className="relative z-10 w-full max-w-2xl space-y-7"
      >
        {/* Kinetic Sky Masthead & Graphic Emblem */}
        <div className="text-center space-y-4">
          <div className="flex flex-col items-center gap-3">
            {/* Pure SVG Kinetic Wind & Sky Instrument Emblem (solid vector strokes) */}
            <svg
              viewBox="0 0 96 64"
              className="h-14 w-22"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="48" cy="32" r="24" fill="#E0F2FE" stroke="#0EA5E9" strokeWidth="1.5" />
              <circle
                cx="48"
                cy="32"
                r="16"
                fill="#FFFFFF"
                stroke="#10B981"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <path
                d="M14 28 C 28 20, 42 36, 62 24 C 70 19, 78 22, 84 26"
                stroke="#1D4ED8"
                strokeWidth="2.5"
                strokeLinecap="round"
                className="aeris-breeze-flow"
                strokeDasharray="24 8"
              />
              <path
                d="M18 38 C 32 32, 46 44, 66 34 C 74 30, 80 34, 86 38"
                stroke="#F97316"
                strokeWidth="2"
                strokeLinecap="round"
                className="aeris-breeze-flow-slow"
                strokeDasharray="16 10"
              />
              <circle cx="72" cy="18" r="4" fill="#10B981" />
            </svg>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border border-[#D3DCE8] bg-white shadow-[0_4px_14px_rgba(14,23,38,0.06)]">
                <div className="relative h-6 w-6 rounded-lg bg-[#1D4ED8] flex items-center justify-center">
                  <Wind className="h-3.5 w-3.5 text-white" />
                </div>
                <span className="font-[var(--font-display)] font-extrabold tracking-tight text-sm text-[#0E1726]">
                  AERIS
                </span>
                <span className="h-3.5 w-px bg-[#D3DCE8]" />
                <span className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#0284C7]">
                  <LivePulse color="#10B981" />
                  Kinetic Air Observatory
                </span>
              </div>

              {!user && (
                <div className="inline-flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate('signin')}
                  >
                    <LogIn className="h-3.5 w-3.5 text-[#0284C7]" />
                    Sign In
                  </Button>
                  <Button type="button" size="sm" onClick={() => navigate('signup')}>
                    <UserPlus className="h-3.5 w-3.5" />
                    Create Account
                  </Button>
                </div>
              )}

              <ThemeToggle />
            </div>
          </div>

          <h1 className="font-[var(--font-display)] text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.06] text-[#0E1726]">
            Breathe with live{' '}
            <span className="text-[#0284C7]">atmospheric clarity</span>
          </h1>
          <p className="text-sm sm:text-base text-[#334155] max-w-lg mx-auto leading-relaxed">
            Pin a city or coordinates to launch live particulate tracking, wind dispersion,
            and personalized household air guidance.
          </p>
        </div>

        <Surface variant="elevated" className="p-6 sm:p-7 space-y-6">
          {/* Primary Action Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              type="button"
              size="lg"
              onClick={() => void handleUseCurrentLocation()}
              disabled={geoLoading}
              className="w-full"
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
              className="w-full"
            >
              <MapIcon className="h-4 w-4 text-[#0284C7]" />
              Choose Location on Map
            </Button>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-[#334155] bg-[#E0F2FE] border border-[#0EA5E9]/30 rounded-xl px-3.5 py-2.5">
            <Lock className="h-3.5 w-3.5 text-[#059669] shrink-0 mt-0.5" />
            <span>
              Browser location permission is optional and never requested automatically. Your chosen
              location is stored locally in your browser.
            </span>
          </div>

          {geoError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/45 bg-[#FEF3C7] px-4 py-3 text-xs sm:text-sm text-[#92400E]"
            >
              <AlertCircle className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>{geoError}</span>
            </div>
          )}

          {/* City Search */}
          <div className="space-y-3 pt-2 border-t border-[#E2EAF3]">
            <label
              htmlFor="onboarding-city-search"
              className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B]"
            >
              Search any city worldwide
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
              <div className="text-xs text-[#E11D48] flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" />
                {searchError}
              </div>
            )}

            {hasSearched && !searching && results.length === 0 && !searchError && (
              <div className="rounded-xl border border-[#D3DCE8] bg-[#F7FAFD] px-4 py-3 text-xs text-[#334155]">
                No matching cities found for &ldquo;{query}&rdquo;. Try another spelling or pick
                coordinates on the map.
              </div>
            )}

            {results.length > 0 && (
              <div className="divide-y divide-[#E2EAF3] border border-[#D3DCE8] rounded-xl bg-[#F7FAFD] max-h-52 overflow-y-auto">
                {results.map((loc, idx) => (
                  <button
                    key={`${loc.name}-${loc.latitude}-${idx}`}
                    type="button"
                    onClick={() => setLocation(loc)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#E2EAF3] flex items-center justify-between transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <MapPin className="h-4 w-4 text-[#0284C7] shrink-0" />
                      <div>
                        <div className="text-sm font-semibold text-[#0E1726]">{loc.name}</div>
                        <div className="text-xs text-[#64748B]">
                          {[loc.region, loc.country].filter(Boolean).join(', ')}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                      {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Preset Cities */}
          <div className="pt-4 border-t border-[#E2EAF3] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B] flex items-center gap-1.5">
                <Globe2 className="h-3.5 w-3.5 text-[#0284C7]" />
                Reference Stations
              </span>
              <Badge variant="cyan">Quick select</Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              {PRESET_CITIES.map((city) => (
                <button
                  key={city.name}
                  type="button"
                  onClick={() => setLocation(city)}
                  className="px-3 py-1.5 rounded-full border border-[#D3DCE8] bg-[#F7FAFD] hover:border-[#0284C7] hover:bg-[#E0F2FE] text-xs font-semibold text-[#334155] hover:text-[#075985] transition cursor-pointer"
                >
                  {city.name}, {city.country}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2EAF3] flex items-center justify-between text-xs text-[#64748B]">
            <span>Need help or want to report a data discrepancy?</span>
            <button
              type="button"
              onClick={() => navigate('contact')}
              className="font-semibold text-[#0284C7] hover:text-[#1D4ED8] cursor-pointer"
            >
              Contact AERIS →
            </button>
          </div>
        </Surface>
      </motion.div>
    </div>
  );
}
