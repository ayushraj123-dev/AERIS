import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CalendarClock,
  CheckSquare,
  Compass,
  GitCompareArrows,
  Home,
  LayoutDashboard,
  Loader2,
  Map as MapIcon,
  MapPin,
  Menu,
  MessageSquareText,
  RefreshCw,
  Search,
  Trash2,
  Users,
  Wind,
  X,
} from 'lucide-react';
import { useAeris, type ModuleId } from '@/context/AerisContext';
import { PRESET_CITIES, requestBrowserLocation, searchCities } from '@/lib/locationService';
import { cn, getAqiMeta, getProvenanceBadge } from '@/lib/utils';
import type { LocationInfo } from '../../shared/types';
import { Button, Input } from './ui/primitives';

const NAV_ITEMS: Array<{
  id: ModuleId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Air Intelligence', shortLabel: 'Dashboard', icon: LayoutDashboard },
  { id: 'map', label: 'Environmental Map', shortLabel: 'Map', icon: MapIcon },
  { id: 'planner', label: 'AI Daily Planner', shortLabel: 'Planner', icon: CalendarClock },
  { id: 'family', label: 'Family Context', shortLabel: 'Family', icon: Users },
  { id: 'indoor', label: 'Indoor Air Coach', shortLabel: 'Indoor', icon: Home },
  { id: 'simulator', label: 'Decision Simulator', shortLabel: 'Simulator', icon: GitCompareArrows },
  { id: 'ledger', label: 'Impact Ledger', shortLabel: 'Ledger', icon: CheckSquare },
  { id: 'chat', label: 'AERIS AI Chat', shortLabel: 'AI Chat', icon: MessageSquareText },
];

export function LayoutShell({ children }: { children: React.ReactNode }) {
  const {
    activeModule,
    setActiveModule,
    location,
    setLocation,
    clearLocation,
    setUserGeolocation,
    snapshot,
    loadingSnapshot,
    refreshSnapshot,
  } = useAeris();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LocationInfo[]>(PRESET_CITIES);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const aqiMeta = getAqiMeta(snapshot?.airQuality.usAqi ?? null);
  const provMeta = snapshot ? getProvenanceBadge(snapshot.primaryProvenance) : null;

  // Escape key closes modal
  useEffect(() => {
    if (!searchOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setSearchOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen]);

  // Debounced search inside modal
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults(PRESET_CITIES);
      setSearchError(null);
      return;
    }
    if (trimmed.length < 2) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const data = await searchCities(trimmed);
        if (!cancelled) setSearchResults(data.results);
      } catch (err) {
        if (!cancelled) {
          setSearchError(err instanceof Error ? err.message : 'Search failed');
          setSearchResults([]);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, searchOpen]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(PRESET_CITIES);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const data = await searchCities(searchQuery);
      setSearchResults(data.results);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed');
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function handleUseCurrentLocation() {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const { location: geoLoc, coords } = await requestBrowserLocation();
      setUserGeolocation(coords);
      setLocation(geoLoc);
      setSearchOpen(false);
    } catch (err) {
      setGeoError(err instanceof Error ? err.message : 'Geolocation failed.');
    } finally {
      setGeoLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-68 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-800/80 bg-[#080D15]/95 backdrop-blur-xl z-30">
        <div className="px-5 py-5 border-b border-slate-800/70 flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 flex items-center justify-center shadow-[0_0_20px_rgba(45,212,191,0.3)]">
            <Wind className="h-5 w-5 text-slate-950" />
          </div>
          <div>
            <div className="font-[var(--font-display)] font-bold tracking-tight text-lg leading-none text-slate-50">
              AERIS
            </div>
            <div className="text-[11px] text-teal-300/80 font-medium tracking-wider uppercase mt-1">
              Urban Air Intelligence
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveModule(item.id)}
                className={cn(
                  'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer',
                  active
                    ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                )}
              >
                <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-teal-300' : 'text-slate-400')} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/70 space-y-2.5">
          <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-teal-400" />
                Active Station
              </span>
              {provMeta && (
                <span className={cn('px-1.5 py-0.5 rounded text-[10px] border', provMeta.className)}>
                  {provMeta.label}
                </span>
              )}
            </div>
            <div className="font-medium text-sm text-slate-100 truncate">
              {location ? `${location.name}, ${location.country}` : 'No location selected'}
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className={cn('font-semibold', aqiMeta.colorClass)}>
                US AQI {snapshot?.airQuality.usAqi ?? '—'}
              </span>
              <span className="text-slate-400 font-mono">
                {snapshot?.airQuality.pm25.value !== null && snapshot?.airQuality.pm25.value !== undefined
                  ? `${snapshot.airQuality.pm25.value.toFixed(1)} µg/m³`
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-68 flex flex-col min-h-screen">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#070B12]/85 backdrop-blur-xl px-4 sm:px-6 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden p-2 rounded-xl border border-slate-800 bg-slate-900/80 text-slate-300"
                aria-label="Toggle navigation menu"
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <div className="lg:hidden flex items-center gap-2">
                <Wind className="h-5 w-5 text-teal-400" />
                <span className="font-[var(--font-display)] font-bold text-base">AERIS</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setGeoError(null);
                  setSearchOpen(true);
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900/70 hover:border-teal-500/40 text-xs sm:text-sm text-slate-200 transition cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                <span className="truncate max-w-[140px] sm:max-w-[260px]">
                  {location
                    ? `${location.name}${location.region ? `, ${location.region}` : ''}`
                    : 'Select Location'}
                </span>
                <span className="text-slate-400 text-xs hidden sm:inline">Change</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {snapshot?.isFallbackSample && (
                <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-xs border bg-amber-500/15 text-amber-300 border-amber-500/35">
                  Offline Sample Mode
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void refreshSnapshot()}
                disabled={loadingSnapshot || !location}
                aria-label="Refresh air quality data"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loadingSnapshot && 'animate-spin')} />
                <span className="hidden sm:inline">Refresh</span>
              </Button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="lg:hidden mt-3 pt-3 border-t border-slate-800 grid grid-cols-2 gap-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={cn(
                      'flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium',
                      active
                        ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                        : 'bg-slate-900/70 text-slate-300 border border-slate-800'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {/* Location Manager Modal */}
        {searchOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-modal-title"
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-16 px-4"
          >
            <div className="w-full max-w-lg rounded-2xl border border-slate-700/80 bg-[#0D1420] p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h2
                  id="location-modal-title"
                  className="font-[var(--font-display)] text-base font-semibold"
                >
                  Change Monitoring Location
                </h2>
                <button
                  onClick={() => setSearchOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                  aria-label="Close location modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleUseCurrentLocation()}
                  disabled={geoLoading}
                >
                  {geoLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Compass className="h-3.5 w-3.5" />
                  )}
                  {geoLoading ? 'Detecting...' : 'Use Current Location'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearchOpen(false);
                    setActiveModule('map');
                  }}
                >
                  <MapIcon className="h-3.5 w-3.5 text-teal-400" />
                  Pick on Map
                </Button>
              </div>

              {geoError && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{geoError}</span>
                </div>
              )}

              <form onSubmit={handleSearch} className="flex gap-2">
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search city (e.g., Delhi, Lahore, Beijing, London)..."
                  autoFocus
                />
                <Button type="submit" variant="secondary" disabled={searching}>
                  {searching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  <span>Search</span>
                </Button>
              </form>

              {searchError && (
                <div className="text-xs text-rose-300">{searchError}</div>
              )}

              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {searchResults.length === 0 && !searching ? (
                  <div className="text-xs text-slate-400 py-3 text-center">
                    No matching cities found.
                  </div>
                ) : (
                  searchResults.map((loc, idx) => (
                    <button
                      key={`${loc.name}-${loc.latitude}-${idx}`}
                      type="button"
                      onClick={() => {
                        setLocation(loc);
                        setSearchOpen(false);
                      }}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-800/80 bg-slate-900/60 hover:border-teal-500/40 hover:bg-slate-800/70 flex items-center justify-between transition cursor-pointer"
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-100">{loc.name}</div>
                        <div className="text-xs text-slate-400">
                          {[loc.region, loc.country].filter(Boolean).join(', ')}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                      </span>
                    </button>
                  ))
                )}
              </div>

              {location && (
                <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-xs text-slate-400">
                    Saved: {location.name}, {location.country}
                  </span>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setSearchOpen(false);
                      clearLocation();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Saved Location
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-6 py-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
